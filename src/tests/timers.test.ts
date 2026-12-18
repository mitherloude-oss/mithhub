import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  normalizeReminderTimers,
  tickDueReminderTimers,
  type ReminderTimer,
} from '../shared/timers';

describe('global reminder timers', () => {
  it('normalizes valid timers, clamps intervals, and drops malformed entries', () => {
    const now = 1_760_000_000_000;
    const normalized = normalizeReminderTimers([
      { id: 't1', label: 'Boss Mundial', gameId: 'uoidle', intervalMinutes: 30, recurring: true, nextFireAt: now + 60_000, sendToDiscord: true, enabled: true },
      { id: 't1', label: 'Duplicate ignored', intervalMinutes: 10 },
      { id: 't2', label: 'Clamped', intervalMinutes: 99999, nextFireAt: now + 60_000 },
      { id: '', label: 'Missing id' },
      null,
    ]);
    assert.equal(normalized.length, 2);
    assert.equal(normalized[0]?.id, 't1');
    assert.equal(normalized[0]?.sendToDiscord, true);
    assert.equal(normalized[1]?.intervalMinutes, 1440);
  });

  it('ticks one-shot and recurring timers cleanly without mutating inputs', () => {
    const now = 1_760_000_000_000;
    const timers: ReminderTimer[] = [
      {
        id: 'oneshot',
        label: 'Colher fazenda',
        gameId: 'sunflowerland',
        intervalMinutes: 15,
        recurring: false,
        nextFireAt: now - 1000,
        sendToDiscord: false,
        enabled: true,
      },
      {
        id: 'repeat',
        label: 'Checar drops',
        gameId: null,
        intervalMinutes: 30,
        recurring: true,
        nextFireAt: now - 5 * 60_000,
        sendToDiscord: true,
        enabled: true,
      },
      {
        id: 'future',
        label: 'Depois',
        gameId: null,
        intervalMinutes: 60,
        recurring: false,
        nextFireAt: now + 30 * 60_000,
        sendToDiscord: false,
        enabled: true,
      },
    ];

    const res = tickDueReminderTimers(timers, now);
    assert.equal(res.changed, true);
    assert.deepEqual(res.due.map((t) => t.id), ['oneshot', 'repeat']);
    assert.equal(res.nextTimers[0]?.enabled, false);
    assert.equal(res.nextTimers[1]?.enabled, true);
    assert.ok((res.nextTimers[1]?.nextFireAt ?? 0) > now);
    assert.equal(res.nextTimers[2]?.nextFireAt, timers[2]?.nextFireAt);
  });
});
