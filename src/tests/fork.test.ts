import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { createDefaultConfig, DEFAULT_GAMES } from '../config/defaults';
import { sanitizeConfigForExport, validateAndNormalizeConfig } from '../config/store';
import { startControlBridge } from '../main/control-bridge';
import type { PanelManager } from '../main/views';
import { GAME_CATALOG } from '../shared/catalog';
import { gameSaveRule, readSaveFromStorage } from '../shared/game-saves';
import { CAN_INSTALL_UPDATES, GITHUB_REPO, matchesDigest } from '../shared/updater';

interface Descriptor { port: number; token: string; mode: string }

describe('own hub', () => {
  it('never installs a release of the original project over this one', () => {
    assert.equal(CAN_INSTALL_UPDATES, GITHUB_REPO !== 'muinoscaio/idle-multi-viewer');
  });

  it('starts a new installation with nothing acting by itself, and keeps it on for who already used it', () => {
    const fresh = validateAndNormalizeConfig(createDefaultConfig());
    assert.deepEqual([fresh.returnToHunt, fresh.reloadStopped, fresh.autoSimple, fresh.firstSteps], [false, false, false, true]);
    assert.deepEqual([fresh.lives?.autoClaimChests, fresh.lives?.openOnStart], [false, false]);
    assert.deepEqual([fresh.valorLight, validateAndNormalizeConfig({ ...createDefaultConfig(), valorLight: false }).valorLight], [undefined, false]);
    const { returnToHunt: _a, reloadStopped: _b, autoSimple: _c, firstSteps: _d, ...older } = createDefaultConfig();
    const kept = validateAndNormalizeConfig(older);
    assert.deepEqual([kept.returnToHunt, kept.reloadStopped, kept.autoSimple, kept.firstSteps], [undefined, undefined, undefined, undefined]);
  });

  it('only accepts a download equal to the published file', () => {
    const hex = 'a'.repeat(64);
    assert.equal(matchesDigest(`sha256:${hex}`, hex), true);
    for (const wrong of [null, undefined, '', hex, `sha256:${'b'.repeat(64)}`, `md5:${hex}`]) assert.equal(matchesDigest(wrong, hex), false);
  });

  it('opens games without anyone\'s referral code', () => {
    for (const { id, url } of [...DEFAULT_GAMES, ...GAME_CATALOG]) {
      const { search, pathname } = new URL(url);
      assert.equal(search, '', id);
      assert.doesNotMatch(pathname, /^\/(r|i)\//, id);
    }
  });

  it('keeps local program access off by default, rejects unknown modes and never exports it', () => {
    assert.equal(createDefaultConfig().controlBridge, undefined);
    const withMode = (controlBridge: unknown) =>
      validateAndNormalizeConfig({ ...createDefaultConfig(), controlBridge });
    assert.equal(withMode('everything').controlBridge, undefined);
    assert.equal(withMode(true).controlBridge, undefined);
    assert.equal(withMode('read').controlBridge, 'read');
    assert.equal(sanitizeConfigForExport(withMode('full')).controlBridge, undefined);
  });
});

describe('game save reading', () => {
  it('only reads known games on their own site', () => {
    assert.ok(gameSaveRule('valoridle', 'https://valoridle.com.br/?x=1'));
    assert.equal(gameSaveRule('valoridle', 'https://accounts.google.com/'), null);
    assert.equal(gameSaveRule('valoridle', 'https://valoridle.com.br.evil.com/'), null);
    assert.equal(gameSaveRule('pokeidle', 'https://pokeidle.io/'), null);
    assert.equal(gameSaveRule('constructor', 'https://valoridle.com.br/'), null);
  });

  it('returns the save and nothing else from the storage', () => {
    const entries = [
      ['token', 'segredo'],
      ['valor-idle-save-v1:conta:backup', 'velho'],
      ['valor-idle-save-v1:conta', '{"v":1}'],
    ];
    const storage = (list: string[][]) => ({
      length: list.length,
      key: (index: number) => list[index]?.[0] ?? null,
      getItem: (key: string) => list.find(([name]) => name === key)?.[1] ?? null,
    });
    const { keyPattern } = gameSaveRule('valoridle', 'https://valoridle.com.br/')!;
    assert.equal(readSaveFromStorage(storage(entries), keyPattern), '{"v":1}');
    assert.equal(readSaveFromStorage(storage(entries.slice(0, 2)), keyPattern), null);
  });
});

describe('local control bridge', () => {
  const cleanups: Array<() => void> = [];
  afterEach(() => cleanups.splice(0).reverse().forEach((run) => run()));

  async function start(mode: 'read' | 'full') {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hub-bridge-'));
    cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
    const opened: string[] = [];
    const lookups: boolean[] = [];
    const panels = {
      controlStatus: { activeGameId: 'valoridle' },
      ensureGame: (id: string) => opened.push(id) > 0,
      getControlView: (_game: string, _profile: string, open: boolean) => {
        lookups.push(open);
        return undefined;
      },
    } as unknown as PanelManager;
    const stop = startControlBridge(panels, dir, () => ({ ok: true }), mode);
    cleanups.push(stop);
    const file = path.join(dir, 'control-bridge.json');
    for (let i = 0; i < 100 && !fs.existsSync(file); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const info = JSON.parse(fs.readFileSync(file, 'utf8')) as Descriptor;
    const call = (method: string, route: string, token = info.token) =>
      fetch(`http://127.0.0.1:${info.port}${route}`, {
        method,
        headers: { authorization: `Bearer ${token}` },
        ...(method === 'POST' && { body: JSON.stringify({ gameId: 'valoridle', profileId: 'profile-1' }) }),
      }).then((response) => response.status);
    return { call, info, file, stop, opened, lookups };
  }

  it('requires the token', async () => {
    const { call } = await start('full');
    assert.equal(await call('GET', '/status', 'x'.repeat(64)), 401);
    assert.equal(await call('GET', '/status'), 200);
  });

  it('only looks in read mode, and never opens a game', async () => {
    const { call, info, opened, lookups } = await start('read');
    assert.equal(info.mode, 'read');
    assert.equal(await call('GET', '/status'), 200);
    assert.equal(await call('GET', '/telemetry'), 200);
    for (const route of ['/ensure-game', '/reload', '/zoom', '/input', '/click-text', '/batch']) {
      assert.equal(await call('POST', route), 403, route);
    }
    assert.equal(await call('POST', '/dom'), 404);
    assert.equal(await call('GET', '/save?gameId=valoridle&profileId=profile-1'), 404);
    assert.equal(await call('GET', '/screenshot?gameId=valoridle&profileId=profile-1'), 404);
    assert.deepEqual(opened, []);
    assert.deepEqual(lookups, [false, false, false]);
  });

  it('can open games in full mode', async () => {
    const { call, opened } = await start('full');
    assert.equal(await call('POST', '/ensure-game'), 200);
    assert.deepEqual(opened, ['valoridle']);
  });

  it('removes its address file and stops answering when switched off', async () => {
    const { call, file, stop } = await start('full');
    stop();
    assert.equal(fs.existsSync(file), false);
    await assert.rejects(call('GET', '/status'));
  });
});
