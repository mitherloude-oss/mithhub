import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, afterEach, describe, it, mock } from 'node:test';
import type { WebContents } from 'electron';
import { leanValorGame, simulatorCores } from '../main/valor-lab';
import { freshValorSave } from '../main/valor-apply';
import { parseKeptStages, ValorIdleManager, type ValorIdleOptions } from '../main/valoridle';
import { emptyValorAnalysis, type ValorStagesResult } from '../shared/valoridle';

const GB = 1024 ** 3;

/** A ValorIdle page: the reads and the looks the hub makes, counted. */
function page(build = 'x') {
  const state = { savedAt: Date.now(), fight: '', inputAt: 0, hidden: false, collect: 3 };
  const codes: string[] = [];
  const contents = {
    on: () => {},
    once: () => {},
    isDestroyed: () => false,
    isCrashed: () => false,
    isLoadingMainFrame: () => false,
    getURL: () => 'https://valoridle.com.br/',
    executeJavaScriptInIsolatedWorld: (_world: number, [{ code }]: Array<{ code: string }>) => {
      codes.push(code);
      const save = { party: [1], heroes: [{ id: 1, a: 0, r: 4, b: [1, 1, 1, 1, 1, 1], lv: 5, ab: [0, 1], eq: {} }], items: [], prog: { cur: 60, max: 60, auto: true }, savedAt: state.savedAt, pad: 'x'.repeat(300) };
      if (code.includes('SITE_BUILD')) return Promise.resolve({ save: JSON.stringify(save), build, market: [], collect: code.includes('screen = true') && !state.hidden ? state.collect : null });
      if (code.includes('mode-tag')) return Promise.resolve({ tab: 'jogar', fight: state.fight, needs: null, inputAt: state.inputAt });
      return Promise.resolve(undefined);
    },
  };
  return { contents: contents as unknown as WebContents, state, codes };
}

const stages = (power: number): ValorStagesResult => {
  const row = { stage: 359, name: '', xpPerMinute: 2515, wins: 1, seconds: 87, chestPower: 540_348, chestLevel: 153 };
  return { now: row, best: [row], chest: row, wall: null, power };
};

