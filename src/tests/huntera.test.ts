import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as zlib from 'node:zlib';
import {
  applyHunteraServerMessage,
  buildHunteraDigestEmbed,
  computeTimeToLevelMs,
  createDefaultHunteraAlertsConfig,
  createEmptyHunteraProfileSnapshot,
  createHunteraReducerContext,
  decodeHunteraServerFrames,
  encodeHunteraClientFrame,
  formatHunteraCompactNumber,
  formatHunteraDurationMs,
  HUNTERA_CLIENT_OPCODES,
  hunteraXorMask,
  isHunteraGame,
  isHunteraUrl,
  isValidDiscordWebhookUrl,
  normalizeHunteraAlertsConfig,
} from '../shared/huntera';

function encodeServerFrame(payload: Uint8Array, flags: number, key = 0x12345678): Uint8Array {
  const out = new Uint8Array(5 + payload.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, key, true);
  out[4] = flags;
  out.set(payload, 5);
  hunteraXorMask(out.subarray(4), key);
  return out;
}

function makeBatchedServerFrame(subframes: Uint8Array[], batchKey = 0x0badc0de): Uint8Array {
  const totalLen = subframes.reduce((sum, b) => sum + 4 + b.length, 0);
  const body = new Uint8Array(totalLen);
  const view = new DataView(body.buffer);
  let offset = 0;
  for (const sub of subframes) {
    view.setUint32(offset, sub.length, true);
    offset += 4;
    body.set(sub, offset);
    offset += sub.length;
  }
  return encodeServerFrame(body, 0x02, batchKey);
}

describe('huntera wire protocol codec', () => {
  it('applies symmetric xorshift32 mask across aligned and unaligned lengths', () => {
    for (const length of [1, 2, 3, 4, 5, 13, 64, 131]) {
      const original = Uint8Array.from({ length }, (_, idx) => (idx * 37 + 11) & 0xff);
      const copy = original.slice();
      const key = 0x9e3779b9;
      hunteraXorMask(copy, key);
      assert.notDeepEqual(copy, original);
      hunteraXorMask(copy, key);
      assert.deepEqual(copy, original);
    }
  });

  it('encodes client frames and decodes plain, compressed, and batched server frames', () => {
    // Client frame round-trip (authenticate = opcode 2)
    const clientFrame = encodeHunteraClientFrame(
      'authenticate',
      { clientVersion: '0.3.0+e0', ticket: 'abc-123' },
      0x13579bdf,
    );
    const view = new DataView(clientFrame.buffer, clientFrame.byteOffset, clientFrame.byteLength);
    const key = view.getUint32(0, true);
    assert.equal(key, 0x13579bdf);
    const unmasked = clientFrame.subarray(4).slice();
    hunteraXorMask(unmasked, key);
    assert.equal(unmasked[0], 0);
    const decodedClient = JSON.parse(new TextDecoder().decode(unmasked.subarray(1)));
    assert.deepEqual(decodedClient, [
      HUNTERA_CLIENT_OPCODES.authenticate,
      { clientVersion: '0.3.0+e0', ticket: 'abc-123' },
    ]);

    // Plain server frame (opcode 103 = welcome)
    const plainJson = JSON.stringify([103, { playerId: 777 }]);
    const plainFrame = encodeServerFrame(new TextEncoder().encode(plainJson), 0);
    const plainMessages = decodeHunteraServerFrames(plainFrame, (d) => zlib.inflateRawSync(d));
    assert.equal(plainMessages.length, 1);
    assert.equal(plainMessages[0]?.type, 'welcome');
    assert.equal(plainMessages[0]?.playerId, 777);

    // Compressed raw-deflate server frame (flags = 0x01, opcode 184 = player-vitals)
    const vitalsJson = JSON.stringify([184, { health: 3100, maxHealth: 3500, mana: 800, maxMana: 1200 }]);
    const compressedPayload = zlib.deflateRawSync(Buffer.from(vitalsJson, 'utf8'));
    const compressedFrame = encodeServerFrame(new Uint8Array(compressedPayload), 0x01, 0xabcdef01);
    const compressedMessages = decodeHunteraServerFrames(compressedFrame, (d) =>
      zlib.inflateRawSync(d),
    );
    assert.equal(compressedMessages.length, 1);
    assert.equal(compressedMessages[0]?.type, 'player-vitals');
    assert.equal(compressedMessages[0]?.health, 3100);

    // Batched server frame (flags = 0x02 containing plain + compressed subframes)
    const sub1 = encodeServerFrame(
      new TextEncoder().encode(JSON.stringify([77, { level: 216, experience: 50000, experienceNeeded: 100000 }])),
      0,
      0x11111111,
    );
    const sub2 = encodeServerFrame(
      new Uint8Array(
        zlib.deflateRawSync(
          Buffer.from(JSON.stringify([208, { available: true, linked: true, login: 'muinos', channel: 'hunteratv' }])),
        ),
      ),
      0x01,
      0x22222222,
    );
    const sub3 = encodeServerFrame(
      new TextEncoder().encode(JSON.stringify([80, { t: 1700000000000 }])),
      0,
      0x33333333,
    );
    const batchFrame = makeBatchedServerFrame([sub1, sub2, sub3]);
    const batchMessages = decodeHunteraServerFrames(batchFrame, (d) => zlib.inflateRawSync(d));
    assert.equal(batchMessages.length, 3);
    assert.equal(batchMessages[0]?.type, 'player-stats');
    assert.equal(batchMessages[1]?.type, 'twitch-state');
    assert.equal(batchMessages[2]?.type, 'pong');

    // Truncated / malformed input never throws
    assert.deepEqual(decodeHunteraServerFrames(new Uint8Array([1, 2, 3])), []);
    assert.deepEqual(
      decodeHunteraServerFrames(new Uint8Array(12), (d) => zlib.inflateRawSync(d)),
      [],
    );
  });
});

