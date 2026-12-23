/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { electron, FakePage, FakeWindow, folder, idle, withFakeElectron } from './fake-electron';

const MIN = 60_000;
const T0 = Date.parse('2026-12-23T12:00:00Z');
const world = { net: true, healAfterMs: Infinity, answerMs: 0, loadMs: 3_000, refuse: false, kick: 200, off: new Set<string>(), others: 0 };

/** A stream page: it loads, plays while there is internet, and answers only when it is alive. */
class StreamPage extends FakePage {
  kind: 'none' | 'loading' | 'player' | 'error' | 'crashed' = 'none';
  waiting = false;
  hung = false;
  paused = false;
  broken = false;
  crashAfter = 0;
  loads: number[] = [];
  private media = 100;
  private lastAt = 0;
  private startAt = 0;
  private downAt: number | null = null;
  private load = 0;
  loadURL(url: string): Promise<void> {
    this.loaded.push(url);
    this.begin();
    return Promise.resolve();
  }
  reload(): void {
    this.begin();
  }
  isLoadingMainFrame = (): boolean => this.waiting;
  kills = 0;
  /** As measured: the process ends a moment later, and a page asked for meanwhile goes down with it. */
  forcefullyCrashRenderer(): void {
    this.kills += 1;
    setTimeout(() => {
      this.hung = false;
      this.crash();
    }, 200);
  }
  crash(): void {
    this.waiting = false;
    this.load += 1;
    this.kind = 'crashed';
    this.emit('render-process-gone', {}, { reason: 'oom' });
  }
  private begin(): void {
    this.loads.push(Date.now());
    // A stuck process does not take the new page.
    if (this.hung) return;
    this.kind = 'loading';
    this.waiting = true;
    this.paused = false;
    const mine = (this.load += 1);
    this.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
    this.emit('did-start-loading');
    setTimeout(() => {
      if (this.load !== mine) return;
      this.waiting = false;
      if (!world.net || world.refuse) {
        this.kind = 'error';
        this.emit('did-fail-load', {}, world.refuse ? -379 : -106, 'ERR', this.getURL(), true);
      } else {
        this.kind = 'player';
        this.broken = false;
        this.downAt = null;
        this.lastAt = this.startAt = Date.now() + 4_000;
        this.emit('did-navigate', {}, this.getURL());
        this.emit('dom-ready');
        if (this.crashAfter) setTimeout(() => this.load === mine && this.crash(), this.crashAfter);
      }
      this.emit('did-stop-loading');
    }, world.loadMs);
  }
  playing(): boolean {
    this.advance();
    return this.kind === 'player' && Date.now() >= this.startAt && world.net && !world.off.has(this.here) && !this.hung && !this.paused && !this.broken;
  }
  get here(): string {
    return this.getURL().split('/').pop()!.toLowerCase();
  }
  private advance(): void {
    const now = Date.now();
    const passed = Math.max(0, now - this.lastAt);
    if (this.kind !== 'player' || now < this.startAt) return;
    this.lastAt = now;
    if (!world.net) {
      this.downAt ??= now;
      if (now - this.downAt >= world.healAfterMs) this.broken = true;
      return;
    }
    this.downAt = null;
    if (world.off.has(this.here)) return;
    if (!this.paused && !this.broken) this.media += passed / 1000;
  }
  executeJavaScript = async (code?: string): Promise<unknown> => {
    if (this.waiting) await new Promise((done) => this.once('did-stop-loading', () => done(null)));
    if (this.hung || this.kind === 'crashed') return new Promise(() => {});
    if (world.answerMs) await new Promise((done) => setTimeout(done, world.answerMs));
    this.advance();
    if (!code?.includes('getVideoPlaybackQuality')) return code?.includes('claimable-bonus__icon') ? false : null;
    return this.kind === 'player' && Date.now() >= this.startAt
      ? [this.paused ? 'paused' : 'playing', this.media, 284, 160, Math.round(this.media * 30), 1280, true, null, world.others]
      : ['unknown', null, null, null, null, 1280, true, null, 0];
  };
}
class StreamView {
  webContents: StreamPage;
  constructor({ webPreferences }: any) {
    this.webContents = new StreamPage(webPreferences.session);
    this.webContents.view = this as any;
  }
  setVisible(): void {}
  setBounds(): void {}
}
Object.assign(electron, {
  WebContentsView: StreamView,
  net: {
    isOnline: () => world.net,
    fetch: async (url: string) => {
      if (!world.net) throw new Error('offline');
      const on = !world.off.has(url.split('/').pop()!.toLowerCase());
      if (url.includes('kick.com')) return { ok: world.kick === 200, json: async () => ({ livestream: on ? { is_live: true } : null }) };
      return { ok: true, text: async () => `<meta property="og:image" content="https://static-cdn.jtvnw.net/jtv_user_pictures/a-300x300.png">${on ? '"isLiveBroadcast":true' : ''}` };
    },
  },
});
const lives = withFakeElectron<any>('../main/lives');
const settle = (): Promise<void> => new Promise((done) => setImmediate(done));

