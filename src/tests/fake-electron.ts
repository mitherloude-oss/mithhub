/* eslint-disable @typescript-eslint/no-explicit-any */
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';

/**
 * A stand-in for Electron: no window, no internet. As measured in the real one, a page that closes
 * (by itself or not) takes `view.webContents` away and only then says 'destroyed'.
 */
let ids = 0;
export class FakePage extends EventEmitter {
  view: FakeView | null = null;
  id = (ids += 1);
  loaded: string[] = [];
  reloads = 0;
  dead = false;
  crashed = false;
  throttled = false;
  /** As the page is told: hidden only behind a hidden view and with throttling on. Each change is a notice. */
  hidden = false;
  notices: string[] = [];
  captures = 0;
  capture: () => Promise<unknown> = async () => ({ isEmpty: () => false, toJPEG: () => Buffer.from('x') });
  open: ((details: { url: string; features: string }) => { action: string }) | null = null;
  debugger = { isAttached: () => false, attach: () => {}, detach: () => {}, sendCommand: async () => {} };
  constructor(readonly session: any) {
    super();
  }
  private alive(): void {
    if (this.dead) throw new TypeError('Object has been destroyed');
  }
  close(): void {
    if (this.dead) return;
    this.dead = true;
    if (this.view) (this.view as any).webContents = undefined;
    this.emit('destroyed');
  }
  isDestroyed = (): boolean => this.dead;
  setWindowOpenHandler = (open: any): void => void (this.open = open);
  loadURL(url: string): Promise<void> {
    this.alive();
    this.loaded.push(url);
    return Promise.resolve();
  }
  getURL(): string {
    return this.loaded.at(-1) ?? '';
  }
  getTitle = (): string => 'page';
  reload(): void {
    this.alive();
    this.reloads += 1;
  }
  setAudioMuted = (): void => this.alive();
  setZoomFactor = (): void => this.alive();
  getZoomFactor = (): number => 1;
  setUserAgent = (): void => {};
  getUserAgent = (): string => 'fake';
  isLoadingMainFrame = (): boolean => false;
  isCrashed = (): boolean => this.crashed;
  isFocused = (): boolean => false;
  focus = (): void => {};
  getOSProcessId = (): number => 1000 + this.id;
  setBackgroundThrottling(on: boolean): void {
    this.throttled = on;
    this.update();
  }
  update(): void {
    const hidden = this.throttled && this.view?.visible === false;
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    this.notices.push(hidden ? 'hidden' : 'visible');
  }
  capturePage(): Promise<unknown> {
    this.captures += 1;
    return this.capture();
  }
  insertCSS = async (): Promise<string> => 'key';
  removeInsertedCSS = async (): Promise<void> => {};
  executeJavaScript = async (): Promise<unknown> => null;
  executeJavaScriptInIsolatedWorld = async (): Promise<unknown> => [this.view?.bounds.width, this.view?.bounds.height];
}
export class FakeView {
  webContents: FakePage;
  constructor({ webPreferences }: any) {
    this.webContents = new FakePage(webPreferences.session);
    this.webContents.view = this;
  }
  visible = true;
  bounds = { width: 0, height: 0 };
  setVisible(on: boolean): void {
    this.visible = on;
    this.webContents?.update();
  }
  setBounds(bounds: { width: number; height: number }): void {
    this.bounds = bounds;
  }
}
export class FakeWindow extends EventEmitter {
  webContents: FakePage;
  title = '';
  dead = false;
  focused = false;
  contentView = {
    children: [] as FakeView[],
    addChildView: (view: FakeView): void => void this.contentView.children.push(view),
    removeChildView: (view: FakeView): void => void (this.contentView.children = this.contentView.children.filter((one) => one !== view)),
  };
  constructor({ webPreferences }: any = {}) {
    super();
    this.webContents = new FakePage(webPreferences?.session);
  }
  isDestroyed = (): boolean => this.dead;
  destroy(): void {
    this.dead = true;
    this.emit('closed');
  }
  close(): void {
    this.destroy();
  }
  isFocused = (): boolean => this.focused;
  isMinimized = (): boolean => false;
  isVisible = (): boolean => true;
  focus(): void {}
  restore(): void {}
  setTitle(title: string): void {
    this.title = title;
  }
  getContentBounds = (): object => ({ x: 0, y: 0, width: 1600, height: 900 });
}

export interface FakeCookie {
  name: string;
  domain: string;
  path: string;
  secure: boolean;
}
export function fakeSession(cookies: FakeCookie[] = []): any {
  const session = Object.assign(new EventEmitter(), {
    list: cookies,
    cookies: {
      get: async () => [...session.list],
      remove: async (_url: string, name: string) => void (session.list = session.list.filter((one: FakeCookie) => one.name !== name)),
    },
    webRequest: { onBeforeRequest: () => {} },
    setPermissionRequestHandler: () => {},
    setPermissionCheckHandler: () => {},
    getUserAgent: () => 'fake',
    clearCache: async () => {},
    clearCodeCaches: async () => {},
    fetch: async () => {
      throw new Error('offline');
    },
  }) as any;
  return session;
}

export const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mithhub-fake-'));
process.on('exit', () => fs.rmSync(folder, { recursive: true, force: true }));
export const oneSession = fakeSession();
export const idle = { seconds: 999 };
export const calls: string[] = [];
const offline = async (): Promise<never> => {
  throw new Error('offline');
};
export const electron = {
  app: {
    userAgentFallback: '',
    getPath: () => folder,
    getVersion: () => '1.0.0',
    commandLine: { getSwitchValue: () => '' },
    quit: () => void calls.push('quit'),
    releaseSingleInstanceLock: () => void calls.push('release'),
    requestSingleInstanceLock: () => Boolean(calls.push('lock')),
  },
  BaseWindow: FakeWindow,
  BrowserWindow: FakeWindow,
  WebContentsView: FakeView,
  screen: {},
  dialog: { showMessageBox: async () => ({ response: 0 }) },
  shell: { showItemInFolder: () => void calls.push('show') },
  ipcMain: new EventEmitter(),
  powerMonitor: { getSystemIdleTime: () => idle.seconds },
  net: { fetch: offline, isOnline: () => true },
  session: { fromPartition: () => oneSession },
  Notification: class {
    static isSupported = (): boolean => false;
  },
};

/** Loads a module of the app with the stand-in in the place of Electron. */
export function withFakeElectron<T>(name: string): T {
  const need = createRequire(__filename);
  const Module = need('node:module') as any;
  const load = Module._load;
  Module._load = function (id: string, ...rest: unknown[]) {
    return id === 'electron' ? electron : load.call(this, id, ...rest);
  };
  try {
    return need(name) as T;
  } finally {
    Module._load = load;
  }
}
