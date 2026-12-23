import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, describe, it } from 'node:test';
import type { LiveManager } from '../main/lives';
import type { LivesConfig } from '../shared/lives';

/* eslint-disable @typescript-eslint/no-explicit-any */
const need = createRequire(__filename);
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** A stand-in for Electron: no window, no internet. Each page answers what the test says. */
class Page extends EventEmitter {
  static cssDelay = 5;
  css = new Map<string, string>();
  dead = false;
  reloads = 0;
  height = 160;
  time = 0;
  ran: string[] = [];
  throttling: boolean[] = [];
  debugger = { isAttached: () => false, attach: () => {}, detach: () => {}, sendCommand: async () => {} };
  constructor(readonly session: unknown) {
    super();
  }
  id = Math.random();
  isDestroyed = (): boolean => this.dead;
  close = (): void => {
    this.dead = true;
    this.emit('destroyed');
  };
  setUserAgent = (): void => {};
  getUserAgent = (): string => 'fake';
  setAudioMuted = (): void => {};
  setZoomFactor = (): void => {};
  getZoomFactor = (): number => 1;
  setWindowOpenHandler = (): void => {};
  isLoadingMainFrame = (): boolean => false;
  url = '';
  getURL = (): string => this.url;
  loadURL = async (url: string): Promise<void> => void (this.url = url);
  reload = (): void => void (this.reloads += 1);
  getOSProcessId = (): number => 1;
  setBackgroundThrottling = (on: boolean): void => void this.throttling.push(on);
  insertCSS = async (text: string): Promise<string> => {
    await wait(Page.cssDelay);
    const key = String(Math.random());
    this.css.set(key, text);
    return key;
  };
  removeInsertedCSS = async (key: string): Promise<void> => void this.css.delete(key);
  executeJavaScript = async (code: string): Promise<unknown> => {
    this.ran.push(code);
    if (code.includes('getVideoPlaybackQuality')) return ['playing', (this.time += 8), 284, this.height, this.time * 30, 1280, true, ''];
    if (code.includes('claimable-bonus__icon')) return false;
    return null;
  };
}
class View {
  webContents: Page;
  constructor({ webPreferences }: any) {
    this.webContents = new Page(webPreferences.session);
  }
  setVisible(): void {}
  setBounds(): void {}
}
const session = { on: () => {}, webRequest: { onBeforeRequest: () => {} }, cookies: { get: async () => [] }, setPermissionRequestHandler: () => {}, setPermissionCheckHandler: () => {}, getUserAgent: () => 'fake', clearCache: async () => {}, clearCodeCaches: async () => {}, fetch: async () => { throw new Error('offline'); } };
const electron = {
  BaseWindow: class {}, BrowserWindow: class {}, dialog: {}, shell: {}, app: { userAgentFallback: '' }, ipcMain: new EventEmitter(),
  powerMonitor: { getSystemIdleTime: () => 999 }, WebContentsView: View, session: { fromPartition: () => session }, net: { fetch: async () => { throw new Error('offline'); } },
};
const Module = need('node:module') as any;
const load = Module._load;
Module._load = function (name: string, ...rest: unknown[]) {
  return name === 'electron' ? electron : load.call(this, name, ...rest);
};
const lives = need('../main/lives') as typeof import('../main/lives');
Module._load = load;

const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mithhub-lives-'));
after(() => fs.rmSync(folder, { recursive: true, force: true }));

function open(over: Partial<LivesConfig>, slugs: string[]): { hub: any; pages: Page[]; close: () => void } {
  let config: any = { profiles: [{ id: 'profile-1', label: 'P1', partition: 'persist:profile-1' }], games: [], lives: { ...lives.getDefaultLivesConfig(), ...over } };
  const window = Object.assign(new EventEmitter(), { contentView: { addChildView: () => {}, removeChildView: () => {} }, isDestroyed: () => false, isFocused: () => false, getContentBounds: () => ({ width: 1600, height: 900 }) });
  const discovery = { onListChange: null, discover: async () => ({ channels: [], sources: [], discoveredAt: Date.now() }) };
  const hub = new (lives.LiveManager as any)(window, discovery, {}, () => {}, (change: (old: LivesConfig) => LivesConfig) => (config = { ...config, lives: change(config.lives) }), () => config, path.join(folder, `${Math.random()}.json`)) as LiveManager as any;
  clearInterval(hub.playerPollTimer);
  for (const slug of slugs) hub.openChannel(slug);
  const panels = [...hub.panels.values()];
  for (const { state } of panels) Object.assign(state, { isLoading: false, playerStatus: 'playing' });
  return { hub, pages: panels.map(({ view }: any) => view.webContents), close: () => hub.dispose() };
}

