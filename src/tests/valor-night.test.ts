import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  parseValorScreen,
  rememberValorScreen,
  switchValorScreen,
  valorLightWant,
  type ValorLightMode,
  type ValorScreen,
} from '../shared/valoridle-light';

/** The parts of the game page the switch touches, with economy and reduced motion as body classes. */
function game(eco: boolean, gfx: string, rm: boolean) {
  const page = { eco, gfx, rm };
  const changes: string[] = [];
  const doc = {
    getElementById: (id: string) => (id === 'hudEco' ? {} : null),
    body: { classList: { contains: (name: string) => (name === 'rm' ? page.rm : page.eco) }, appendChild: () => {} },
    createElement: () => {
      const field = { style: {}, dataset: {} as Record<string, string>, value: '', checked: false, remove: () => {}, dispatchEvent: () => {
        changes.push(field.dataset.chg);
        if (field.dataset.chg === 'gfx') page.gfx = field.value;
        else if (field.dataset.chg === 'rm') page.rm = field.checked;
        else page.eco = field.checked;
      } };
      return field;
    },
  } as unknown as Document;
  const storage = {
    length: 1,
    key: () => 'save:1',
    getItem: () => JSON.stringify({ savedAt: 5, set: { gfx: page.gfx } }),
  } as unknown as Storage;
  return {
    page,
    changes,
    run: (back: ValorScreen | null, mode?: ValorLightMode) => switchValorScreen(doc, storage, '^save:', back, mode),
  };
}

describe('ValorIdle at night', () => {
  it('reduces the motion and gives back what the account had', () => {
    const tab = game(false, 'alta', false);
    const was = tab.run(null, 'night');
    assert.deepEqual(was, { eco: false, gfx: 'alta', rm: false });
    assert.deepEqual(tab.page, { eco: true, gfx: 'baixa', rm: true });
    const kept = rememberValorScreen(undefined, was!, 'night')!;
    tab.run(kept, 'full');
    assert.deepEqual(tab.page, { eco: false, gfx: 'alta', rm: false });
  });

  it('back to side by side, keeps the light fight and gives back only the motion', () => {
    const tab = game(false, 'auto', false);
    const kept = rememberValorScreen(undefined, tab.run(null, 'light')!, 'light')!;
    assert.deepEqual(kept, { eco: false, gfx: 'auto' });
    const night = rememberValorScreen(kept, tab.run(kept, 'night')!, 'night')!;
    assert.deepEqual(night, { eco: false, gfx: 'auto', rm: false });
    tab.run(night, 'light');
    assert.deepEqual(tab.page, { eco: true, gfx: 'baixa', rm: false });
    assert.deepEqual(rememberValorScreen(night, tab.run(night, 'light')!, 'light'), { eco: false, gfx: 'auto' });
  });

  it('leaves alone the motion the player turned off at night and an account that already had it', () => {
    const changed = game(true, 'baixa', false);
    changed.run({ eco: false, gfx: 'auto', rm: false }, 'full');
    assert.deepEqual(changed.page, { eco: false, gfx: 'auto', rm: false });
    assert.equal(changed.changes.includes('rm'), false);
    const own = game(true, 'baixa', true);
    own.run(null, 'night');
    assert.deepEqual(own.changes, []);
  });

  it('a second night keeps the motion found the first time', () => {
    const saved = { eco: false, gfx: 'auto', rm: false };
    assert.deepEqual(rememberValorScreen(saved, { eco: true, gfx: 'baixa', rm: true }, 'night'), saved);
    assert.equal(rememberValorScreen(saved, { eco: true, gfx: 'baixa' }, 'full'), null);
  });

  it('reads files with and without the motion', () => {
    assert.deepEqual(parseValorScreen({ eco: true, gfx: 'media' }), { eco: true, gfx: 'media' });
    assert.deepEqual(parseValorScreen({ eco: true, gfx: 'media', rm: false }), { eco: true, gfx: 'media', rm: false });
    assert.deepEqual(parseValorScreen({ eco: true, gfx: 'media', rm: 'x' }), { eco: true, gfx: 'media' });
  });

  it('picks the change each panel needs', () => {
    const want = (alone: boolean | null, night: boolean, done?: ValorLightMode, saved?: ValorScreen, enabled = true) =>
      valorLightWant({ enabled, night, alone, done, saved });
    const saved = { eco: false, gfx: 'auto' };
    assert.equal(want(null, false), null);
    assert.equal(want(false, false), 'light');
    assert.equal(want(true, false, 'light', saved), 'full');
    assert.equal(want(true, false, undefined, undefined), null);
    assert.equal(want(null, true, 'light', saved), 'night');
    assert.equal(want(true, true, 'full'), 'night');
    assert.equal(want(null, true, 'night', saved), null);
    assert.equal(want(null, false, 'night', { ...saved, rm: false }), 'light');
    assert.equal(want(null, false, undefined, { ...saved, rm: true }), 'light');
    assert.equal(want(true, false, 'night', { ...saved, rm: false }), 'full');
    // Night follows the light fight option: off, the accounts get their settings back.
    assert.equal(want(null, true, 'night', { ...saved, rm: false }, false), 'full');
    assert.equal(want(null, true, undefined, undefined, false), null);
  });
});
