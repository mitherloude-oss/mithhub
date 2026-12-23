import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import type { WebContents } from 'electron';
import { createExclusive } from '../main/valor-actions';
import * as lab from '../main/valor-lab';
import { ValorIdleManager } from '../main/valoridle';

const until = async (ready: () => boolean): Promise<void> => {
  for (let i = 0; i < 200 && !ready(); i += 1) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(ready());
};

/** A game page that obeys the hub's clicks; `deaf` ignores them. */
function page(options: { deaf?: boolean; market?: unknown[]; offers?: unknown[]; dia?: string; fight?: string; needs?: string } = {}) {
  const save = { party: [1], heroes: [{ id: 1, a: 0, r: 4, b: [1, 1, 1, 1, 1, 1], lv: 5, ab: [0, 1], eq: {} }], items: [], prog: { cur: 60, max: 60, auto: true }, pad: 'x'.repeat(300) };
  const pressed: unknown[] = [];
  const saved: boolean[] = [];
  const contents = {
    on: () => {},
    once: () => {},
    isDestroyed: () => false,
    isCrashed: () => false,
    isLoadingMainFrame: () => false,
    getURL: () => 'https://valoridle.com.br/',
    executeJavaScriptInIsolatedWorld: (_world: number, [{ code }]: Array<{ code: string }>) => {
      if (code.includes('SITE_BUILD')) return Promise.resolve({ save: JSON.stringify(save), build: 'x', market: options.market ?? [], dia: options.dia });
      if (code.includes('readValorMarketPage')) return Promise.resolve({ tab: 'buy', ready: true, error: '', more: false, shown: 0, kind: '', query: '', filters: {} });
      if (code.includes('readValorMarket')) return Promise.resolve(options.offers ?? []);
      if (code.includes('pressValorMarket')) return Promise.resolve(true);
      if (code.includes('mode-tag')) return Promise.resolve({ tab: 'jogar', fight: options.fight ?? '', needs: options.needs ?? null, inputAt: 0 });
      // Asks the game to write the save now: changes nothing, and keeps the window the person has open.
      if (code.includes('"chg":"fps60"')) return Promise.resolve(void saved.push(code.includes('closeModal')));
      const stage = /"act":"goStage","s":(\d+)/.exec(code);
      pressed.push(stage ? Number(stage[1]) : 'auto');
      if (!options.deaf && stage) Object.assign(save.prog, { cur: Number(stage[1]), auto: false });
      return Promise.resolve(undefined);
    },
  };
  return { contents: contents as unknown as WebContents, pressed, saved, save, options };
}