describe('huntera state reducer and alert deduplication', () => {
  it('reduces telemetry packets cleanly and fires deduplicated alerts', () => {
    const state = createEmptyHunteraProfileSnapshot('profile-1', true);
    state.characterName = 'Muinos';
    const ctx = createHunteraReducerContext();
    const alertsCfg = createDefaultHunteraAlertsConfig();
    const now = 1_750_000_000_000;

    // 1. welcome + hunt-catalog + instance-enter (start hunting)
    applyHunteraServerMessage(state, { type: 'welcome', playerId: 42 }, ctx, alertsCfg, now);
    assert.equal(state.playerId, 42);

    applyHunteraServerMessage(
      state,
      {
        type: 'hunt-catalog',
        hunts: [
          {
            id: 'asura-palace',
            name: 'Asura Palace',
            monsters: [
              { name: 'Dawnfire Asura', bestiaryId: 'dawnfire-asura' },
              { name: 'Midnight Asura', bestiaryId: 'midnight-asura' },
            ],
          },
        ],
      },
      ctx,
      alertsCfg,
      now + 1000,
    );

    applyHunteraServerMessage(
      state,
      { type: 'instance-enter', scenarioId: 'asura-palace', ambience: 'dungeon' },
      ctx,
      alertsCfg,
      now + 2000,
    );
    assert.equal(state.isHunting, true);
    assert.equal(state.huntName, 'Asura Palace');

    // 2. player-stats with low stamina (<= 60 min while hunting) -> alert once, then dedup
    const lowStam1 = applyHunteraServerMessage(
      state,
      {
        type: 'player-stats',
        level: 241,
        vocation: 'Elite Knight',
        health: 3800,
        maxHealth: 4000,
        mana: 950,
        maxMana: 1200,
        experience: 450_000,
        experienceNeeded: 1_000_000,
        staminaMs: 45 * 60_000,
        staminaDraining: true,
        levelBonusPercent: 50,
        premiumBonusPercent: 20,
      },
      ctx,
      alertsCfg,
      now + 3000,
    );
    assert.equal(state.level, 241);
    assert.equal(state.vocation, 'Elite Knight');
    assert.equal(state.health, 3800);
    assert.equal(state.xpBonusPercent, 70);
    assert.equal(lowStam1.length, 1);
    assert.equal(lowStam1[0]?.kind, 'low-stamina');

    const lowStam2 = applyHunteraServerMessage(
      state,
      { type: 'player-stats', staminaMs: 44 * 60_000 },
      ctx,
      alertsCfg,
      now + 4000,
    );
    assert.equal(lowStam2.length, 0);

    // player-vitals updates HP/MP
    applyHunteraServerMessage(
      state,
      { type: 'player-vitals', health: 3200, maxHealth: 4000, mana: 600, maxMana: 1200 },
      ctx,
      alertsCfg,
      now + 4500,
    );
    assert.equal(state.health, 3200);
    assert.equal(state.mana, 600);

    // 3. hunt-analyzer-update calculates XP/h, Raw XP/h, Profit/h and sorts topLoot
    applyHunteraServerMessage(
      state,
      {
        type: 'hunt-analyzer-update',
        startedAt: now,
        durationMs: 3_600_000,
        kills: 640,
        experience: 4_500_000,
        rawExperience: 3_000_000,
        lootValue: 850_000,
        waste: 250_000,
        loot: [
          { itemId: 1, name: 'Golden Mug', count: 5, value: 12_500 },
          { itemId: 2, name: 'Platinum Coin', count: 5000, value: 500_000 },
          { itemId: 3, name: 'Small Diamond', count: 200, value: 60_000 },
        ],
        supplies: [{ itemId: 10, name: 'Great Mana Potion', count: 400, value: 57_600 }],
      },
      ctx,
      alertsCfg,
      now + 5000,
    );
    assert.equal(state.analyzer.xpPerHour, 4_500_000);
    assert.equal(state.analyzer.rawXpPerHour, 3_000_000);
    assert.equal(state.analyzer.balance, 600_000);
    assert.equal(state.analyzer.profitPerHour, 600_000);
    assert.equal(state.analyzer.topLoot[0]?.name, 'Platinum Coin');

    // 4. bestiary-progress maps current hunt monsters
    applyHunteraServerMessage(
      state,
      {
        type: 'bestiary-progress',
        completed: 12,
        total: 80,
        bonusPercent: 18,
        damagePercent: 12,
        killsRequired: 2500,
        kills: { 'dawnfire-asura': 950, 'midnight-asura': 1200, rat: 50 },
        stages: { 'dawnfire-asura': 2, 'midnight-asura': 2 },
      },
      ctx,
      alertsCfg,
      now + 6000,
    );
    assert.equal(state.bestiary.completed, 12);
    assert.equal(state.bestiary.currentHuntMonsters.length, 2);
    assert.equal(state.bestiary.currentHuntMonsters[0]?.name, 'Dawnfire Asura');
    assert.equal(state.bestiary.currentHuntMonsters[0]?.kills, 950);

    // 5. prey-state + prey-ending alert + dedup
    const preyAlerts1 = applyHunteraServerMessage(
      state,
      {
        type: 'prey-state',
        slots: [
          {
            state: 'active',
            monster: { name: 'Dawnfire Asura' },
            bonus: { type: 'xp', stars: 10, percent: 40 },
            remainingMs: 7 * 60_000,
            totalMs: 120 * 60_000,
          },
        ],
      },
      ctx,
      alertsCfg,
      now + 7000,
    );
    assert.equal(state.preys.length, 1);
    assert.equal(preyAlerts1.length, 1);
    assert.equal(preyAlerts1[0]?.kind, 'prey-ending');

    const preyAlerts2 = applyHunteraServerMessage(
      state,
      {
        type: 'prey-state',
        slots: [
          {
            state: 'active',
            monster: { name: 'Dawnfire Asura' },
            bonus: { type: 'xp', stars: 10, percent: 40 },
            remainingMs: 6 * 60_000,
            totalMs: 120 * 60_000,
          },
        ],
      },
      ctx,
      alertsCfg,
      now + 8000,
    );
    assert.equal(preyAlerts2.length, 0);

    // 6. player-inventory + inventory-delta + imbuement-ending alert
    const imbAlerts = applyHunteraServerMessage(
      state,
      {
        type: 'player-inventory',
        equipment: {
          weapon: {
            name: 'Soulcutter',
            imbuements: [
              {
                name: 'Powerful Strike',
                category: 'critical',
                tier: 3,
                remainingMs: 10 * 60_000,
                totalMs: 20 * 3_600_000,
              },
            ],
          },
        },
      },
      ctx,
      alertsCfg,
      now + 9000,
    );
    assert.equal(state.imbuements.length, 1);
    assert.equal(imbAlerts.length, 1);
    assert.equal(imbAlerts[0]?.kind, 'imbuement-ending');

    applyHunteraServerMessage(
      state,
      {
        type: 'inventory-delta',
        changes: [
          {
            container: 'equipment',
            slot: 'helmet',
            item: {
              name: 'Cobra Hood',
              imbuements: [
                {
                  name: 'Powerful Void',
                  category: 'mana-leech',
                  tier: 3,
                  remainingMs: 15 * 3_600_000,
                  totalMs: 20 * 3_600_000,
                },
              ],
            },
          },
        ],
      },
      ctx,
      alertsCfg,
      now + 9500,
    );
    assert.equal(state.imbuements.length, 2);
    assert.equal(state.imbuements[0]?.name, 'Powerful Strike');

    // 7. party-update sorted by DPS descending
    applyHunteraServerMessage(
      state,
      {
        type: 'party-update',
        leaderId: 42,
        members: [
          { id: 10, name: 'DruidHeal', vocation: 'Elder Druid', level: 230, dps: 1200, hps: 3100 },
          { id: 42, name: 'Muinos', vocation: 'Elite Knight', level: 241, dps: 2800, hps: 400 },
        ],
      },
      ctx,
      alertsCfg,
      now + 10_000,
    );
    assert.equal(state.party.leaderId, 42);
    assert.equal(state.party.members.length, 2);
    assert.equal(state.party.members[0]?.name, 'Muinos');
    assert.equal(state.party.members[0]?.dps, 2800);

    // 8. returning to main-city fires hunt-stopped alert
    const cityAlerts = applyHunteraServerMessage(
      state,
      { type: 'instance-enter', scenarioId: 'main-city', ambience: 'city' },
      ctx,
      alertsCfg,
      now + 11_000,
    );
    assert.equal(state.isHunting, false);
    assert.equal(cityAlerts.length, 1);
    assert.equal(cityAlerts[0]?.kind, 'hunt-stopped');

    // 9. player-died fires death alert
    const deathAlerts = applyHunteraServerMessage(
      state,
      { type: 'player-died', killer: 'Dawnfire Asura' },
      ctx,
      alertsCfg,
      now + 12_000,
    );
    assert.equal(deathAlerts.length, 1);
    assert.equal(deathAlerts[0]?.kind, 'death');
    assert.equal(state.health, 0);

    // 10. twitch-state + statuses
    applyHunteraServerMessage(
      state,
      {
        type: 'player-stats',
        statuses: [{ id: 'twitch-loot' }, { id: 'twitch-follow' }, { id: 'twitch-stamina' }],
      },
      ctx,
      alertsCfg,
      now + 12_500,
    );
    assert.deepEqual(state.twitchBonuses, { loot: true, follow: true, stamina: true });

    applyHunteraServerMessage(
      state,
      {
        type: 'twitch-state',
        available: true,
        linked: true,
        broadcast: true,
        following: true,
        login: 'muinos',
        channel: 'hunteratv',
      },
      ctx,
      alertsCfg,
      now + 13_000,
    );
    assert.equal(state.twitch?.available, true);
    assert.equal(state.twitch?.linked, true);
    assert.equal(state.twitch?.broadcast, true);
    assert.equal(state.twitch?.following, true);
    assert.equal(state.twitch?.channel, 'hunteratv');
  });
});