describe('the open streams', () => {
  it('closes what passes a lower limit, and never the one on focus', async () => {
    const { hub, close } = open({ maxOpenStreams: 6 }, ['aaaa', 'bbbb', 'cccc', 'dddd', 'eeee', 'ffff']);
    hub.setFocusedChannel('twitch:ffff');
    hub.setMaxOpenStreams(2);
    await wait(20);
    assert.equal(hub.panels.size, 2);
    assert.ok(hub.panels.has('twitch:ffff'));
    close();
  });

  it('asks the lowest quality again on Kick as on Twitch, and stops when it does not help', async () => {
    const { hub, pages, close } = open({ maxOpenStreams: 4 }, ['https://kick.com/aaaa', 'https://www.twitch.tv/bbbb', 'https://kick.com/cccc']);
    pages[0].height = 1080;
    pages[1].height = 720;
    const wants = (): Array<string | undefined> => [...hub.panels.values()].map((panel: any) => panel.reloadWant?.reason);
    for (let i = 0; i < 2; i += 1) for (const panel of hub.panels.values()) hub.noteLook(panel, { status: 'playing', time: 1, width: 1, height: panel.view.webContents.height, frames: 1, pageWidth: 1280, hidden: true, kept: '' }, 8_000);
    assert.deepEqual(wants(), ['quality', 'quality', undefined]);
    const [panel] = hub.panels.values();
    await hub.reloadQuietly(panel, true, 'quality');
    assert.equal(pages[0].reloads, 1);
    assert.ok(pages[0].ran.some((code) => code.includes('stream_quality')));
    for (let hour = 1; hour < 6; hour += 1) {
      panel.reloadWant = undefined;
      panel.qualityFixedAt = 0;
      for (let i = 0; i < 2; i += 1) hub.noteLook(panel, { status: 'playing', time: 1, width: 1, height: 1080, frames: 1, pageWidth: 1280, hidden: true, kept: '' }, 8_000);
    }
    assert.equal(panel.qualityTries, 2);
    close();
  });

  it('lets a hidden Twitch stream sleep outside Ultra Eco too, and never a Kick one', () => {
    const { hub, pages, close } = open({ maxOpenStreams: 4 }, ['https://www.twitch.tv/aaaa', 'https://kick.com/bbbb']);
    const panels = [...hub.panels.values()] as any[];
    for (const panel of panels) panel.displayed = false;
    hub.syncLiveEcoRuntime();
    assert.deepEqual(panels.map(({ state }) => state.asleep), [true, false]);
    hub.setNight(true);
    assert.deepEqual(panels.map(({ state }) => state.asleep), [true, false]);
    assert.ok(!pages[1].throttling.includes(true));
    // On the screen it wakes at once.
    panels[0].displayed = true;
    hub.syncLiveEcoRuntime();
    assert.equal(panels[0].state.asleep, false);
    close();
  });

  it('opens again a stream whose page closed itself, in the same place, and gives up when it insists', async () => {
    const { hub, pages, close } = open({ maxOpenStreams: 4 }, ['aaaa', 'bbbb', 'cccc']);
    let read = 0;
    hub.readPoints = async () => void (read += 1);
    const page = (id: string): Page | undefined => hub.panels.get(id)?.view.webContents;
    pages[1].close();
    assert.notEqual(page('twitch:bbbb'), pages[1]);
    assert.deepEqual(hub.openOrder, ['twitch:aaaa', 'twitch:bbbb', 'twitch:cccc']);
    hub.pointsReadAt = 0;
    await hub.pollPlayerStatuses();
    assert.equal(read, 1);
    for (let i = 0; i < 5; i += 1) page('twitch:bbbb')?.close();
    assert.deepEqual([...hub.panels.keys()], ['twitch:aaaa', 'twitch:cccc']);
    // Closed by the person: it stays closed.
    hub.closeChannel('twitch:aaaa');
    assert.deepEqual([...hub.panels.keys()], ['twitch:cccc']);
    close();
    assert.equal(hub.panels.size, 0);
  });

  it('leaves no small-screen style behind when the stream comes to the front meanwhile', async () => {
    Page.cssDelay = 20;
    const { hub, pages, close } = open({}, ['aaaa']);
    pages[0].emit('dom-ready');
    await wait(5);
    hub.setFocusedChannel('twitch:aaaa');
    await wait(80);
    assert.equal(pages[0].css.size, 0);
    close();
  });
});
