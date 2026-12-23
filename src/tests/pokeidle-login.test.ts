/* eslint-disable @typescript-eslint/no-explicit-any */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { folder, withFakeElectron } from './fake-electron';
import { currentHubAlerts } from '../shared/hub-alerts';
import { createPokeIdleTracker, summarizePokeIdleTracker } from '../shared/pokeidle';

const source = (name: string): string => fs.readFileSync(path.join(__dirname, '../../src', name), 'utf8').replace(/\r\n/g, '\n');

describe('a PokeIdle account waiting for the person', () => {
  it('says it left the login even with a hunt saved, and only that', () => {
    const now = Date.now();
    const tracker = createPokeIdleTracker('p', now - 10 * 60_000);
    tracker.session = { startedAt: now - 20 * 60_000, durationMs: 60_000, drops: [], spent: { ball: {}, potion: {}, revive: {} } } as any;
    assert.equal(summarizePokeIdleTracker(tracker, now).signedOut, false);
    tracker.loginShown = true;
    const account = summarizePokeIdleTracker(tracker, now);
    assert.equal(account.signedOut, true);
    const kinds = currentHubAlerts({ pokeidle: { p: { ...account, status: 'stopped' } }, valoridle: {}, panels: {} } as any, now).map(({ key }) => key);
    assert.deepEqual(kinds, ['pokeidle:p:signed-out']);
  });

  it('is told apart from one that only stopped', () => {
    const { PokeIdleSummaryManager } = withFakeElectron<any>('../main/pokeidle-summary');
    const summary = new PokeIdleSummaryManager(() => true, () => {}, path.join(folder, 'paces.json'));
    const waits = (over: object): boolean => {
      summary.entries.set('p', { tracker: { ...createPokeIdleTracker('p'), ...over } });
      return summary.waitsForPerson('p');
    };
    assert.deepEqual([{}, { humanCheck: true }, { sessionTaken: true }, { loginShown: true }].map(waits), [false, true, true, true]);
    assert.equal(summary.waitsForPerson('other'), false);
    summary.dispose();
  });

  it('is never loaded again by ULTRA or for its weight', () => {
    const window = source('main/window.ts');
    const free = /const pokeFree = [\s\S]*?;\n/.exec(window)?.[0] ?? '';
    assert.match(free, /waitsForPerson\(profileId\)/);
    assert.doesNotMatch(free, /\.log\(/);
    assert.match(window, /: !autoHunt\?\.isBusy\(profileId\) && !pokeIdleSummary\.waitsForPerson\(profileId\);/);
  });
});
