import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pageLowPriority, pageShouldSleep, WAKE_HOLD_MS, wakeDeadline, type PageSleepState } from '../shared/page-sleep';

const hidden: PageSleepState = {
  gameId: 'valoridle',
  displayed: false,
  controlled: false,
  parked: false,
  keepAwake: false,
  awakeUntil: 0,
  now: 1_000,
};

describe('hidden game pages sleep', () => {
  it('sleeps only ValorIdle and PokeIdle pages off the screen', () => {
    assert.equal(pageShouldSleep(hidden), true);
    assert.equal(pageShouldSleep({ ...hidden, gameId: 'pokeidle' }), true);
    assert.equal(pageShouldSleep({ ...hidden, gameId: 'farmricochet' }), false);
    assert.equal(pageShouldSleep({ ...hidden, displayed: true }), false);
  });

  it('stays awake under the control bridge, parked, kept awake or woken', () => {
    assert.equal(pageShouldSleep({ ...hidden, controlled: true }), false);
    assert.equal(pageShouldSleep({ ...hidden, parked: true }), false);
    assert.equal(pageShouldSleep({ ...hidden, keepAwake: true }), false);
    assert.equal(pageShouldSleep({ ...hidden, awakeUntil: 1_001 }), false);
    assert.equal(pageShouldSleep({ ...hidden, awakeUntil: 1_000 }), true);
  });

  it('keeps the page awake after the last wake, never cutting a longer one', () => {
    assert.equal(wakeDeadline(0, 1_000, 20_000), 21_000);
    assert.equal(wakeDeadline(21_000, 5_000, 20_000), 25_000);
    assert.equal(wakeDeadline(60_000, 5_000, 1_000), 60_000);
    assert.equal(wakeDeadline(0, 1_000, -5), 1_000);
    assert.equal(wakeDeadline(0, 1_000, Number.NaN), 1_000 + WAKE_HOLD_MS);
  });

  it('lowers the priority only at night and only for hidden game pages', () => {
    const page = { night: true, gameId: 'valoridle', displayed: false, controlled: false };
    assert.equal(pageLowPriority(page), true);
    assert.equal(pageLowPriority({ ...page, night: false }), false);
    assert.equal(pageLowPriority({ ...page, displayed: true }), false);
    assert.equal(pageLowPriority({ ...page, controlled: true }), false);
    assert.equal(pageLowPriority({ ...page, gameId: 'lives' }), false);
  });
});
