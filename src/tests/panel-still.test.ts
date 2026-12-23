import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDefaultConfig } from '../config/defaults';
import { validateAndNormalizeConfig } from '../config/store';
import { STILL_AFTER_MS, STILL_REFRESH_MS, panelInUse, stillPlan, type StillPanel } from '../shared/panel-still';

const now = 10_000_000;
const panel = (id: string, more: Partial<StillPanel> = {}): StillPanel => ({ id, inputAt: 0, liveUntil: 0, busy: false, stillAt: null, ...more });

describe('ValorIdle pictures', () => {
  it('keeps the last account touched live, or the first one', () => {
    assert.equal(panelInUse([panel('a'), panel('b')]), 'a');
    assert.equal(panelInUse([panel('a', { inputAt: 5 }), panel('b', { inputAt: 9 })]), 'b');
    assert.equal(panelInUse([]), null);
  });

  it('takes one picture at a time, never of the account in use', () => {
    assert.deepEqual(stillPlan(true, [panel('a'), panel('b'), panel('c')], now), { live: [], take: 'b' });
    assert.deepEqual(stillPlan(true, [panel('a'), panel('b', { stillAt: now - 1 }), panel('c')], now), { live: [], take: 'c' });
    assert.deepEqual(stillPlan(true, [panel('a')], now), { live: [], take: null });
  });

  it('takes the oldest picture again when it is due', () => {
    const old = now - STILL_REFRESH_MS;
    assert.equal(stillPlan(true, [panel('a'), panel('b', { stillAt: old }), panel('c', { stillAt: old - 1 })], now).take, 'c');
    assert.equal(stillPlan(true, [panel('a'), panel('b', { stillAt: old + 1 })], now).take, null);
  });

  it('gives the live page back at once when it is used, busy or switched off', () => {
    const still = { stillAt: now - 1 };
    // Used now, it takes the place of the other one, which becomes the picture.
    assert.deepEqual(stillPlan(true, [panel('a'), panel('b', { ...still, inputAt: now })], now), { live: ['b'], take: 'a' });
    assert.deepEqual(stillPlan(true, [panel('a'), panel('b', { ...still, busy: true })], now).live, ['b']);
    assert.deepEqual(stillPlan(true, [panel('a'), panel('b', { ...still, liveUntil: now + 1 })], now).live, ['b']);
    assert.deepEqual(stillPlan(false, [panel('a'), panel('b', still)], now), { live: ['b'], take: null });
  });

  it('waits after the last touch', () => {
    const used = panel('a', { inputAt: now });
    assert.equal(stillPlan(true, [used, panel('b', { inputAt: now - STILL_AFTER_MS + 1 })], now).take, null);
    assert.equal(stillPlan(true, [used, panel('b', { inputAt: now - STILL_AFTER_MS })], now).take, 'b');
  });

  it('is on unless turned off', () => {
    assert.equal(createDefaultConfig().valorStill, undefined);
    assert.equal(validateAndNormalizeConfig({ ...createDefaultConfig(), valorStill: false }).valorStill, false);
  });
});
