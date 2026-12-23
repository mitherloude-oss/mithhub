import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDefaultConfig } from '../config/defaults';
import { validateAndNormalizeConfig } from '../config/store';
import { ULTRA_BACK_MS, ULTRA_SETTLE_MS, ultraStep, wantsUltra, withEcoLevel, writeUltra } from '../shared/eco-level';

const store = (value?: string) => {
  const map = new Map(value === undefined ? [] : [['cfg-ultra', value]]);
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) } as unknown as Storage;
};

describe('Ultra Eco', () => {
  it('is off unless chosen', () => {
    assert.equal(createDefaultConfig().ultraEco, undefined);
    assert.equal(validateAndNormalizeConfig({ ...createDefaultConfig(), ultraEco: true }).ultraEco, true);
    assert.equal(validateAndNormalizeConfig({ ...createDefaultConfig(), ultraEco: 'yes' }).ultraEco, undefined);
  });

  it('covers every game with numbers and uncovers them all on leaving', () => {
    const start = { ...createDefaultConfig(), activeGameId: 'pokeidle' };
    const eco = withEcoLevel(start, 'eco');
    assert.deepEqual([eco.summaryGameIds, eco.ultraEco], [['pokeidle'], undefined]);
    const ultra = withEcoLevel({ ...start, games: [{ id: 'pokeidle' }, { id: 'valoridle' }, { id: 'other' }] }, 'ultra');
    assert.deepEqual([ultra.summaryGameIds, ultra.ultraEco], [['pokeidle', 'valoridle'], true]);
    const off = withEcoLevel(ultra, 'off');
    assert.deepEqual([off.summaryGameIds, off.ultraEco], [[], undefined]);
  });

  it('waits for the choice to last, changes each account once and gives it back', () => {
    assert.equal(ultraStep({ want: true, sinceMs: ULTRA_SETTLE_MS - 1, before: undefined }), null);
    assert.equal(ultraStep({ want: true, sinceMs: ULTRA_SETTLE_MS, before: undefined }), 'on');
    assert.equal(ultraStep({ want: true, sinceMs: ULTRA_SETTLE_MS, before: false }), null);
    assert.equal(ultraStep({ want: false, sinceMs: ULTRA_BACK_MS, before: false }), 'off');
    assert.equal(ultraStep({ want: false, sinceMs: ULTRA_BACK_MS - 1, before: false }), null);
    assert.equal(ultraStep({ want: false, sinceMs: ULTRA_SETTLE_MS, before: undefined }), null);
  });

  it('gives the normal look to games on screen', () => {
    const now = { ultraEco: true, windowHidden: false, numbersOnly: true, openAlone: false };
    assert.equal(wantsUltra(now), true);
    assert.equal(wantsUltra({ ...now, numbersOnly: false }), false);
    assert.equal(wantsUltra({ ...now, openAlone: true }), false);
    assert.equal(wantsUltra({ ...now, numbersOnly: false, windowHidden: true }), true);
    // Plain Eco: only while the numbers are what PokeIdle shows.
    const eco = { ...now, ultraEco: false };
    assert.equal(wantsUltra(eco), true);
    assert.equal(wantsUltra({ ...eco, windowHidden: true }), true);
    assert.equal(wantsUltra({ ...eco, openAlone: true }), false);
    assert.equal(wantsUltra({ ...eco, numbersOnly: false, windowHidden: true }), false);
  });

  it('leaves alone an account that already used ULTRA or left it by itself', () => {
    const own = store('1');
    assert.deepEqual(writeUltra(own, 'cfg-ultra', 'on', false), { was: true, changed: false });
    assert.deepEqual(writeUltra(own, 'cfg-ultra', 'off', true), { was: true, changed: false });
    const page = store();
    assert.deepEqual(writeUltra(page, 'cfg-ultra', 'on', false), { was: false, changed: true });
    assert.deepEqual(writeUltra(page, 'cfg-ultra', 'off', false), { was: true, changed: true });
    assert.equal(page.getItem('cfg-ultra'), '0');
    assert.deepEqual(writeUltra(page, 'cfg-ultra', 'off', false), { was: false, changed: false });
  });
});