describe('ValorIdle reads that keep the PC light', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'valor-keep-'));
  let manager: ValorIdleManager | null = null;
  const open = (pages: Record<string, ReturnType<typeof page>>, options: ValorIdleOptions = {}, onChange = (): void => {}): ValorIdleManager => {
    manager = new ValorIdleManager('no-folder', null, onChange, undefined, { stagesFile: null, ...options });
    for (const [id, { contents }] of Object.entries(pages)) manager.observe(id, contents);
    return manager;
  };
  const poll = (hub: ValorIdleManager): Promise<void> => (hub as unknown as { poll: () => Promise<void> }).poll();
  afterEach(() => {
    manager?.dispose();
    mock.restoreAll();
  });
  after(() => fs.rmSync(folder, { recursive: true, force: true }));

  it('brings back the stages simulated before a restart only for the same build of the game', async () => {
    const file = path.join(folder, 'fases.json');
    const timing = { queuedAt: 1_000, startedAt: 2_000, finishedAt: 60_000 };
    fs.writeFileSync(file, JSON.stringify({ a: { build: 'x', at: 60_000, stages: stages(150_000), timing }, b: { build: 'old', at: 60_000, stages: stages(150_000), timing: null } }));
    const [a, b] = [page('x'), page('x')];
    const hub = open({ a, b }, { stagesFile: file });
    assert.ok(!('a' in hub.snapshot.analyses));
    await Promise.all([hub.readSave('a'), hub.readSave('b')]);
    const back = hub.snapshot.analyses.a;
    assert.deepEqual([back.stages?.power, back.timing.stages, back.status, back.kind], [150_000, timing, 'idle', emptyValorAnalysis().kind]);
    assert.equal(hub.snapshot.analyses.b, undefined);
    // The one of another build is gone from the disk too.
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file, 'utf8'))), ['a']);
    // The build is asked once per page load.
    await hub.readSave('a');
    assert.equal(a.codes.filter((code) => code.includes('true ? build() : null')).length, 1);
  });

  it('stop holds before the line, while the save is read, and for the farm that was giving way', async () => {
    const a = page();
    const hub = open({ a });
    const inner = hub as unknown as {
      readMarket: () => Promise<unknown>;
      simulateAll: () => Promise<void>;
      simulate: (job: object) => Promise<object>;
      read: () => Promise<unknown>;
      waiting: object[];
      farmJobs: Set<string>;
      farmRunning: string | null;
      preempted: string | null;
      keepSave: () => Promise<void>;
    };
    inner.simulateAll = async () => {};
    // Reading the Market: whoever stops does not see the analysis start later.
    let sold: (value: unknown) => void = () => {};
    inner.readMarket = () => new Promise((resolve) => (sold = resolve));
    const asked = hub.analyze(['a'], 'market');
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(hub.snapshot.analyses.a.status, 'queued');
    hub.stopAnalyses();
    assert.equal(hub.snapshot.analyses.a.status, 'idle');
    sold({ profileId: 'a', rows: [], at: 1 });
    await asked;
    assert.deepEqual([inner.waiting.length, hub.snapshot.analyses.a.status, hub.snapshot.analyses.a.error], [0, 'idle', null]);
    // Asked again right after, it enters the line as usual.
    await hub.analyze(['a'], 'items');
    assert.equal(inner.waiting.length, 1);
    hub.stopAnalyses();
    // The farm's simulation that was giving way does not come back by itself.
    inner.farmJobs.add('a');
    inner.farmRunning = inner.preempted = 'a';
    assert.equal(hub.farmInLine('a'), false);
    hub.stopAnalyses();
    assert.deepEqual([inner.preempted, inner.farmJobs.size], [null, 0]);
    inner.farmRunning = null;
  });

  it('a click that spends is not sent when "Parar" comes right before it', async () => {
    const a = page();
    const hub = open({ a });
    const order = { kind: 'refine', id: 1, level: 0 } as const;
    const spent = (): boolean => a.codes.some((code) => code.includes('fgRefine'));
    await assert.rejects(hub.spend('a', order, () => { throw new Error('stopped'); }), /stopped/);
    assert.equal(spent(), false);
    // The page answers nothing it knows: sent, and told as a silent game.
    await assert.rejects(hub.spend('a', order, () => undefined));
    assert.equal(spent(), true);
  });

  it('decides nothing from a save the game stopped writing', async () => {
    let savedAt = 1;
    const deps = (writes: boolean) => ({
      read: async () => JSON.stringify({ party: [], heroes: [], items: [], prog: {}, savedAt }),
      press: async () => void (writes && (savedAt += 1)),
      inspect: async () => null,
      wait: async () => undefined,
    }) as unknown as Parameters<typeof freshValorSave>[0];
    await assert.rejects(freshValorSave(deps(false), 'a'));
    assert.equal(JSON.parse(await freshValorSave(deps(false), 'a', false)).savedAt, 1);
    assert.equal(JSON.parse(await freshValorSave(deps(true), 'a')).savedAt, 2);
  });

  it('drops kept stages that are not whole', () => {
    const kept = parseKeptStages({ a: { build: 'x', at: 1, stages: stages(1), timing: null }, b: { build: 'x', at: 1, stages: { power: 1 } }, c: null, d: { at: 1, stages: stages(1) } });
    assert.deepEqual([...kept.keys()], ['a']);
    assert.deepEqual(parseKeptStages('x').size, 0);
  });

  it('wakes the page before looking at its screen or pressing, never to read the save', async () => {
    const woken: string[] = [];
    const a = page();
    const hub = open({ a }, { wake: async (id) => void woken.push(id) });
    await hub.readSave('a');
    assert.deepEqual(woken, []);
    await hub.inspect('a');
    await hub.press('a', { act: 'tab', tab: 'jogar' });
    assert.deepEqual(woken, ['a', 'a']);
  });

  it('tells the screen only when a summary changed, and keeps the Market number of a sleeping page', async () => {
    let told = 0;
    const a = page();
    const hub = open({ a }, {}, () => void (told += 1));
    await poll(hub);
    await poll(hub);
    assert.deepEqual([told, hub.snapshot.profiles.a.toCollect], [1, 3]);
    Object.assign(a.state, { hidden: true, collect: 9 });
    await poll(hub);
    assert.deepEqual([told, hub.snapshot.profiles.a.toCollect], [1, 3]);
    a.state.savedAt += 30_000;
    await poll(hub);
    assert.equal(told, 2);
  });

  it('warns when a page answers but the game stopped saving', async () => {
    const stalled: string[] = [];
    const a = page();
    const hub = open({ a }, { stalled: (id) => void stalled.push(id) });
    await poll(hub);
    await poll(hub);
    assert.deepEqual(stalled, []);
    const seen = (hub as unknown as { saving: Map<string, { savedAt: number; seen: number }> }).saving.get('a')!;
    seen.seen -= 4 * 60_000;
    await poll(hub);
    assert.deepEqual(stalled, ['a']);
    a.state.savedAt += 30_000;
    await poll(hub);
    assert.deepEqual(stalled, ['a']);
  });

  it('an hour of the PC asleep is not a game that stopped, and one that saves again is told once', async () => {
    const [stalled, saving]: string[][] = [[], []];
    const a = page();
    const hub = open({ a }, { stalled: (id) => void stalled.push(id), saving: (id) => void saving.push(id) });
    const back = (ms: number): void => { (hub as unknown as { saving: Map<string, { seen: number }> }).saving.get('a')!.seen -= ms; };
    await poll(hub);
    back(60 * 60_000);
    await poll(hub);
    a.state.savedAt += 30_000;
    await poll(hub);
    assert.deepEqual([stalled, saving], [[], []]);
    for (let look = 0; look < 3; look += 1) await poll(hub), back(2 * 60_000);
    assert.deepEqual([stalled, saving], [['a'], []]);
    for (let look = 0; look < 2; look += 1) a.state.savedAt += 30_000, await poll(hub);
    assert.deepEqual([stalled.length, saving], [1, ['a']]);
  });

  it('keeps the page live while it changes something in it, also when it fails', async () => {
    const held: string[] = [];
    const hub = open({ a: page() }, { hold: (id, on) => void held.push(`${id} ${on}`) });
    await hub.goToStage('a', 1).catch(() => undefined);
    assert.deepEqual(held, ['a true', 'a false']);
    await assert.rejects(hub.onPage('a', async () => { throw new Error('x'); }));
    assert.deepEqual(held.slice(2), ['a true', 'a false']);
  });

  it('says when a page can be reloaded without losing anything', async () => {
    const a = page();
    const hub = open({ a });
    assert.deepEqual(await hub.reloadCheck('a'), { ok: true, why: '' });
    assert.deepEqual(await hub.reloadCheck('closed'), { ok: false, why: 'closed' });
    a.state.fight = 'Masmorra';
    assert.deepEqual(await hub.reloadCheck('a'), { ok: false, why: 'fight' });
    Object.assign(a.state, { fight: '', inputAt: Date.now() });
    assert.deepEqual(await hub.reloadCheck('a'), { ok: false, why: 'person' });
    Object.assign(a.state, { inputAt: 0, savedAt: Date.now() - 25_000 });
    assert.deepEqual(await hub.reloadCheck('a'), { ok: false, why: 'save' });
    a.state.savedAt = Date.now();
    // The page's own record starts only at its first look: the hub's one counts too.
    assert.deepEqual(await hub.reloadCheck('a', Date.now() - 60_000), { ok: false, why: 'person' });
    assert.deepEqual(await hub.reloadCheck('a', Date.now() - 3 * 60_000), { ok: true, why: '' });
    let finish = (): void => undefined;
    const work = hub.runExclusive('a', () => new Promise<void>((resolve) => { finish = resolve; }));
    assert.deepEqual(await hub.reloadCheck('a'), { ok: false, why: 'busy' });
    finish();
    await work;
    hub.setNight(true);
    hub.setNight(true);
    hub.setNight(false);
  });
});