describe('valoridle with several accounts', () => {
  let manager: ValorIdleManager | null = null;
  const open = (pages: Record<string, ReturnType<typeof page>>): ValorIdleManager => {
    manager = new ValorIdleManager('no-folder', null, () => {});
    // The same waits, in the same order, 20 times shorter.
    Object.assign((manager as unknown as { deps: object }).deps, { wait: (ms: number) => new Promise((resolve) => setTimeout(resolve, ms / 20)) });
    for (const [id, { contents }] of Object.entries(pages)) manager.observe(id, contents);
    return manager;
  };
  const stateOf = (id: string) => manager!.snapshot.analyses[id];
  afterEach(() => {
    manager?.dispose();
    mock.restoreAll();
  });

  it('changes the stage of two accounts at the same time, each with its own warning', async () => {
    const [a, b] = [page({ deaf: true }), page()];
    const hub = open({ a, b });
    const slow = hub.goToStage('a', 39).catch((error: Error) => error.message);
    const quick = hub.goToStage('b', 49);
    assert.deepEqual([stateOf('a').moving, stateOf('b').moving], ['now', 'now']);
    await quick;
    assert.deepEqual([stateOf('a').moving, stateOf('b').moving, hub.snapshot.profiles.b.stage], ['late', null, 49]);
    assert.ok(b.saved.length > 0 && !b.saved.includes(true));
    void slow;
  });

  it('waits for the end of a dungeon instead of giving up, without holding the other account', async () => {
    const [a, b] = [page({ fight: 'Masmorra' }), page()];
    const hub = open({ a, b });
    const waiting = hub.goToStage('a', 39);
    await hub.goToStage('b', 49);
    assert.deepEqual([a.pressed, stateOf('a').moving, b.save.prog.cur], [[], 'late', 49]);
    a.options.fight = '';
    await waiting;
    assert.deepEqual([a.pressed, stateOf('a').moving, a.save.prog.cur], [['auto', 39], null, 39]);
  });

  it('says what to do when the game wants the person, and presses nothing', async () => {
    const a = page({ needs: 'human' });
    const hub = open({ a });
    await assert.rejects(hub.goToStage('a', 39), /verificação de humano/);
    Object.assign(a.options, { needs: null });
    Object.assign(a.save, { sleep: { at: 1 } });
    await assert.rejects(hub.goToStage('a', 39), /soneca/);
    assert.deepEqual([a.pressed, stateOf('a').moving], [[], null]);
  });

  it('takes one action at a time in the same account, and only the last stage asked while waiting', async () => {
    const a = page();
    const hub = open({ a });
    const first = hub.goToStage('a', 39);
    await until(() => a.pressed.length === 2);
    await Promise.all([first, hub.goToStage('a', 45), hub.goToStage('a', 49)]);
    assert.deepEqual(a.pressed, ['auto', 39, 'auto', 49]);
    assert.deepEqual([a.save.prog.cur, stateOf('a').moving], [49, null]);
  });

  it('simulates one account at a time, and the others still change stage', async () => {
    const answers: Array<(error: Error) => void> = [];
    mock.method(globalThis, 'fetch', () => new Promise((_resolve, reject) => answers.push(reject)));
    const hub = open({ a: page(), b: page() });
    await hub.analyze(['a'], 'items');
    await hub.analyze(['b'], 'items');
    await until(() => answers.length === 1);
    assert.deepEqual([stateOf('a').status, stateOf('b').status], ['running', 'queued']);
    await assert.rejects(hub.analyze(['a'], 'new'), /já está rodando/);
    await hub.goToStage('b', 19);
    answers[0](new Error('offline'));
    await until(() => answers.length === 2);
    assert.match(stateOf('a').error ?? '', /baixar o código/);
    assert.deepEqual([stateOf('a').status, stateOf('b').status, stateOf('b').error], ['idle', 'running', null]);
    answers[1](new Error('offline'));
    await until(() => stateOf('b').status === 'idle');
  });

  it('tells in each account why its analysis did not start', async () => {
    const hub = open({ a: page() });
    await hub.analyze(['a', 'closed'], 'market');
    await until(() => ['a', 'closed'].every((id) => stateOf(id).status === 'idle'));
    assert.match(stateOf('a').error ?? '', /Nenhum anúncio/);
    assert.match(stateOf('closed').error ?? '', /Não achei o save/);
    await assert.rejects(hub.applySwaps(['a'], false), /Analise esta conta primeiro/);
  });

  it('tells the Market search the diamonds of the screen, which the save never has', async () => {
    const offer = { id: 'x', by: 1, pot: 0, kind: 'item', name: 'Bota', r: 4, info: 'Bota', lines: ['+50 Defesa'], bars: [], price: 10, cur: 'dia', mode: 'compra', mine: false };
    const asked: unknown[] = [];
    mock.method(lab, 'leanValorGame', () => Promise.resolve({ build: 'x', json: '{}' }));
    mock.method(lab, 'startValorLab', (_game: unknown, { files }: { files: Record<string, string> }) => {
      if (files.market) asked.push((JSON.parse(files.save) as { dia?: unknown }).dia);
      return { result: Promise.reject(new Error('enough')), stop: () => {}, cores: 2 };
    });
    const hub = open({ a: page({ offers: [offer], dia: '1,5K' }), b: page({ offers: [offer], dia: '' }) });
    await hub.analyze(['a', 'b'], 'market');
    await until(() => ['a', 'b'].every((id) => stateOf(id).status === 'idle'));
    assert.deepEqual(asked, [1500, null]);
  });

  it('reads the Market in an account with nothing going on, whatever the first one is doing', async () => {
    const [a, b, c] = [page(), page({ fight: 'Masmorra' }), page()];
    const hub = open({ a, b, c });
    let finish = (): void => {};
    const refining = hub.runExclusive('a', () => new Promise<void>((resolve) => (finish = resolve)));
    await hub.analyze(['a', 'c'], 'market');
    await until(() => stateOf('c').status === 'idle');
    assert.match(stateOf('c').error ?? '', /Nenhum anúncio/);
    assert.deepEqual([a.saved.length, b.saved.length], [0, 0]);
    finish();
    await refining;
  });

  it('gives the account back when its page freezes in the middle of a click', async (t) => {
    const a = page();
    const answer = a.contents.executeJavaScriptInIsolatedWorld.bind(a.contents);
    Object.assign(a.contents, { executeJavaScriptInIsolatedWorld: (...args: Parameters<typeof answer>) => (args[1][0].code.includes('pressValorAction') ? new Promise(() => {}) : answer(...args)) });
    const hub = open({ a });
    t.mock.timers.enable({ apis: ['setTimeout'] });
    let error = '';
    void hub.goToStage('a', 39).catch((problem: Error) => (error = problem.message));
    for (let i = 0; i < 60 && !error; i += 1) {
      t.mock.timers.tick(1_000);
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.match(error, /parou de responder/);
    assert.equal(stateOf('a').moving, null);
    assert.equal(await hub.runExclusive('a', () => Promise.resolve('livre')), 'livre');
  });

  it('frees the account when the action fails', async () => {
    const alone = createExclusive();
    await assert.rejects(alone('a', () => Promise.reject(new Error('x'))), /x/);
    assert.equal(await alone('a', () => alone('b', () => Promise.resolve(1))), 1);
  });
});