describe('huntera helpers and formatters', () => {
  it('identifies Huntera URLs and games accurately', () => {
    assert.equal(isHunteraUrl('https://huntera.com.br/?r=Muinos'), true);
    assert.equal(isHunteraUrl('https://www.huntera.com.br/game'), true);
    assert.equal(isHunteraUrl('https://evil-huntera.com.br/'), false);
    assert.equal(isHunteraUrl('not a url'), false);
    assert.equal(isHunteraGame({ id: 'huntera', url: 'https://example.com' }), true);
    assert.equal(isHunteraGame({ id: 'custom-1', url: 'https://huntera.com.br/' }), true);
    assert.equal(isHunteraGame({ id: 'pokeidle', url: 'https://pokeidle.com/' }), false);
  });

  it('formats compact numbers and durations cleanly', () => {
    assert.equal(formatHunteraCompactNumber(950), '950');
    assert.equal(formatHunteraCompactNumber(42_500), '42.5k');
    assert.equal(formatHunteraCompactNumber(4_500_000), '4.50M');
    assert.equal(formatHunteraCompactNumber(-125_000), '-125.0k');
    assert.equal(formatHunteraDurationMs(45_000), '0m 45s');
    assert.equal(formatHunteraDurationMs(15 * 60_000 + 30_000), '15m 30s');
    assert.equal(formatHunteraDurationMs(2 * 3_600_000 + 5 * 60_000), '2h 05m');
    assert.equal(computeTimeToLevelMs(500_000, 1_000_000, 1_000_000), 1_800_000);
    assert.equal(computeTimeToLevelMs(500_000, 1_000_000, 0), null);
  });

  it('validates Discord webhook URLs strictly and normalizes alert thresholds safely', () => {
    const valid =
      'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-';
    assert.equal(isValidDiscordWebhookUrl(valid), true);
    assert.equal(
      isValidDiscordWebhookUrl(
        'https://canary.discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-',
      ),
      true,
    );
    assert.equal(isValidDiscordWebhookUrl('http://discord.com/api/webhooks/123456789012345678/abcdef'), false);
    assert.equal(isValidDiscordWebhookUrl('https://evil.example/api/webhooks/123456789012345678/abcdef'), false);
    assert.equal(isValidDiscordWebhookUrl('http://127.0.0.1:8080/api/webhooks/1/a'), false);
    assert.equal(isValidDiscordWebhookUrl(''), false);

    const normalizedBad = normalizeHunteraAlertsConfig({
      enabled: true,
      staminaThresholdMin: 9999,
      lowSupplyThreshold: -5,
      discordWebhookEnabled: true,
      discordWebhookUrl: 'https://evil.example/hook',
    });
    assert.equal(normalizedBad.staminaThresholdMin, 600);
    assert.equal(normalizedBad.lowSupplyThreshold, 0);
    assert.equal(normalizedBad.discordWebhookUrl, '');
    assert.equal(normalizedBad.discordWebhookEnabled, false);

    const normalizedGood = normalizeHunteraAlertsConfig({
      discordWebhookEnabled: true,
      discordWebhookUrl: valid,
      discordDigestIntervalMin: 60,
    });
    assert.equal(normalizedGood.discordWebhookEnabled, true);
    assert.equal(normalizedGood.discordWebhookUrl, valid);
    assert.equal(normalizedGood.discordDigestIntervalMin, 60);

    // Periodic digest embed combines connected profiles cleanly
    const p1 = createEmptyHunteraProfileSnapshot('profile-1', true);
    p1.status = 'connected';
    p1.characterName = 'Muinos';
    p1.level = 120;
    p1.isHunting = true;
    p1.huntName = 'Asura Palace';
    p1.analyzer.xpPerHour = 3_500_000;
    p1.analyzer.profitPerHour = 420_000;
    p1.staminaMs = 10 * 3_600_000;
    const p2 = createEmptyHunteraProfileSnapshot('profile-2', true);
    p2.status = 'connected';
    p2.characterName = 'MuinosED';
    p2.level = 95;
    p2.analyzer.xpPerHour = 2_000_000;
    p2.analyzer.profitPerHour = 180_000;
    const digest = buildHunteraDigestEmbed([p1, p2], 1_760_000_000_000);
    assert.ok(digest);
    assert.equal(digest.fields.length, 2);
    assert.ok(digest.description.includes('5.50M XP/h'));
    assert.ok(digest.description.includes('+600.0k gp/h'));
  });

  it('tracks coins, skills, backpack/satchel supplies, hunt routes, level-up and rare-loot alerts', () => {
    const state = createEmptyHunteraProfileSnapshot('profile-1', true);
    state.characterName = 'Muinos';
    const ctx = createHunteraReducerContext();
    const cfg = createDefaultHunteraAlertsConfig();
    const now = 1_760_000_000_000;

    applyHunteraServerMessage(state, { type: 'coins', balance: 350 }, ctx, cfg, now);
    assert.equal(state.coins, 350);

    applyHunteraServerMessage(
      state,
      {
        type: 'hunt-catalog',
        hunts: [{ id: 'asura-palace', name: 'Asura Palace', monsters: [] }],
      },
      ctx,
      cfg,
      now + 100,
    );
    applyHunteraServerMessage(
      state,
      { type: 'instance-enter', scenarioId: 'asura-palace', ambience: 'dungeon' },
      ctx,
      cfg,
      now + 200,
    );
    applyHunteraServerMessage(
      state,
      {
        type: 'hunt-route-run',
        run: {
          stops: [{ huntId: 'asura-palace', tier: 2 }],
          current: 0,
          changing: false,
          lapAt: 1,
          lapTotal: 3,
          leader: 'Muinos',
        },
      },
      ctx,
      cfg,
      now + 300,
    );
    assert.equal(state.huntRoute?.stops[0]?.name, 'Asura Palace');
    assert.equal(state.huntRoute?.lapTotal, 3);

    // First player-stats sets baseline level + skills without firing level-up
    const initialStatsAlerts = applyHunteraServerMessage(
      state,
      {
        type: 'player-stats',
        level: 100,
        capacity: 1450,
        experience: 500_000,
        experienceNeeded: 1_000_000,
        magicLevel: 65,
        magicLevelBonus: 4,
        magicProgress: 30,
        magicProgressNeeded: 100,
        skills: { sword: 95, shielding: 88 },
        skillBonuses: { sword: 2 },
        skillProgress: { sword: 40, shielding: 10 },
        skillProgressNeeded: { sword: 100, shielding: 100 },
      },
      ctx,
      cfg,
      now + 400,
    );
    assert.equal(initialStatsAlerts.some((a) => a.kind === 'level-up'), false);
    assert.equal(state.capacity, 1450);
    assert.equal(state.skills[0]?.id, 'magic');
    assert.equal(state.skills[0]?.level, 65);
    assert.equal(state.skills[0]?.bonus, 4);

    // Subsequent level gain fires level-up alert
    const lvlUpAlerts = applyHunteraServerMessage(
      state,
      { type: 'player-stats', level: 101 },
      ctx,
      cfg,
      now + 500,
    );
    assert.equal(lvlUpAlerts.some((a) => a.kind === 'level-up'), true);

    // Inventory with 10 slots (9 used -> backpack-full!) and low potion in satchel (15 <= 20 -> low-supplies!)
    const invAlerts = applyHunteraServerMessage(
      state,
      {
        type: 'player-inventory',
        gold: 125_000,
        equipment: {},
        slots: Array.from({ length: 10 }, (_, idx) =>
          idx < 9 ? { itemId: 100 + idx, name: `Loot ${idx}`, count: 1, weight: 10 } : null,
        ),
        satchel: [{ itemId: 500, name: 'Great Mana Potion', count: 15, weight: 2 }],
      },
      ctx,
      cfg,
      now + 600,
    );
    assert.equal(state.gold, 125_000);
    assert.equal(state.backpack.usedSlots, 9);
    assert.equal(state.backpack.totalSlots, 10);
    assert.equal(state.satchelSupplies[0]?.count, 15);
    assert.equal(invAlerts.some((a) => a.kind === 'backpack-full'), true);
    assert.equal(invAlerts.some((a) => a.kind === 'low-supplies'), true);

    // First analyzer establishes baseline loot without firing rare-loot
    const anAlerts1 = applyHunteraServerMessage(
      state,
      {
        type: 'hunt-analyzer-update',
        startedAt: now,
        durationMs: 3_600_000,
        kills: 100,
        experience: 1_000_000,
        rawExperience: 800_000,
        lootValue: 50_000,
        waste: 10_000,
        loot: [{ itemId: 901, name: 'Old Rare', count: 1, value: 40_000 }],
        supplies: [{ itemId: 500, name: 'Great Mana Potion', count: 50, value: 10_000 }],
      },
      ctx,
      cfg,
      now + 700,
    );
    assert.equal(anAlerts1.length, 0);
    assert.equal(state.timeToLevelMs, 1_800_000);

    // Second analyzer drops a brand-new rare item (>= 25k gp) -> fires rare-loot
    const anAlerts2 = applyHunteraServerMessage(
      state,
      {
        type: 'hunt-analyzer-update',
        startedAt: now,
        durationMs: 3_600_000,
        kills: 105,
        experience: 1_000_000,
        rawExperience: 800_000,
        lootValue: 130_000,
        waste: 10_000,
        loot: [
          { itemId: 901, name: 'Old Rare', count: 1, value: 40_000 },
          { itemId: 902, name: 'Boots of Haste', count: 1, value: 80_000 },
        ],
        supplies: [{ itemId: 500, name: 'Great Mana Potion', count: 50, value: 10_000 }],
      },
      ctx,
      cfg,
      now + 800,
    );
    assert.equal(anAlerts2.some((a) => a.kind === 'rare-loot'), true);
  });
});

