import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDefaultConfig } from '../config/defaults';
import { validateAndNormalizeConfig } from '../config/store';
import { normalizeHistory, recentDays, recordProgress, type ProgressHistory } from '../shared/history';
import { currentHubAlerts, newHubAlerts } from '../shared/hub-alerts';
import { createPokeIdleTracker, ingestPokeIdleFrame, ingestPokeIdleStorage, summarizePokeIdleTracker } from '../shared/pokeidle';
import { parseValorAnalysis, summarizeValorSave, valorDungeonsToday } from '../shared/valoridle';

const NOON = new Date(2026, 11, 17, 12).getTime();
const DAY = 86_400_000;

function poke(estado: Record<string, unknown>) {
  const tracker = createPokeIdleTracker('profile-1', NOON);
  ingestPokeIdleFrame(
    tracker,
    JSON.stringify({
      t: 'welcome',
      catalogoBolas: [{ id: 1, nome: 'Poke Ball' }, { id: 4, nome: 'Ultra Ball' }],
      itensNossos: [{ id: 900, name: 'Golden Potion', category: 'heal' }, { id: 901, name: 'Pedra', category: 'stone' }],
      hunts: [],
      estado: { cheio: true, nick: 'Ana', huntSlug: 'x', ...estado },
    }),
    NOON,
  );
  return tracker;
}

function save(changes: Record<string, unknown> = {}): string {
  return JSON.stringify({
    savedAt: NOON, invCap: 100, heroCap: 50, gold: 5000, frag: 3, vipEnd: NOON + 10 * DAY,
    prog: { max: 549, cur: 540 }, stats: { xpRate: 50, goldRate: 10 }, chests: { branco: 2, azul: 1 }, party: [1],
    heroes: [{ id: 1, lv: 140, txp: 900 }, { id: 2, lv: 1, txp: 10, nw: true }],
    items: [{ id: 5, nw: true }, { id: 6 }],
    ...changes,
  });
}

describe('pokeidle supplies', () => {
  it('lists what the automation uses and what is in the bag, with the names of the game', () => {
    const tracker = poke({
      balls: { 1: 0, 4: 35746 },
      items: { 203: 10, 900: 7, 901: 99 },
      automation: { ballIds: [4], potionIds: [204, 203], reviveIds: [205] },
    });
    assert.deepEqual(
      summarizePokeIdleTracker(tracker, NOON).supplies.map((s) => [s.name, s.count, s.selected]),
      [
        ['Ultra Ball', 35746, true],
        ['Hyper Potion', 10, true],
        ['Ultimate Potion', 0, true],
        ['Golden Potion', 7, false],
        ['Revive', 0, true],
      ],
    );
  });

  it('knows whether the economy mode of the game is on', () => {
    const tracker = poke({});
    assert.equal(summarizePokeIdleTracker(tracker, NOON).ultra, null);
    ingestPokeIdleStorage(tracker, {}, NOON);
    assert.equal(summarizePokeIdleTracker(tracker, NOON).ultra, false);
    ingestPokeIdleStorage(tracker, { 'cfg-ultra': '1' }, NOON);
    assert.equal(summarizePokeIdleTracker(tracker, NOON).ultra, true);
  });
});

