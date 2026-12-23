/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { FakePage, fakeSession, withFakeElectron } from './fake-electron';

const { attachGoogle400Recovery } = withFakeElectron<any>('../main/sessions');
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
const BAD = 'https://accounts.google.com/o/oauth2/auth?wrong';

/** Google answers each address with the code of `answer`; the title comes a moment after the address. */
async function visit(answer: (url: string, names: string[]) => number, addresses = [BAD]): Promise<{ left: string[]; loads: number }> {
  const session = fakeSession([['SID', '.google.com'], ['LOGIN_INFO', '.youtube.com'], ['game', 'pokeidle.io']].map(([name, domain]) => ({ name, domain, path: '/', secure: true })));
  const page = new FakePage(session);
  attachGoogle400Recovery(page);
  const names = (): string[] => session.list.map((one: { name: string }) => one.name);
  let loads = 0;
  const arrive = (url: string): void => {
    const visits = page.loaded.push(url);
    const code = answer(url, names());
    page.emit('did-navigate', {}, url, code);
    // A page already left no longer changes the title.
    setTimeout(() => page.loaded.length === visits && page.emit('page-title-updated', {}, code === 400 ? 'Error 400 (Bad Request)!!1' : 'Sign in'), 2);
  };
  page.loadURL = async (url: string) => {
    loads += 1;
    assert.ok(loads < 6, 'never a loop');
    await wait(3);
    arrive(url);
  };
  for (const url of addresses) {
    arrive(url);
    await wait(60);
  }
  return { left: names(), loads };
}

describe('error 400 in a Google login', () => {
  it('keeps the login when only the request of the site was wrong', async () => {
    assert.deepEqual(await visit((url) => (url === BAD ? 400 : 200)), { left: ['SID', 'LOGIN_INFO', 'game'], loads: 1 });
  });
  it('clears damaged cookies of Google, and only those', async () => {
    assert.deepEqual(await visit((_url, names) => (names.includes('SID') ? 400 : 200)), { left: ['LOGIN_INFO', 'game'], loads: 2 });
  });
  it('stops when Google always refuses', async () => {
    assert.equal((await visit(() => 400)).loads, 2);
  });
  it('does not clear for another wrong request in the same window, nor for other sites', async () => {
    assert.deepEqual((await visit((url) => (url === BAD ? 400 : 200), [BAD, BAD])).left, ['SID', 'LOGIN_INFO', 'game']);
    assert.deepEqual(await visit(() => 400, ['https://example.com/']), { left: ['SID', 'LOGIN_INFO', 'game'], loads: 0 });
  });
});
