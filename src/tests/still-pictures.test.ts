/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { STILL_REFRESH_MS } from '../shared/panel-still';
import { FakeWindow, withFakeElectron } from './fake-electron';

const { PanelManager } = withFakeElectron<any>('../main/views');
const IDS = ['p1', 'p2', 'p3', 'p4'];
const settle = async (): Promise<void> => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
};

describe('pictures of the ValorIdle accounts out of use', () => {
  let panels: any;
  const at = (id: string): any => panels.panels.get(`valoridle:${id}`);
  const shown = (): string => IDS.filter((id) => at(id).state.stillAt !== undefined).join(' ');
  const pass = async (ms: number): Promise<void> => {
    for (let left = ms; left > 0; left -= 100) {
      mock.timers.tick(Math.min(100, left));
      await settle();
    }
  };
  /** One look at the panels; the own clock of the hub is off. */
  const look = async (): Promise<void> => {
    const done = panels.syncStills();
    await pass(4_000);
    await done;
  };
  const looks = async (times: number): Promise<void> => {
    for (let i = 0; i < times; i += 1) await look();
  };
  beforeEach(async () => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
    panels = new PanelManager(new FakeWindow(), {
      version: 1, activeGameId: 'valoridle', valorLight: false,
      profiles: IDS.map((id) => ({ id, label: id, partition: `persist:${id}` })),
      games: [{ id: 'valoridle', name: 'ValorIdle', url: 'https://valoridle.com/', profileIds: IDS, layoutMode: 'grid-2x2' }],
    }, () => {});
    clearInterval(panels.stillTimer);
    for (const panel of panels.panels.values()) Object.assign(panel, { liveUntil: 0, awakeUntil: 0 }).state.isLoading = false;
    await looks(3);
  });
  afterEach(() => {
    panels.dispose();
    mock.timers.reset();
  });

  it('tells the game it was shown and hidden once each time, at most every 5 minutes', async () => {
    assert.ok(STILL_REFRESH_MS >= 5 * 60_000);
    assert.equal(shown(), 'p2 p3 p4');
    const { notices } = at('p2').view.webContents;
    // The game saves to its server at each "hidden".
    assert.deepEqual(notices, ['hidden']);
    for (let i = 0; i < 30; i += 1) await look();
    assert.deepEqual(notices, ['hidden']);
    await pass(STILL_REFRESH_MS);
    await looks(3);
    assert.deepEqual(notices, ['hidden', 'visible', 'hidden']);
    assert.equal(at('p1').view.webContents.captures, 0);
  });

  for (const [name, capture] of [
    ['is refused', () => Promise.reject(new Error('no surface'))],
    ['comes out empty', async () => ({ isEmpty: () => true })],
    ['never answers', () => new Promise(() => {})],
  ] as const) {
    it(`leaves the account live and serves the others when a picture ${name}`, async () => {
      const page = at('p2').view.webContents;
      const good = page.capture;
      page.capture = capture;
      await pass(STILL_REFRESH_MS);
      const from = Date.now();
      await looks(4);
      assert.equal(shown(), 'p3 p4');
      assert.equal(at('p2').view.visible, true);
      assert.ok(at('p3').state.stillAt >= from && at('p4').state.stillAt >= from);
      assert.equal(page.captures, 2);
      page.capture = good;
      await pass(30_000);
      await looks(2);
      assert.equal(shown(), 'p2 p3 p4');
    });
  }

  it('drops a picture of another size or zoom', async () => {
    panels.setPanelZoom('valoridle', 'p3', 1.5);
    assert.equal(shown(), 'p2 p4');
    assert.equal(at('p3').view.visible || at('p3').reveal !== undefined, true);
    panels.setFocusedProfile('p2');
    assert.equal(at('p2').state.stillAt, undefined);
  });

  it('stays live for a while after a job of the hub', async () => {
    const end = panels.beginControl(at('p4').view);
    end();
    await looks(2);
    assert.equal(shown(), 'p2 p3');
    // A short job in the middle of a new picture.
    await pass(STILL_REFRESH_MS);
    const done = panels.syncStills();
    await pass(100);
    const [busy] = IDS.filter((id) => at(id).view.visible && at(id).state.stillAt !== undefined);
    panels.keepAwake('valoridle', busy, true);
    await pass(100);
    panels.keepAwake('valoridle', busy, false);
    await pass(4_000);
    await done;
    await look();
    assert.equal(at(busy).state.stillAt, undefined);
  });
});
