/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { FakeWindow, oneSession, withFakeElectron } from './fake-electron';

const wait = (ms = 20): Promise<void> => new Promise((done) => setTimeout(done, ms));
const sockets: Socket[] = [];
class Socket extends EventTarget {
  static OPEN = 1;
  readyState = 1;
  constructor() {
    super();
    sockets.push(this);
    setTimeout(() => this.dispatchEvent(new Event('open')), 1);
  }
  send(): void {}
  /** The server is silent: the end only comes when the connection gives up. */
  close(): void {
    this.readyState = 2;
  }
  end(): void {
    this.readyState = 3;
    this.dispatchEvent(new Event('close'));
  }
  hear(message: object): void {
    this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(message) }));
  }
}

it('keeps the new MisterFC connection when the old one ends late', async (t) => {
  (globalThis as any).WebSocket = Socket;
  t.mock.method(oneSession.cookies, 'get', async () => [{ name: 'a', value: 'b' }]);
  const { MisterFcEcoManager } = withFakeElectron<any>('../main/misterfc-eco');
  const eco = new MisterFcEcoManager(new FakeWindow(), () => [{ id: 'p', label: 'P', partition: 'persist:p' }], () => {});
  await eco.enableEco('p');
  await wait();
  sockets[0].hear({ t: 'bemvindo', id: 'j' });
  await eco.reconnect('p');
  await wait();
  sockets[1].hear({ t: 'bemvindo', id: 'j' });
  const session = eco.sessions.get('p');
  const alive = (): boolean[] => [Boolean(session.pingTimer), Boolean(session.pollTimer), session.socket === sockets.at(-1)];
  assert.deepEqual(alive(), [true, true, true]);
  sockets[0].end();
  assert.deepEqual(alive(), [true, true, true]);
  // The connection in use ending still counts as a fall.
  sockets[1].end();
  assert.deepEqual(alive(), [false, false, false]);
  eco.dispose();
});