describe('valoridle overview', () => {
  it('reads the counters of a save and refuses anything incomplete', () => {
    const summary = summarizeValorSave(save());
    assert.equal(summary?.frontier, 549);
    assert.equal(summary?.xpPerMinute, 3000);
    assert.equal(summary?.partyLevel, 140);
    assert.equal(summary?.totalXp, 900);
    assert.deepEqual([summary?.items, summary?.newItems, summary?.newHeroes], [2, 1, 1]);
    assert.deepEqual(summary?.chests, { branco: 2, azul: 1, dourado: 0, vermelho: 0 });
    assert.deepEqual([summary?.boosts, summary?.king, summary?.pets, summary?.passXp], [{ xp: null, gold: null }, null, 0, 0]);
    assert.equal(summarizeValorSave('{"heroes":[]}'), null);
    assert.equal(summarizeValorSave('not json'), null);
  });

  it('reads the season extras, and only counts the dungeon runs of the day in Brasília', () => {
    const full = { ...JSON.parse(save()), bst: { xp: NOON }, dung: { day: '2026-12-18', n: 2 }, rei: { g: 'rainha', lv: 12 }, pets: { p1: {}, p2: {} }, bp: { xp: 1500 } };
    const summary = summarizeValorSave(JSON.stringify(full));
    assert.deepEqual([summary?.boosts, summary?.king, summary?.pets, summary?.passXp], [{ xp: NOON, gold: null }, { kind: 'rainha', level: 12 }, 2, 1500]);
    const at = (iso: string): number => valorDungeonsToday(summary!.dungeons, Date.parse(iso));
    assert.equal(at('2026-12-19T02:59:00Z'), 2);
    assert.equal(at('2026-12-19T03:00:00Z'), 0);
    assert.equal(valorDungeonsToday({ day: '2026-12-18', done: 1 }, Date.parse('2026-12-18T15:00:00Z')), 1);
  });

  it('reads the pace, the next chests and what is left of the day', () => {
    const at = NOON;
    const full = {
      ...JSON.parse(save()), savedAt: at, play: 1000, cd: { branco: 1060, azul: 900 }, dchests: [{}, {}], daily: { day: '2026-12-18' }, arena: { left: 4 }, guild: { name: 'G', boss: { left: 2 } },
      ptime: { d: { '2026-12-18': [1350, 0, 394] } }, rend: { 19: { t: 20, x: 300, g: 100, w: 1, l: 0, at: 1 }, 29: { t: 60, x: 800, g: 100, w: 1, l: 1, at: 2 }, 12: { t: 5, x: 9, w: 0, l: 0, at: 3 } },
    };
    const summary = summarizeValorSave(JSON.stringify(full))!;
    assert.deepEqual([summary.chestReadyAt.branco - at, summary.chestReadyAt.azul - at, summary.dungeonChests], [60_000, 0, 2]);
    assert.deepEqual(summary.daily, { day: '2026-12-18', arena: 4, guildBoss: 2 });
    assert.equal(summary.played['2026-12-18'], 1350);
    assert.equal(Math.round(summary.secondsPerStage!), 27);
    assert.deepEqual(summary.stages.map(({ stage, seconds }) => [stage, seconds]), [[19, 20], [29, 30]]);
    assert.equal(summarizeValorSave(save())?.daily.guildBoss, null);
  });

  it('reads the result file of the analysis', () => {
    const score = { farm: 3695, chefe: 0.8, chefe2: 0.3 };
    const file = JSON.stringify({ push: 549, push2: 559, hoje: score, depois: { ...score, chefe: 0.9 }, passos: ['troca', 3], fora: [] });
    const result = parseValorAnalysis(file, NOON, 25);
    assert.equal(result?.after.boss, 0.9);
    assert.deepEqual(result?.steps, ['troca']);
    assert.deepEqual([result?.today, result?.duels], [null, []]);
    const low = { entra: 'Koda', sai: 'Corrupt', nivelEntra: 1, nivelSai: 20, melhor: 0.12, aPartir: 14 };
    const leveled = parseValorAnalysis(JSON.stringify({ ...JSON.parse(file), agora: { hoje: score, depois: score, baixos: ['Koda (nível 1)'] }, duelos: [low, { ...low, aPartir: null }] }), NOON, 25);
    assert.deepEqual(leveled?.today?.behind, ['Koda (nível 1)']);
    assert.deepEqual(leveled?.duels.map(({ better, winsFrom }) => [better, winsFrom]), [[0.12, 14], [0.12, null]]);
    assert.equal(parseValorAnalysis('{}', NOON, 1), null);
    assert.equal(parseValorAnalysis('', NOON, 1), null);
  });
});

