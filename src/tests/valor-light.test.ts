import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ownRamKb } from '../shared/metrics';
import { parseValorScreen, switchValorScreen, type ValorScreen } from '../shared/valoridle-light';

/** The parts of the game page the switch touches. */
function game(eco: boolean, gfx: string | undefined, started = true) {
  const set: { eco: boolean; gfx?: string } = { eco, gfx };
  const changes: string[] = [];
  const doc = {
    getElementById: (id: string) => (started && id === 'hudEco' ? {} : null),
    body: { classList: { contains: () => set.eco }, appendChild: () => {} },
    createElement: () => {
      const field = { style: {}, dataset: {} as Record<string, string>, value: '', checked: false, remove: () => {}, dispatchEvent: () => {
        changes.push(field.dataset.chg);
        if (field.dataset.chg === 'gfx') set.gfx = field.value;
        else set.eco = field.checked;
      } };
      return field;
    },
  } as unknown as Document;
  const storage = { length: 2, key: (i: number) => ['token', 'save:1'][i], getItem: () => JSON.stringify({ savedAt: 5, set }) } as unknown as Storage;
  return { set, changes, run: (back: ValorScreen | null) => switchValorScreen(doc, storage, '^save:', back) };
}

describe('light ValorIdle fights', () => {
  it('uses the game settings and gives back what the account had', () => {
    const page = game(false, undefined);
    const before = page.run(null);
    assert.deepEqual([before, page.set], [{ eco: false, gfx: 'auto' }, { eco: true, gfx: 'baixa' }]);
    page.run(before);
    assert.deepEqual(page.set, { eco: false, gfx: 'auto' });
  });

  it('keeps the economy of who already used it and what the player changed meanwhile', () => {
    const own = game(true, 'baixa');
    assert.deepEqual([own.run(null), own.changes], [{ eco: true, gfx: 'baixa' }, []]);
    own.run({ eco: true, gfx: 'baixa' });
    assert.deepEqual(own.changes, []);
    const changed = game(false, 'media');
    changed.run({ eco: false, gfx: 'alta' });
    assert.deepEqual(changed.changes, []);
  });

  it('waits for the game to start and refuses a broken file', () => {
    assert.equal(game(false, 'auto', false).run(null), null);
    assert.equal(parseValorScreen({ eco: true, gfx: 'x' }), null);
  });
});

describe('memory near the Task Manager', () => {
  it('leaves out the shared files and the reserved memory', () => {
    const mb = 1024;
    assert.equal(Math.round(ownRamKb(1279 * mb, 1193 * mb) / mb), 1099);
    assert.ok(ownRamKb(1309 * mb, 2801 * mb) < 1200 * mb);
    assert.equal(ownRamKb(0, 300), 300);
    assert.equal(ownRamKb(50 * mb), 5 * mb);
  });
});
