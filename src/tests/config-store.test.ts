import { GAME_CATALOG } from '../shared/catalog';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createDefaultConfig } from '../config/defaults';
import {
  loadConfig,
  sanitizeConfigForExport,
  saveConfig,
  validateAndNormalizeConfig,
} from '../config/store';
import type { AppConfig } from '../shared/types';
import { fitZoomFor, savedZoomFor, withGameZoom, withoutZoom, withPanelZoom } from '../shared/zoom';

describe('config store', () => {
  it('keeps the chosen look, and turns the old night mode into Ultra Eco', () => {
    const base = createDefaultConfig();
    assert.equal(validateAndNormalizeConfig({ ...base, look: 'vitrine' }).look, 'vitrine');
    assert.equal(validateAndNormalizeConfig({ ...base, look: 'outro' }).look, undefined);
    const old = validateAndNormalizeConfig({ ...base, nightMode: true });
    assert.deepEqual(old.ultraGameIds, old.games.map(({ id }) => id).filter((id) => id === 'pokeidle' || id === 'valoridle'));
    assert.equal('nightMode' in old, false);
  });

  it('shrinks ValorIdle to its place until the person picks a zoom', () => {
    const valor = { id: 'valoridle', profileIds: ['a', 'b'] } as never as Parameters<typeof fitZoomFor>[0];
    assert.equal(fitZoomFor(valor, 'a', 921, 478), 0.53);
    // Beside the open side panel, and in a narrow column: the team stays in one row.
    assert.equal(fitZoomFor(valor, 'a', 721, 477), 0.53);
    assert.equal(fitZoomFor(valor, 'a', 614, 989), 0.51);
    assert.equal(fitZoomFor(valor, 'a', 1700, 980), 1);
    assert.equal(fitZoomFor(valor, 'a', 300, 200), 0.5);
    assert.equal(fitZoomFor({ ...valor, id: 'pokeidle' }, 'a', 848, 478), null);
    const chosen = withPanelZoom(valor, 'a', 0.8);
    assert.equal(fitZoomFor(chosen, 'a', 848, 478), null);
    assert.equal(fitZoomFor(chosen, 'b', 848, 478), 0.53);
    assert.equal(fitZoomFor(withoutZoom(chosen, 'a'), 'a', 848, 478), 0.53);
    assert.deepEqual(withoutZoom(withGameZoom(chosen, 0.9)), valor);
  });

  it('keeps the zoom of each game and screen after closing the app', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'idle-zoom-'));
    const file = path.join(dir, 'config.json');
    const base = createDefaultConfig();
    const change = (config: AppConfig, edit: (game: AppConfig['games'][number]) => AppConfig['games'][number]) => ({
      ...config,
      games: config.games.map((game) => (game.id === 'pokeidle' ? edit(game) : game)),
    });
    const pokeidle = () => loadConfig(file).games.find((game) => game.id === 'pokeidle')!;

    saveConfig(file, change(base, (game) => withPanelZoom(withGameZoom(game, 0.8), 'profile-2', 1.3)));
    assert.equal(savedZoomFor(pokeidle(), 'profile-1'), 0.8);
    assert.equal(savedZoomFor(pokeidle(), 'profile-2'), 1.3);
    assert.equal(savedZoomFor(loadConfig(file).games.find((game) => game.id === 'uoidle')!, 'profile-1'), 1);

    saveConfig(file, change(loadConfig(file), (game) => withGameZoom(game, 1)));
    assert.equal(savedZoomFor(pokeidle(), 'profile-2'), 1);

    saveConfig(file, change(base, (game) => ({
      ...game, zoomFactor: 99, zoomByProfile: { 'profile-1': 'x', ghost: 1.2 } as never,
    })));
    assert.equal(savedZoomFor(pokeidle(), 'profile-1'), 1);
    assert.equal(pokeidle().zoomByProfile, undefined);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('never switches off profiles of someone already over an account limit', () => {
    const base = createDefaultConfig();
    const defaultFarm = base.games.find((g) => g.id === 'farmricochet');
    assert.ok(defaultFarm, 'farmricochet should be present in defaults');
    assert.equal(defaultFarm.maxProfiles, 1);
    assert.equal(defaultFarm.layoutMode, 'single-full');
    assert.deepEqual(defaultFarm.profileIds, ['profile-1']);

    const raw = {
      ...base,
      games: base.games.map((game) =>
        game.id === 'farmricochet'
          ? {
              ...game,
              profileIds: ['profile-1', 'profile-2', 'profile-3', 'profile-4'],
              layoutMode: 'grid-2x2' as const,
            }
          : game,
      ),
    };

    const normalized = validateAndNormalizeConfig(raw);
    const farm = normalized.games.find((g) => g.id === 'farmricochet');

    assert.ok(farm, 'farmricochet should be present');
    assert.equal(farm.maxProfiles, 1);
    assert.equal(farm.layoutMode, 'grid-2x2');
    assert.deepEqual(farm.profileIds, ['profile-1', 'profile-2', 'profile-3', 'profile-4']);
  });

  it('rejects unsafe URLs for custom games and replaces unsafe URLs on built-in games with safe defaults', () => {
    const base = createDefaultConfig();
    const raw = {
      ...base,
      games: [
        {
          id: 'pokeidle',
          name: 'PokeIdle',
          url: 'javascript:alert(1)',
          profileIds: ['profile-1'],
          layoutMode: 'single-full',
        },
        {
          id: 'uoidle',
          name: 'UOIdle',
          url: 'file:///etc/passwd',
          profileIds: ['profile-1'],
          layoutMode: 'single-full',
        },
        {
          id: 'bad-custom-js',
          name: 'Bad JS',
          url: 'javascript:alert(1)',
          profileIds: ['profile-1'],
          layoutMode: 'single-full',
        },
        {
          id: 'bad-custom-file',
          name: 'Bad File',
          url: 'file:///etc/passwd',
          profileIds: ['profile-1'],
          layoutMode: 'single-full',
        },
      ],
    };

    const normalized = validateAndNormalizeConfig(raw);

    const pokeidle = normalized.games.find((g) => g.id === 'pokeidle');
    const uoidle = normalized.games.find((g) => g.id === 'uoidle');
    assert.equal(pokeidle?.url, 'https://pokeidle.io/');
    assert.equal(uoidle?.url, 'https://uoidle.com/');
    assert.equal(
      normalized.games.some((g) => g.id === 'bad-custom-js'),
      false,
    );
    assert.equal(
      normalized.games.some((g) => g.id === 'bad-custom-file'),
      false,
    );
  });

  it('atomically saves and loads custom games and custom profiles in a temp directory', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'idle-viewer-test-'));
    try {
      const configPath = path.join(tempDir, 'nested', 'config.json');
      const customConfig: AppConfig = {
        version: 1,
        activeGameId: 'custom-idle',
        globalMuted: true,
        minimizeToTray: true,
        theme: 'dark',
        profiles: [
          {
            id: 'profile-1',
            label: 'Main Account',
            partition: 'persist:profile-1',
            chromeProfileHint: 'Default',
          },
          {
            id: 'custom-alt',
            label: 'Alt Custom Profile',
            partition: 'persist:custom-alt',
          },
        ],
        games: [
          {
            id: 'custom-idle',
            name: 'Custom Idle Game',
            url: 'https://example.com/idle',
            profileIds: ['profile-1', 'custom-alt'],
            maxProfiles: 2,
            layoutMode: 'grid-2x2',
            accentColor: '#3b82f6',
          },
        ],
      };

      const saved = saveConfig(configPath, customConfig);
      assert.deepEqual(saved, customConfig);

      // No leftover temporary files should remain after atomic rename.
      const filesInDir = fs.readdirSync(path.dirname(configPath));
      assert.deepEqual(filesInDir, ['config.json']);

      const loaded = loadConfig(configPath);
      assert.deepEqual(loaded, customConfig);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('prevents duplicate normalized partitions across profiles', () => {
    const base = createDefaultConfig();
    const raw = {
      ...base,
      profiles: [
        {
          id: 'profile-1',
          label: 'Profile 1',
          partition: 'persist:shared',
        },
        {
          id: 'profile-2',
          label: 'Profile 2',
          partition: '  persist:shared  ',
        },
        {
          id: 'profile-3',
          label: 'Profile 3',
          partition: 'persist:profile-2',
        },
        {
          id: 'profile-4',
          label: 'Profile 4',
          partition: 'persist:shared',
        },
      ],
    };

    const normalized = validateAndNormalizeConfig(raw);
    const partitions = normalized.profiles.map((p) => p.partition);

    assert.equal(partitions.length, 4);
    assert.equal(new Set(partitions).size, 4);
    assert.equal(partitions[0], 'persist:shared');
  });

  it('caps every game to at most 8 profiles while respecting explicit maxProfiles on custom games', () => {
    const base = createDefaultConfig();
    const nineProfiles = [
      ...base.profiles,
      ...[5, 6, 7, 8, 9].map((n) => ({
        id: `profile-${n}`,
        label: `Profile ${n}`,
        partition: `persist:profile-${n}`,
      })),
    ];
    const allNineIds = nineProfiles.map((p) => p.id);
    const raw = {
      ...base,
      profiles: nineProfiles,
      games: [
        ...base.games.map((game) =>
          game.id === 'pokeidle' || game.id === 'farmricochet'
            ? {
                ...game,
                profileIds: allNineIds,
                maxProfiles: 10,
              }
            : game,
        ),
        {
          id: 'custom-limited',
          name: 'Custom Limited',
          url: 'https://example.com/limited',
          profileIds: ['profile-1', 'profile-2', 'profile-3', 'profile-4'],
          maxProfiles: 2,
          layoutMode: 'grid-2x2' as const,
        },
      ],
    };

    const normalized = validateAndNormalizeConfig(raw);
    const pokeidle = normalized.games.find((g) => g.id === 'pokeidle');
    const farm = normalized.games.find((g) => g.id === 'farmricochet');
    const customLimited = normalized.games.find((g) => g.id === 'custom-limited');

    assert.ok(pokeidle);
    assert.equal(pokeidle.profileIds.length, 8);
    assert.equal(pokeidle.maxProfiles, 4, 'the official limit wins over the saved value');

    assert.ok(farm);
    assert.equal(farm.maxProfiles, 1);
    assert.equal(farm.profileIds.length, 8);

    assert.ok(customLimited);
    assert.equal(customLimited.maxProfiles, 2);
    assert.deepEqual(customLimited.profileIds, ['profile-1', 'profile-2']);
  });

  it('sanitizes exported configs by stripping Discord webhook URLs', () => {
    const base = createDefaultConfig();
    const exported = sanitizeConfigForExport({
      ...base,
      hunteraAlerts: {
        enabled: true,
        staminaThresholdMin: 45,
        preyThresholdMin: 10,
        imbuementThresholdMin: 15,
        lowSupplyThreshold: 20,
        rareLootMinValue: 25000,
        notifyLevelUp: true,
        discordWebhookEnabled: true,
        discordWebhookUrl:
          'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-',
        discordDigestIntervalMin: 60,
        universalCrashDiscord: true,
        universalNotificationsDiscord: false,
      },
    });
    assert.equal(exported.hunteraAlerts?.discordWebhookUrl, '');
    assert.equal(exported.hunteraAlerts?.discordWebhookEnabled, false);
    assert.equal(exported.hunteraAlerts?.staminaThresholdMin, 45);
  });

  it('keeps the account limit of a catalog game when profiles change later', () => {
    const byId = new Map(GAME_CATALOG.map((g) => [g.id, g.accounts.limit]));
    assert.equal(byId.get('idlemmo'), 1);
    assert.equal(byId.get('farmricochet'), 1);
    assert.equal(byId.get('uoidle'), 3);
    assert.equal(byId.get('pokeidle'), 4);
    assert.equal(byId.get('huntera'), 4);
    assert.equal(byId.get('pokeaway'), 4);
    assert.equal(byId.get('melvoridle'), null);

    const base = createDefaultConfig();
    const saved = validateAndNormalizeConfig({
      ...base,
      games: [
        {
          id: 'idlemmo',
          name: 'IdleMMO',
          url: 'https://web.idle-mmo.com/',
          profileIds: ['profile-1', 'profile-2'],
          layoutMode: 'single-full',
          maxProfiles: 1,
        },
      ],
      activeGameId: 'idlemmo',
    });
    assert.equal(saved.games[0].maxProfiles, 1);
    assert.deepEqual(saved.games[0].profileIds, ['profile-1', 'profile-2']);
  });

  it('applies the account limit to every preconfigured tab and to saved installs', () => {
    const normalized = validateAndNormalizeConfig(createDefaultConfig());
    const limits = new Map(normalized.games.map((g) => [g.id, g.maxProfiles]));
    assert.equal(limits.get('misterfc'), 1);
    assert.equal(limits.get('valoridle'), 4);
    assert.equal(limits.get('farmricochet'), 1);
    assert.equal(limits.get('uoidle'), 3);
    assert.equal(limits.get('huntera'), 4);
    for (const game of normalized.games) {
      assert.ok(game.profileIds.length <= (game.maxProfiles ?? 8), game.id);
    }
  });

  it('keeps only known tabs in the hidden list and shows every tab by default', () => {
    assert.equal(validateAndNormalizeConfig(createDefaultConfig()).hiddenTabs, undefined);
    const config = validateAndNormalizeConfig({
      ...createDefaultConfig(),
      hiddenTabs: ['lives', 'games', 'lives', 7, 'catalog'],
    });
    assert.deepEqual(config.hiddenTabs, ['catalog', 'lives']);
  });

  it('lists every idle game under Idle, even when it is in other lists too', () => {
    const idle = GAME_CATALOG.filter((g) => g.categories.includes('idle')).map((g) => g.id);
    assert.equal(idle.length, 18);
    for (const id of ['farmricochet', 'idlemmo', 'milkywayidle', 'idleon']) assert.ok(idle.includes(id), id);
    assert.ok(GAME_CATALOG.find((g) => g.id === 'farmricochet')?.categories.includes('web3'));
    for (const game of GAME_CATALOG) assert.ok(game.categories.length > 0, game.id);
  });

  it('ships a cover for every catalog game that has official artwork', () => {
    const covers = path.join(__dirname, '..', 'renderer', 'covers');
    const missing = GAME_CATALOG.map((g) => g.id).filter(
      (id) => !fs.existsSync(path.join(covers, `${id}.webp`)),
    );
    assert.deepEqual(missing, ['torncity']);
  });

  it('uses the same link in the catalog as in the preconfigured tabs', () => {
    for (const game of createDefaultConfig().games) {
      const entry = GAME_CATALOG.find((g) => g.id === game.id);
      assert.equal(entry?.url, game.url, game.id);
    }
  });

  it('includes Poke Away, MisterFC, MineIdle, ValorIdle and Huntera natively in default games', () => {
    const base = createDefaultConfig();
    const pokeaway = base.games.find((g) => g.id === 'pokeaway');
    assert.ok(pokeaway, 'pokeaway should be present in default games');
    assert.equal(pokeaway.name, 'Poke Away');
    assert.equal(pokeaway.url, 'https://pokeaway.online/game');
    assert.equal(pokeaway.layoutMode, 'single-full');
    assert.deepEqual(pokeaway.profileIds, ['profile-1']);

    const misterfc = base.games.find((g) => g.id === 'misterfc');
    assert.ok(misterfc, 'misterfc should be present in default games');
    assert.equal(misterfc.name, 'MisterFC');
    assert.equal(misterfc.url, 'https://misterfc.io/');
    assert.equal(misterfc.layoutMode, 'single-full');
    assert.deepEqual(misterfc.profileIds, ['profile-1']);

    const mineidle = base.games.find((g) => g.id === 'mineidle');
    assert.ok(mineidle, 'mineidle should be present in default games');
    assert.equal(mineidle.name, 'MineIdle');
    assert.equal(mineidle.url, 'https://mineidle.com.br/');
    assert.equal(mineidle.layoutMode, 'single-full');
    assert.deepEqual(mineidle.profileIds, ['profile-1']);

    const valoridle = base.games.find((g) => g.id === 'valoridle');
    assert.ok(valoridle, 'valoridle should be present in default games');
    assert.equal(valoridle.name, 'ValorIdle');
    assert.equal(valoridle.url, 'https://valoridle.com.br/');
    assert.equal(valoridle.layoutMode, 'single-full');
    assert.deepEqual(valoridle.profileIds, ['profile-1']);

    const huntera = base.games.find((g) => g.id === 'huntera');
    assert.ok(huntera, 'huntera should be present in default games');
    assert.equal(huntera.name, 'Huntera');
    assert.equal(huntera.url, 'https://huntera.com.br/');
    assert.equal(huntera.layoutMode, 'single-full');
    assert.deepEqual(huntera.profileIds, ['profile-1']);
  });

  it('defaults theme to dark, preserves light, and handles legacy configs without theme', () => {
    const base = createDefaultConfig();
    assert.equal(base.theme, 'dark');

    const legacy = validateAndNormalizeConfig({ ...base, theme: undefined });
    assert.equal(legacy.theme, 'dark');

    const light = validateAndNormalizeConfig({ ...base, theme: 'light' });
    assert.equal(light.theme, 'light');

    const invalid = validateAndNormalizeConfig({ ...base, theme: 'neon' });
    assert.equal(invalid.theme, 'dark');
  });
});
