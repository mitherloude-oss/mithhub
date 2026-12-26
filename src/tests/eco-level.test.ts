import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDefaultConfig } from '../config/defaults';
import { validateAndNormalizeConfig } from '../config/store';
import { allUltra, ecoGameIds, ecoLevelOf, ULTRA_BACK_MS, ULTRA_SETTLE_MS, ultraStep, wantsUltra, withEcoLevel, writeUltra } from '../shared/eco-level';

const store = (value?: string) => {
  const map = new Map(value === undefined ? [] : [['cfg-ultra', value]]);
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) } as unknown as Storage;
};

describe('Ultra Eco', () => {
  it('is off unless chosen', () => {
    const base = createDefaultConfig();
    assert.equal(base.ultraGameIds, undefined);
    const read = (more: object) => validateAndNormalizeConfig({ ...base, ...more }).ultraGameIds;
    assert.deepEqual(read({ summaryGameIds: ['pokeidle'], ultraGameIds: ['pokeidle', 'gone', 7] }), ['pokeidle']);
    // Without the numbers there is no Ultra Eco.
    assert.equal(read({ summaryGameIds: [], ultraGameIds: ['pokeidle'] }), undefined);
    assert.equal(read({ ultraGameIds: 'pokeidle' }), undefined);
  });

  it('keeps on whoever used the old one, which was for every game', () => {
    const old = validateAndNormalizeConfig({ ...createDefaultConfig(), ultraEco: true, summaryGameIds: ['pokeidle'] });
    assert.equal(allUltra(old), true);
    assert.equal('ultraEco' in old, false);
    assert.equal(validateAndNormalizeConfig({ ...createDefaultConfig(), ultraEco: 'yes' }).ultraGameIds, undefined);
  });

  it('is chosen for each game without touching the others', () => {
    const start: Parameters<typeof allUltra>[0] = { activeGameId: 'valoridle', games: [{ id: 'pokeidle' }, { id: 'valoridle' }, { id: 'other' }] };
    const levels = (config: Parameters<typeof allUltra>[0]) => [ecoLevelOf(config, 'pokeidle'), ecoLevelOf(config, 'valoridle')];
    const poke = withEcoLevel(start, 'ultra', ['pokeidle']);
    assert.deepEqual(levels(poke), ['ultra', 'off']);
    assert.equal(allUltra(poke), false);
    // The game on screen, when none is named.
    const both = withEcoLevel(poke, 'ultra');
    assert.deepEqual(levels(both), ['ultra', 'ultra']);
    assert.equal(allUltra(both), true);
    assert.deepEqual(levels(withEcoLevel(both, 'eco')), ['ultra', 'eco']);
    assert.deepEqual(levels(withEcoLevel(both, 'off')), ['ultra', 'off']);
    const off = withEcoLevel(both, 'off', ['pokeidle', 'valoridle']);
    assert.deepEqual([off.summaryGameIds, off.ultraGameIds], [[], undefined]);
  });

  it('leaves out games without it', () => {
    assert.deepEqual(ecoGameIds({ games: [{ id: 'pokeidle', launchMode: 'external' }, { id: 'valoridle' }, { id: 'huntera' }] }), ['valoridle']);
    assert.equal(allUltra({ activeGameId: 'huntera', games: [{ id: 'huntera' }], summaryGameIds: ['huntera'], ultraGameIds: ['huntera'] }), false);
    const huntera: Parameters<typeof allUltra>[0] = { activeGameId: 'huntera', games: [{ id: 'huntera' }] };
    assert.equal(withEcoLevel(huntera, 'ultra').ultraGameIds, undefined);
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
