import assert from 'node:assert/strict';
import path from 'node:path';
import { before, describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';

// The renderer is built as ES modules; this file is CommonJS, so it loads the built module at run time.
interface FormatModule {
  compactNumber(value: number, locale: string): string;
  formatNumber(value: number, locale: string, maxDecimals?: number, minDecimals?: number): string;
  formatDay(day: string, locale: string, shape: 'short' | 'long' | 'weekday'): string;
  supplySpan(hours: number): { value: number; unit: 'min' | 'h' | 'days' | 'over30' };
  supplyTone(hoursLeft: number | null): 'neutral' | 'warn' | 'danger';
  sameShortNumber(a: number, b: number, locale: string): boolean;
}

let f: FormatModule;
before(async () => {
  const file = pathToFileURL(path.join(__dirname, '..', 'renderer', 'format.js')).href;
  // A real import(): TypeScript would turn a plain one into require().
  const load = new Function('url', 'return import(url)') as (url: string) => Promise<FormatModule>;
  f = await load(file);
});

describe('numbers on the simple cards', () => {
  it('writes compact numbers in the language format', () => {
    assert.equal(f.compactNumber(157_600_000, 'pt-BR'), '157,6\u00a0M');
    assert.equal(f.compactNumber(157_600_000, 'en'), '157.6\u00a0M');
    assert.equal(f.compactNumber(14_236, 'pt-BR'), '14,2\u00a0k');
    assert.equal(f.compactNumber(950, 'pt-BR'), '950');
    assert.equal(f.compactNumber(-2_500_000, 'pt-BR'), '-2,5\u00a0M');
  });

  it('keeps the same text as toLocaleString, in every language', () => {
    const date = new Date(2026, 11, 18, 12);
    for (const locale of ['pt-BR', 'en', 'es']) {
      for (const value of [0, 7, 1.25, 999.96, 1234, 98_765_432.1]) {
        assert.equal(f.formatNumber(value, locale), value.toLocaleString(locale));
        assert.equal(f.formatNumber(value, locale, 1), value.toLocaleString(locale, { maximumFractionDigits: 1 }));
        assert.equal(f.formatNumber(value, locale, 1, 1), value.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
      }
      assert.equal(f.formatDay('2026-12-18', locale, 'short'), date.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' }));
      assert.equal(f.formatDay('2026-12-18', locale, 'long'), date.toLocaleDateString(locale, { weekday: 'short', day: '2-digit', month: '2-digit' }));
      assert.equal(f.formatDay('2026-12-18', locale, 'weekday'), date.toLocaleDateString(locale, { weekday: 'short' }));
    }
  });

  it('shows one XP number when both read the same, two when they differ', () => {
    assert.equal(f.sameShortNumber(157_600_000, 157_640_000, 'pt-BR'), true);
    assert.equal(f.sameShortNumber(157_600_000, 98_100_000, 'pt-BR'), false);
  });

  it('says how long supplies last in minutes, hours, days or over a month', () => {
    assert.deepEqual(f.supplySpan(0.5), { value: 30, unit: 'min' });
    assert.deepEqual(f.supplySpan(12), { value: 12, unit: 'h' });
    assert.deepEqual(f.supplySpan(48), { value: 48, unit: 'h' });
    assert.deepEqual(f.supplySpan(96), { value: 4, unit: 'days' });
    assert.deepEqual(f.supplySpan(24 * 45), { value: 30, unit: 'over30' });
  });

  it('warns under 6 hours and marks an empty supply', () => {
    assert.equal(f.supplyTone(null), 'neutral');
    assert.equal(f.supplyTone(12), 'neutral');
    assert.equal(f.supplyTone(5.9), 'warn');
    assert.equal(f.supplyTone(0), 'danger');
  });
});
