import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cpuBetween, diaryLine, diaryTail, type DiaryInput, type DiaryProcess } from '../shared/consumption-diary';

const MB = 1024;

function input(processes: DiaryProcess[], now: number, previous = new Map<number, { at: number; seconds: number }>()): DiaryInput {
  return {
    now,
    night: true,
    cores: 4,
    freeBytes: 3 * 1024 ** 3,
    processes,
    panels: [
      { gameId: 'valoridle', profileId: 'p2', pid: 20 },
      { gameId: 'valoridle', profileId: 'p1', pid: 10 },
      { gameId: 'pokeidle', profileId: 'p1', pid: 30 },
    ],
    lives: [{ channelId: 'twitch:canal', pid: 40 }],
    previous,
  };
}

const proc = (pid: number, type: string, ramMb: number, cpuSeconds: number | null, cpuPercent = 0): DiaryProcess => ({
  pid,
  type,
  ramKb: ramMb * MB,
  privateKb: ramMb * 2 * MB,
  cpuSeconds,
  cpuPercent,
});

describe('consumption diary', () => {
  it('writes memory and processor of each account, stream and the GPU process', () => {
    const previous = new Map<number, { at: number; seconds: number }>();
    const at = Date.UTC(2026, 11, 21, 3, 0);
    const first = [proc(1, 'Browser', 200, 10), proc(2, 'GPU', 900, 100), proc(10, 'Tab', 700, 50), proc(20, 'Tab', 4_000, 80), proc(30, 'Tab', 300, null, 2.5), proc(40, 'Tab', 250, 5)];
    const line = diaryLine(input(first, at, previous));
    assert.equal(line.at, '2026-12-21T03:00:00.000Z');
    assert.equal(line.night, true);
    assert.deepEqual(Object.keys(line.games), ['pokeidle:p1', 'valoridle:p1', 'valoridle:p2']);
    assert.deepEqual(line.games['valoridle:p2'], { ram: 4_000, priv: 8_000, cpu: 0 });
    // Without the processor seconds, Electron's own average is used.
    assert.equal(line.games['pokeidle:p1'].cpu, 2.5);
    assert.deepEqual(line.lives, { 'twitch:canal': { ram: 250, priv: 500, cpu: 0 } });
    assert.deepEqual(line.gpu, { ram: 900, priv: 1_800, cpu: 0 });
    assert.equal(line.main?.ram, 200);
    assert.equal(line.total.ram, 200 + 900 + 700 + 4_000 + 300 + 250);
    assert.equal(line.freeMb, 3 * 1024);

    // Ten minutes later: the GPU used 240 s of processor over 4 cores, 10% of the machine.
    const later = at + 600_000;
    const second = [proc(2, 'GPU', 950, 340), proc(20, 'Tab', 4_600, 80 + 24)];
    const next = diaryLine(input(second, later, previous));
    assert.equal(next.gpu?.cpu, 10);
    assert.equal(next.games['valoridle:p2'].cpu, 1);
    // A closed page is no longer written, and its processor count is forgotten.
    assert.equal(next.games['valoridle:p1'], undefined);
    assert.deepEqual([...previous.keys()].sort(), [2, 20]);
    assert.equal(next.main, null);
  });

  it('gives no average for a new process, a restarted one or a clock going back', () => {
    assert.equal(cpuBetween(undefined, 1_000, 5, 4), null);
    assert.equal(cpuBetween({ at: 0, seconds: 50 }, 1_000, 5, 4), null);
    assert.equal(cpuBetween({ at: 1_000, seconds: 5 }, 1_000, 6, 4), null);
    assert.equal(cpuBetween({ at: 0, seconds: 0 }, 1_000, null, 4), null);
    // Never above the whole machine.
    assert.equal(cpuBetween({ at: 0, seconds: 0 }, 1_000, 10, 1), 100);
  });

  it('keeps only the newest whole lines once the file grows too big', () => {
    const lines = Array.from({ length: 100 }, (_, i) => `{"n":${i},"canal":"ação"}`);
    const text = `${lines.join('\n')}\n`;
    assert.equal(diaryTail(text, text.length * 2, 100), null);
    const tail = diaryTail(text, 1_000, 300);
    assert.ok(tail !== null && tail.length > 0);
    assert.ok(Buffer.byteLength(tail, 'utf8') <= 300);
    for (const kept of tail.trimEnd().split('\n')) assert.ok(lines.includes(kept), kept);
    // The newest line always stays.
    assert.ok(tail.endsWith(`${lines[99]}\n`));
  });
});