describe('a stream that stopped comes back', () => {
  let hub: any;
  let discovery: any;
  let config: any;
  const run = async (ms: number, each?: () => void): Promise<void> => {
    for (let t = 0; t < ms; t += 1_000) {
      mock.timers.tick(1_000);
      await settle();
      each?.();
    }
  };
  const open = async (slugs: string[], over: object = {}, partners: string[] = []): Promise<StreamPage[]> => {
    config = { profiles: [{ id: 'p', label: 'P', partition: 'persist:p' }], games: [{ id: 'pokeidle', name: 'PokeIdle' }], lives: { ...lives.getDefaultLivesConfig(), maxOpenStreams: 8, ...over } };
    const listed = (): object[] => partners.map((slug) => ({ platform: 'twitch', slug, name: slug, id: `twitch:${slug}`, url: `https://www.twitch.tv/${slug}`, gameIds: ['pokeidle'], live: !world.off.has(slug), pinned: false, source: 'auto', updatedAt: Date.now() }));
    discovery = { onListChange: null, discover: async () => ({ channels: listed(), sources: [], discoveredAt: Date.now() }) };
    hub = new lives.LiveManager(new FakeWindow(), discovery, {}, () => {}, (change: any) => (config = { ...config, lives: change(config.lives) }), () => config, path.join(folder, `${Math.random()}.json`));
    hub.filling = false;
    hub.refreshAuth = async () => (hub.authByAccount = Object.fromEntries(config.profiles.map(({ id }: any) => [id, { twitch: 'authenticated', kick: 'authenticated' }]))).p;
    if (partners.length > 0) await hub.refreshAuth();
    for (const slug of slugs) hub.openChannel(slug);
    for (const panel of hub.panels.values()) Object.assign(panel, { seenLive: true }).state.live = true;
    await run(6 * MIN);
    const pages = [...hub.panels.values()].map(({ view }: any) => view.webContents as StreamPage);
    for (const page of pages) page.loads = [];
    return pages;
  };
  /** Seconds without playing, with internet, of the worst page. */
  const lost = async (pages: StreamPage[], ms: number): Promise<number> => {
    const seconds = pages.map(() => 0);
    await run(ms, () => pages.forEach((page, i) => (seconds[i] += world.net && !page.playing() ? 1 : 0)));
    return Math.max(...seconds);
  };
  const cut = async (ms: number): Promise<void> => {
    world.net = false;
    await run(ms);
    world.net = true;
  };
  beforeEach(() => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: T0 });
    Object.assign(world, { net: true, healAfterMs: Infinity, answerMs: 0, loadMs: 3_000, refuse: false, kick: 200, off: new Set(), others: 0 });
    idle.seconds = 999;
  });
  afterEach(() => {
    hub.dispose();
    mock.timers.reset();
  });

  it('does not load again a sleeping Twitch after a short cut, and does after a longer one', async () => {
    const pages = await open(['aaaa', 'bbbb', 'cccc']);
    assert.ok([...hub.panels.values()].every(({ state }: any) => state.asleep));
    await cut(20_000);
    assert.equal(await lost(pages, 12 * MIN), 0);
    assert.deepEqual(pages.map(({ loads }) => loads.length), [0, 0, 0]);
    world.healAfterMs = 40_000;
    await cut(60_000);
    assert.ok((await lost(pages, 12 * MIN)) <= 80);
  });

  it('brings a Kick player that does not recover alone back in a minute, even when Kick does not say it is live', async () => {
    const pages = await open(['https://kick.com/aaaa']);
    world.healAfterMs = 15_000;
    await cut(40_000);
    assert.ok((await lost(pages, 12 * MIN)) <= 60);
    world.kick = 403;
    await run(30 * MIN);
    await cut(40_000);
    assert.ok((await lost(pages, 12 * MIN)) <= 60);
  });

  it('opens again pages that closed, a few at a time, with the live checks off', async () => {
    const pages = await open(['aaaa', 'bbbb', 'cccc', 'dddd', 'eeee', 'ffff'], { checkMinutes: 0 });
    for (const page of pages) page.crash();
    let together = 0;
    await run(MIN, () => (together = Math.max(together, pages.filter(({ waiting }) => waiting).length)));
    assert.ok(pages.every((page) => page.playing()));
    assert.ok(together <= 3, String(together));
  });

  it('waits longer each time for a page that keeps closing or a site that refuses', async () => {
    const [page] = await open(['aaaa']);
    page.crashAfter = 20_000;
    page.crash();
    await run(60 * MIN);
    const gaps = page.loads.slice(1).map((at, i) => at - page.loads[i]);
    assert.ok(page.loads.length <= 16, String(page.loads.length));
    assert.ok(gaps.slice(-3).every((gap) => gap >= 5 * MIN));
  });

  it('asks again every minute while there is no internet', async () => {
    const [page] = await open(['aaaa'], { checkMinutes: 0 });
    page.crash();
    await cut(20 * MIN);
    assert.ok(page.loads.length >= 15);
    assert.ok((await lost([page], 5 * MIN)) <= 80);
  });

  it('brings back the one on the screen when nobody is there, and respects a pause made by hand', async () => {
    const [page] = await open(['aaaa']);
    hub.setActive(true);
    hub.setFocusedChannel('twitch:aaaa');
    idle.seconds = 0;
    page.paused = true;
    await run(15 * MIN);
    assert.equal(page.loads.length, 0);
    idle.seconds = 3_600;
    await run(11 * MIN);
    assert.equal(page.playing(), true);
  });

  it('ends and opens again a stuck page, and not one that only answers late', async () => {
    const [page, other] = await open(['aaaa', 'bbbb']);
    page.hung = true;
    await run(4 * MIN);
    assert.equal(page.playing(), true);
    // Playing again, it is not loaded a second time.
    await run(5 * MIN);
    assert.deepEqual([page.loads.length, page.kills], [1, 1]);
    assert.equal(other.loads.length, 0);
    page.loads = [];
    world.answerMs = 3_000;
    await run(10 * MIN);
    assert.deepEqual([page.loads.length, other.loads.length], [0, 0]);
  });

  it('goes back to its channel after the person browsed the site in it', async () => {
    const [page] = await open(['aaaa']);
    hub.setActive(true);
    hub.setFocusedChannel('twitch:aaaa');
    page.loaded.push('https://www.twitch.tv/directory');
    page.emit('did-navigate-in-page', {}, 'https://www.twitch.tv/directory', true);
    await run(MIN);
    hub.setFocusedChannel(null);
    hub.reloadOnItsChannel([...hub.panels.values()][0]);
    assert.equal(page.getURL(), 'https://www.twitch.tv/aaaa');
  });

  it('lets a stream that stopped once asleep sleep again after half an hour, only twice', async () => {
    const [page] = await open(['aaaa']);
    const [panel] = hub.panels.values();
    for (const again of [true, true, false]) {
      page.broken = true;
      await run(3 * MIN);
      assert.equal(page.playing(), true);
      assert.equal(panel.state.asleep, false);
      await run(35 * MIN);
      assert.equal(panel.state.asleep, again);
    }
  });

  it('keeps the place of a stream seen off only once', async () => {
    for (const maxOpenStreams of [4, 1]) {
      await open(['aaaa'], { maxOpenStreams }, ['aaaa', 'cccc']);
      world.off.add('aaaa');
      await hub.checkOpenLives();
      world.off.clear();
      Object.assign(hub, { filling: true, startTriedAt: 0 });
      await hub.openAtStart();
      await run(5 * MIN);
      assert.ok(hub.panels.has('twitch:aaaa'), `limit ${maxOpenStreams}`);
      hub.dispose();
    }
  });

  it('takes a partner that starts as soon as the list says so, when one that ended waits for it', async () => {
    world.off.add('cccc');
    await open(['aaaa'], {}, ['aaaa', 'cccc']);
    world.off.add('aaaa');
    await run(13 * MIN);
    assert.deepEqual([...hub.panels.keys()], ['twitch:aaaa']);
    world.off.delete('cccc');
    discovery.onListChange();
    await run(MIN);
    assert.deepEqual([...hub.panels.keys()], ['twitch:cccc']);
  });

  it('writes down when the other videos of Kick are gone', async () => {
    world.others = 2;
    await open(['https://kick.com/aaaa']);
    const [panel] = hub.panels.values();
    assert.equal(panel.otherVideos, 2);
    world.others = 0;
    await run(MIN);
    assert.equal(panel.otherVideos, 0);
  });

  it('fills the places again only when the main account itself was removed', async () => {
    await open(['aaaa'], { maxOpenStreams: 2 }, ['aaaa']);
    config = { ...config, profiles: [...config.profiles, { id: 'q', label: 'Q', partition: 'persist:q' }] };
    const both = config;
    const [panel] = hub.panels.values();
    // Every stream of the main account was closed by hand, and only the other one still has some.
    hub.dropOrphans();
    panel.account = 'q';
    hub.filling = false;
    config = { ...both, profiles: both.profiles.slice(0, 1) };
    hub.dropOrphans();
    assert.deepEqual([hub.panels.size, hub.filling], [0, false]);
    config = both;
    hub.openChannel('bbbb');
    hub.dropOrphans();
    hub.filling = false;
    config = { ...both, profiles: both.profiles.slice(1) };
    hub.dropOrphans();
    assert.deepEqual([hub.panels.size, hub.filling], [0, true]);
  });

  it('gives a slow page the time to load', async () => {
    for (const seconds of [100, 260]) {
      world.loadMs = seconds * 1_000;
      const [page] = await open(['aaaa']);
      await run(10 * MIN);
      assert.deepEqual([page.loads.length, page.kills, page.playing()], [0, 0, true]);
      hub.dispose();
    }
  });

  it('does not take the hours the PC slept for a page that stopped answering', async () => {
    const pages = await open(['aaaa', 'https://kick.com/bbbb']);
    mock.timers.setTime(Date.now() + 8 * 60 * MIN);
    await run(3 * MIN);
    assert.deepEqual(pages.map(({ kills }) => kills), [0, 0]);
  });

  it('gives the place of a stream that ended to another one, even after its page closed itself', async () => {
    world.off.add('cccc');
    const [page] = await open(['aaaa'], { maxOpenStreams: 1 }, ['aaaa', 'cccc']);
    world.off.add('aaaa');
    await run(13 * MIN);
    page.close();
    await run(MIN);
    world.off.delete('cccc');
    await run(15 * MIN);
    assert.deepEqual([...hub.panels.keys()], ['twitch:cccc']);
  });
});