describe('huntera idle detection and local analyzer', () => {
  const t0 = 1_750_000_000_000;
  const setup = () => {
    const state = createEmptyHunteraProfileSnapshot('profile-1', true);
    state.characterName = 'Muinos';
    const ctx = createHunteraReducerContext();
    const cfg = createDefaultHunteraAlertsConfig();
    const send = (msg: Record<string, unknown>, at = 0) =>
      applyHunteraServerMessage(state, msg, ctx, cfg, t0 + at);
    send({ type: 'welcome', playerId: 42 });
    return { state, send };
  };
  const hunt = { type: 'instance-enter', instanceId: 'mummy-hunt-1', scenarioId: 'mummy-hunt' };
  const city = { type: 'instance-enter', instanceId: 'main-city-1', scenarioId: 'main-city' };

  it('warns once when Eco connects to a character already in the city', () => {
    const { state, send } = setup();
    assert.equal(send(city).length, 1);
    assert.equal(state.idle?.place, 'city');
    assert.equal(send(city, 1000).length, 0);
  });

  it('alerts on every return to the city, with the likely reason', () => {
    const { state, send } = setup();
    send(hunt);
    send({ type: 'player-stats', level: 30, staminaMs: 0 });
    const [first] = send(city, 5000);
    assert.equal(first?.kind, 'hunt-stopped');
    assert.match(first?.message ?? '', /provável: stamina acabou/);
    assert.deepEqual(state.idle, {
      place: 'city',
      since: t0 + 5000,
      huntName: 'Mummy Hunt',
      reason: 'stamina',
      reasonConfirmed: false,
    });
    send({ ...hunt, instanceId: 'mummy-hunt-2' }, 6000);
    assert.equal(state.idle, null);
    assert.equal(send(city, 7000).length, 1);
  });

  it('computes free capacity like the game and blames it for the return', () => {
    const { state, send } = setup();
    send({ type: 'hunt-exit-rules', rules: { outOfCapacity: true } });
    send(hunt);
    send({ type: 'player-stats', level: 36, capacity: 196_000 });
    const gear = (weight: number): Record<string, unknown> => ({ itemId: 1, name: 'armor', count: 1, weight });
    const alerts = send({
      type: 'player-inventory',
      equipment: { armor: gear(20_000) },
      slots: [gear(150_000), null, null],
      satchel: [gear(25_523)],
    });
    assert.equal(state.freeCapacity, 477);
    assert.match(alerts.find((a) => a.kind === 'backpack-full')?.message ?? '', /4\.8 oz/);
    send(city, 5000);
    assert.equal(state.idle?.reason, 'capacity');
  });

  it('warns about the weight when a hunt starts with a bag filled in the city', () => {
    const { send } = setup();
    send(city);
    send({ type: 'player-stats', level: 36, capacity: 196_000 });
    const bag = { itemId: 1, name: 'armor', count: 1, weight: 195_900 };
    assert.equal(send({ type: 'player-inventory', equipment: {}, slots: [bag, null, null], satchel: [] }).length, 0);
    const warned = (alerts: { message: string }[]): number =>
      alerts.filter((a) => /1\.0 oz/.test(a.message)).length;
    assert.equal(warned(send(hunt, 1000)), 1);
    assert.equal(warned(send({ ...hunt, instanceId: 'mummy-hunt-2' }, 2000)), 0);
    send(city, 3000);
    assert.equal(warned(send(hunt, 4000)), 1);
  });

  it('keeps the local tally when the server moves the character within the same hunt', () => {
    const { state, send } = setup();
    send(hunt);
    send({ type: 'experience-gain', playerId: 42, value: 35 }, 30_000);
    const before = state.analyzer.experience;
    send({ ...hunt, instanceId: 'mummy-hunt-2' }, 40_000);
    // Free accounts get the session clock too; it must not replace the tally's own clock.
    send({ type: 'hunt-analyzer-session', startedAt: t0 + 39_000, durationMs: 1_000 }, 40_500);
    send({ type: 'experience-gain', playerId: 42, value: 35 }, 120_000);
    assert.ok(before > 0);
    assert.equal(state.analyzer.experience, before * 2);
    assert.equal(state.analyzer.durationMs, 120_000);

    send({ ...hunt, scenarioId: 'other-hunt' }, 130_000);
    assert.equal(state.analyzer.experience, 0, 'another hunt starts a new tally');
  });

  it('uses the official hunt report in either order and tolerates a locked one', () => {
    const report = { type: 'hunt-report', atExit: true, locked: false, report: { reason: 'session' } };
    for (const order of [[report, city], [city, report]]) {
      const { state, send } = setup();
      send(hunt);
      for (const msg of order) send(msg, 1000);
      assert.equal(state.idle?.reason, 'session');
      assert.equal(state.idle?.reasonConfirmed, true);
    }
    const { state, send } = setup();
    send(hunt);
    send({ type: 'hunt-report', atExit: true, locked: true, report: null });
    assert.equal(state.isHunting, true);
  });

  it('stops showing the hunt after a death, without a second alert on revive', () => {
    const { state, send } = setup();
    send(hunt);
    assert.equal(send({ type: 'player-died', killer: 'Mummy', reviveDelayMs: 0 }, 1000).length, 1);
    assert.equal(state.isHunting, false);
    assert.equal(state.idle?.place, 'dead');
    assert.equal(send({ type: 'player-died', reviveDelayMs: 0 }, 60_000).length, 0);
    assert.equal(send(city, 61_000).length, 0);
    assert.equal(state.idle?.place, 'city');
    assert.equal(state.idle?.reason, 'died');
  });

  it('tallies kills, XP and loot locally until the server analyzer shows up', () => {
    const { state, send } = setup();
    send({ type: 'item-values', npc: [[3429, 800]] });
    send({ type: 'bestiary-progress', kills: { mummy: 263, rat: 10 }, total: 270, killsRequired: 2500 });
    send(hunt);
    send({ type: 'experience-gain', playerId: 42, value: 392 }, 30_000);
    send({ type: 'experience-gain', playerId: 7, value: 9999 }, 30_000);
    send({ type: 'loot-drop', item: { itemId: 3031, name: 'gold coin', count: 80 } }, 30_000);
    send({ type: 'loot-drop', item: { itemId: 3429, name: 'black shield', count: 1 } }, 30_000);
    send({ type: 'bestiary-progress', kills: { mummy: 264 }, total: 270 }, 60_000);
    assert.equal(state.analyzer.source, 'local');
    assert.equal(state.analyzer.kills, 1);
    assert.equal(state.analyzer.experience, 392);
    assert.equal(state.analyzer.xpPerHour, 392 * 60);
    assert.equal(state.analyzer.lootValue, 880);
    assert.equal(state.analyzer.topLoot[0]?.name, 'black shield');

    // Reconnecting into the same instance keeps the tally.
    send({ type: 'welcome', playerId: 42 }, 61_000);
    send(hunt, 61_000);
    send({ type: 'experience-gain', playerId: 42, value: 8 }, 62_000);
    assert.equal(state.analyzer.experience, 400);

    send({ type: 'hunt-analyzer-update', startedAt: t0, durationMs: 3_600_000, kills: 5, experience: 1000 }, 63_000);
    send({ type: 'experience-gain', playerId: 42, value: 392 }, 64_000);
    assert.equal(state.analyzer.source, 'server');
    assert.equal(state.analyzer.experience, 1000);
  });
});