describe('account alerts', () => {
  const alertsFor = (text: string, now = NOON): string[] => {
    const summary = summarizeValorSave(text);
    assert.ok(summary);
    return currentHubAlerts({ pokeidle: {}, valoridle: { 'profile-1': summary } }, now).map((a) => a.key.split(':')[2]);
  };

  it('reloads heavy pages unless turned off, and remembers the choice', () => {
    const read = (reloadHeavy?: unknown) => validateAndNormalizeConfig({ ...createDefaultConfig(), reloadHeavy }).reloadHeavy;
    assert.deepEqual([read(), read(true), read(false)], [undefined, undefined, false]);
  });

  it('warns once about a PokeIdle page that grew too much', () => {
    const alerts = currentHubAlerts({ pokeidle: {}, valoridle: {}, heavy: ['a'] }, NOON);
    assert.deepEqual(alerts.map(({ key }) => key), ['pokeidle:a:memory']);
    assert.equal(newHubAlerts(new Set(alerts.map(({ key }) => key)), alerts).length, 0);
  });

  it('warns about a full bag, chests that do not fit and a boss without a chest', () => {
    const base = summarizeValorSave(save())!;
    const kinds = (change: object): string[] => currentHubAlerts({ pokeidle: {}, valoridle: { a: { ...base, itemCap: 100, heroCap: 100, heroes: 1, ...change } } }, NOON).map((a) => a.key.split(':')[2]);
    assert.deepEqual(kinds({ items: 100 }), ['items-full']);
    assert.deepEqual(kinds({ items: 93, chests: { branco: 8, azul: 3, dourado: 0, vermelho: 0 } }), ['chest-room']);
    assert.deepEqual(kinds({ items: 1, advancing: false, stage: 9, power: 9e9 }), ['no-chest']);
    assert.deepEqual(kinds({ items: 1, advancing: true, stage: 9, power: 9e9 }), []);
  });

  it('warns about space, VIP and a game that stopped saving', () => {
    assert.deepEqual(alertsFor(save()), []);
    assert.deepEqual(alertsFor(save({ invCap: 2 })), ['items-full']);
    assert.deepEqual(alertsFor(save({ heroCap: 2 })), ['heroes-full']);
    assert.deepEqual(alertsFor(save({ vipEnd: NOON + 3_600_000 })), ['vip']);
    assert.deepEqual(alertsFor(save({ vipEnd: NOON - 1 })), []);
    assert.deepEqual(alertsFor(save(), NOON + 16 * 60_000), ['stuck']);
  });

  it('warns when the hunt stops or every selected supply of a kind runs out, once per problem', () => {
    const tracker = poke({
      balls: { 1: 0, 4: 0 },
      items: { 203: 5, 204: 0 },
      automation: { ballIds: [1, 4], potionIds: [203, 204], reviveIds: [] },
    });
    const at = (now: number) =>
      currentHubAlerts({ pokeidle: { 'profile-1': summarizePokeIdleTracker(tracker, now) }, valoridle: {} }, now);
    assert.deepEqual(at(NOON).map((a) => a.key), ['pokeidle:profile-1:ball']);
    const later = at(NOON + 120_000);
    assert.deepEqual(later.map((a) => a.key), ['pokeidle:profile-1:stopped', 'pokeidle:profile-1:ball']);
    assert.deepEqual(newHubAlerts(new Set(['pokeidle:profile-1:ball']), later).map((a) => a.key), ['pokeidle:profile-1:stopped']);
  });

  it('warns once when a supply has under 2 hours left, and switches to the empty alert at zero', () => {
    const base = summarizePokeIdleTracker(poke({}), NOON);
    const use = (hoursLeft: number | null) => ({ stock: 10, selected: true, perHour: 5, hoursLeft });
    const keys = (ball: number | null, supplies = base.supplies) =>
      currentHubAlerts(
        { pokeidle: { 'profile-1': { ...base, status: 'hunting', supplies, supplyUse: { ball: use(ball), potion: use(null), revive: use(5) } } }, valoridle: {} },
        NOON,
      ).map((a) => a.key.split(':')[2]);
    assert.deepEqual(keys(1.5), ['low-ball']);
    assert.deepEqual(keys(2.5), []);
    const empty = [{ kind: 'ball' as const, id: 1, name: 'Poké Ball', count: 0, selected: true }];
    assert.deepEqual(keys(0, empty), ['ball']);
  });

  it('warns about leaving the hunt only for an account that hunted since the hub opened', () => {
    const base = summarizePokeIdleTracker(poke({}), NOON);
    const city = { ...base, status: 'city' as const, lastActivityAt: NOON - 11 * 60_000 };
    const keys = (hunted: string[], account = city) =>
      currentHubAlerts({ pokeidle: { 'profile-1': account }, valoridle: {}, huntedSinceStart: hunted }, NOON).map((a) => a.key.split(':')[2]);
    assert.deepEqual(keys([]), []);
    assert.deepEqual(keys(['profile-1']), ['left-hunt']);
    assert.deepEqual(keys(['profile-1'], { ...city, lastActivityAt: NOON - 9 * 60_000 }), []);
  });

  it('is on unless the player turns it off', () => {
    const read = (hubAlerts?: unknown) => validateAndNormalizeConfig({ ...createDefaultConfig(), hubAlerts }).hubAlerts;
    assert.equal(read(), undefined);
    assert.equal(read(false), false);
  });
});

describe('daily progress', () => {
  it('counts growth per day and survives a session restarted by the game', () => {
    const history: ProgressHistory = {};
    const add = (gold: number, now: number, owner = 'ana') => recordProgress(history, 'pokeidle:profile-1', owner, { gold }, now);
    add(1_000, NOON);
    assert.deepEqual(history['pokeidle:profile-1'].days, {});
    add(1_500, NOON);
    assert.equal(add(1_500, NOON), false);
    add(200, NOON);
    add(300, NOON + DAY);
    assert.deepEqual(history['pokeidle:profile-1'].days, { '2026-12-17': { gold: 700 }, '2026-12-18': { gold: 100 } });
    add(9_000_000, NOON + DAY, 'bia');
    assert.equal(history['pokeidle:profile-1'].days['2026-12-18'].gold, 100);
  });

  it('lists calendar days across a month and drops junk from the file', () => {
    assert.deepEqual(recentDays(new Date(2026, 2, 1, 0, 5).getTime(), 3), ['2026-02-27', '2026-02-28', '2026-03-01']);
    const clean = normalizeHistory({
      'pokeidle:profile-1': { owner: 'ana', last: { gold: 5, x: 1 }, days: { '2026-12-17': { gold: 'a', captures: 2 }, junk: {} } },
      '__proto__ x': {},
    });
    assert.deepEqual(clean, { 'pokeidle:profile-1': { owner: 'ana', last: { gold: 5 }, days: { '2026-12-17': { captures: 2 } } } });
    assert.deepEqual(normalizeHistory('x'), {});
  });
});
