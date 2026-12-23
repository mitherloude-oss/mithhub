/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { FakeWindow, idle, oneSession, withFakeElectron, type FakePage } from './fake-electron';

const { PanelManager } = withFakeElectron<any>('../main/views');
const KEY = 'pokeidle:b';
const config = (over: object = {}, ids = ['a', 'b', 'c']): any => ({
  version: 1,
  activeGameId: 'pokeidle',
  profiles: ['a', 'b', 'c'].map((id) => ({ id, label: id, partition: `persist:${id}` })),
  games: [{ id: 'pokeidle', name: 'PokeIdle', url: 'https://pokeidle.io/', profileIds: ids, layoutMode: 'columns-3' }],
  ...over,
});
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};
const later = async (ms: number): Promise<void> => {
  mock.timers.tick(ms);
  await settle();
};

describe('a page that closes itself', () => {
  let panels: any;
  let window: FakeWindow;
  const page = (): FakePage => panels.panels.get(KEY).view.webContents;
  const open = (over: object = {}): void => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
    window = new FakeWindow();
    panels = new PanelManager(window, config(over), () => {});
  };
  afterEach(() => {
    panels.dispose();
    mock.timers.reset();
  });

  it('keeps its place, breaks nothing else and opens again', async () => {
    open();
    page().close();
    const { state } = panels.panels.get(KEY);
    assert.equal(state.isCrashed, true);
    assert.deepEqual(page().loaded, []);
    panels.layout();
    panels.setConfig(config());
    panels.getPanelProcessIds();
    assert.equal(panels.pagesOf('pokeidle').length, 3);
    await later(3_500);
    assert.deepEqual(page().loaded, ['https://pokeidle.io/']);
    assert.equal(window.contentView.children.length, 3);
  });

  it('may still be placed in the moment it takes to say it closed', () => {
    open();
    const panel = panels.panels.get(KEY);
    panel.view.webContents = undefined;
    assert.doesNotThrow(() => panels.placePanel(panel));
    assert.doesNotThrow(() => panels.setAsleep(panel, true));
  });

  it('is opened by the button when nothing opens it alone', async () => {
    open({ autoRecoverCrashedTabs: false });
    page().close();
    await later(60_000);
    assert.deepEqual(page().loaded, []);
    panels.reloadPanel('pokeidle', 'b');
    assert.deepEqual(page().loaded, ['https://pokeidle.io/']);
  });

  it('does not open again what the hub or the person closed', async () => {
    open();
    panels.suspendPanel('pokeidle', 'b');
    await later(60_000);
    assert.equal(panels.panels.has(KEY), false);
    panels.setConfig(config({}, ['a', 'c']));
    await later(60_000);
    assert.deepEqual([...panels.panels.keys()], ['pokeidle:a', 'pokeidle:c']);
    assert.equal(window.contentView.children.length, 2);
  });
});

describe('what a page of a game asks', () => {
  const opened: string[] = [];
  const window = new FakeWindow();
  const panels = new PanelManager(window, config(), () => {}, undefined, undefined, undefined, undefined, (_game: string, channel: { slug: string }) => Boolean(opened.push(channel.slug)));
  const page = panels.panels.get(KEY).view.webContents as FakePage;
  const ask = (url: string): string => page.open!({ url, features: '' }).action;
  const download = (gesture: boolean, from = page): boolean => {
    let cancelled = false;
    oneSession.emit('will-download', { preventDefault: () => (cancelled = true) }, { hasUserGesture: () => gesture, getFilename: () => 'x' }, from);
    return !cancelled;
  };

  it('opens a stream and downloads only when the person asked', () => {
    assert.equal(ask('https://www.twitch.tv/aaaa'), 'deny');
    assert.deepEqual(opened, []);
    assert.equal(download(false), false);
    assert.equal(download(true), true);
    // Other windows (a login, for example) go on opening.
    assert.equal(ask('https://discord.com/oauth2/authorize'), 'allow');
    page.emit('input-event', {}, { type: 'mouseDown' });
    assert.equal(ask('https://www.twitch.tv/bbbb'), 'deny');
    assert.deepEqual(opened, ['bbbb']);
    // A save the server takes long to build arrives without the click.
    assert.equal(download(false), true);
  });

  it('knows the window a click opened, and a click only the PC saw', () => {
    const popup = new FakeWindow({ webPreferences: { session: oneSession } });
    page.emit('did-create-window', popup);
    assert.equal(download(false, popup.webContents), true);
    popup.webContents.loaded.push('https://accounts.google.com/x');
    popup.webContents.emit('did-navigate', {}, 'https://accounts.google.com/x', 200);
    assert.equal(popup.title, 'accounts.google.com · page');
    popup.destroy();
    panels.inputAt.clear();
    window.focused = true;
    idle.seconds = 0;
    assert.equal(ask('https://www.twitch.tv/cccc'), 'deny');
    assert.deepEqual(opened, ['bbbb', 'cccc']);
    panels.dispose();
  });
});
