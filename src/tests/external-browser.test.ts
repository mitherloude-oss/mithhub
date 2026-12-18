import * as assert from 'node:assert/strict';
import * as path from 'node:path';
import { test } from 'node:test';
import { validateAndNormalizeConfig } from '../config/store';
import {
  buildExternalBrowserArgs,
  isSafeBrowserProfileDirectory,
  parseBrowserProfileSpec,
  resolveExternalProfileDir,
  sanitizeProfileSlug,
} from '../shared/external-browser';

test('parseBrowserProfileSpec validates canonical and legacy profile directory hints safely', () => {
  assert.deepEqual(parseBrowserProfileSpec('chrome:Default'), {
    browserId: 'chrome',
    profileDirectory: 'Default',
  });
  assert.deepEqual(parseBrowserProfileSpec('edge:Profile 2'), {
    browserId: 'edge',
    profileDirectory: 'Profile 2',
  });
  assert.deepEqual(parseBrowserProfileSpec('Profile 7'), {
    browserId: null,
    profileDirectory: 'Profile 7',
  });
  assert.equal(parseBrowserProfileSpec(''), null);
  assert.equal(parseBrowserProfileSpec('chrome:../evil'), null);
  assert.equal(parseBrowserProfileSpec('unknown:Default'), null);
  assert.equal(isSafeBrowserProfileDirectory('Profile 4'), true);
  assert.equal(isSafeBrowserProfileDirectory('../cookies'), false);
});

test('buildExternalBrowserArgs supports official --profile-directory for existing Chrome/Edge profiles', () => {
  const args = buildExternalBrowserArgs({
    url: 'https://farmricochet.com/play?ref=muinos',
    profileDirectory: 'Profile 4',
    bounds: { x: 0, y: 0, width: 960, height: 540 },
  });
  assert.deepEqual(args, [
    '--profile-directory=Profile 4',
    '--window-position=0,0',
    '--window-size=960,540',
    '--app=https://farmricochet.com/play?ref=muinos',
  ]);
});

test('sanitizeProfileSlug and resolveExternalProfileDir isolate directories per browser and profile', () => {
  assert.equal(sanitizeProfileSlug('../Profile 2!!'), 'profile2');
  const chromeDir = resolveExternalProfileDir('/tmp/user-data', 'chrome', 'profile-1');
  const edgeDir = resolveExternalProfileDir('/tmp/user-data', 'edge', 'profile-1');
  assert.equal(chromeDir, path.join('/tmp/user-data', 'browser-profiles', 'chrome', 'profile-1'));
  assert.equal(edgeDir, path.join('/tmp/user-data', 'browser-profiles', 'edge', 'profile-1'));
  assert.notEqual(chromeDir, edgeDir);
});

test('buildExternalBrowserArgs builds grid bounds, mute and app/normal window flags cleanly', () => {
  const appArgs = buildExternalBrowserArgs({
    url: 'https://farmricochet.com/play?ref=muinos',
    profileDir: '/tmp/p1',
    bounds: { x: 10.4, y: 20.6, width: 800, height: 450 },
    muted: true,
    normalWindow: false,
  });
  assert.deepEqual(appArgs, [
    '--user-data-dir=/tmp/p1',
    '--no-first-run',
    '--no-default-browser-check',
    '--window-position=10,21',
    '--window-size=800,450',
    '--mute-audio',
    '--app=https://farmricochet.com/play?ref=muinos',
  ]);

  const normalArgs = buildExternalBrowserArgs({
    url: 'https://farmricochet.com/play?ref=muinos',
    profileDir: '/tmp/p1',
    normalWindow: true,
  });
  assert.equal(normalArgs[normalArgs.length - 1], 'https://farmricochet.com/play?ref=muinos');
});

test('config store defaults Farm Ricochet to external Chrome/Edge mode and preserves explicit user override', () => {
  const defaultCfg = validateAndNormalizeConfig({});
  const farmDefault = defaultCfg.games.find((g) => g.id === 'farmricochet');
  const pokeDefault = defaultCfg.games.find((g) => g.id === 'pokeidle');
  assert.equal(farmDefault?.launchMode, 'external');
  assert.equal(pokeDefault?.launchMode, undefined);

  const overrideCfg = validateAndNormalizeConfig({
    ...defaultCfg,
    games: defaultCfg.games.map((g) =>
      g.id === 'farmricochet' ? { ...g, launchMode: 'embedded' as const } : g,
    ),
  });
  assert.equal(overrideCfg.games.find((g) => g.id === 'farmricochet')?.launchMode, 'embedded');
});