describe('ValorIdle simulator', () => {
  it('takes fewer cores when asked, never less than one worker', () => {
    assert.equal(simulatorCores(16, 16 * GB, 4), 4);
    assert.equal(simulatorCores(16, 16 * GB, 2), 2);
    assert.equal(simulatorCores(16, 16 * GB, 0), 2);
    assert.equal(simulatorCores(16, 0, 4), 2);
    assert.equal(simulatorCores(16, 16 * GB), 16);
  });

  it('keeps the lean code of the build the page runs, without downloading it again', async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'valor-lab-'));
    try {
      fs.writeFileSync(path.join(folder, 'jogo.json'), JSON.stringify({ build: 'b1', arquivos: ['var a = "data:image/png;base64,AAAA";', 'var b = "→";'] }));
      const fetched = mock.method(globalThis, 'fetch', () => Promise.reject(new Error('offline')));
      const first = await leanValorGame(folder, null);
      assert.deepEqual([first.build, fetched.mock.callCount()], ['b1', 1]);
      assert.deepEqual(JSON.parse(first.json), { build: 'b1', arquivos: ['var a = "data:,";', 'var b = "\\u2192";'] });
      assert.equal(await leanValorGame(folder, 'b1'), first);
      assert.equal(fetched.mock.callCount(), 1);
      // Another build on the page: the site is asked again (offline, the code on disk still serves).
      assert.equal((await leanValorGame(folder, 'b2')).build, 'b1');
      assert.equal(fetched.mock.callCount(), 2);
    } finally {
      mock.restoreAll();
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });
});
