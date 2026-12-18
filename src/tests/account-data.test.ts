import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { keepAccountChoices, sanitizeConfigForExport, validateAndNormalizeConfig } from '../config/store';
import { recordProgress, type ProgressHistory } from '../shared/history';
import {
  createPokeIdleTracker,
  ingestPokeIdleFrame,
  ingestPokeIdleStorage,
  summarizePokeIdleTracker,
  supplyForecast,
  type PokeIdleSessionTotals,
  type PokeIdleSupply,
} from '../shared/pokeidle';
import type { GameConfig } from '../shared/types';

const T0 = 1_797_500_000_000;
const MS = (h: number, m: number, s: number): number => ((h * 60 + m) * 60 + s) * 1000;

function trackerWith(session: Record<string, unknown>, welcome: Record<string, unknown> = {}) {
  const tracker = createPokeIdleTracker('profile-1', T0);
  ingestPokeIdleFrame(
    tracker,
    JSON.stringify({ t: 'welcome', estado: { cheio: true, nick: 'A', level: 10, xp: 1500, xpNivel: 1000, xpProximo: 2000 }, ...welcome }),
    T0,
  );
  ingestPokeIdleStorage(tracker, { 'sessao-hunt:a': JSON.stringify(session) }, T0);
  return tracker;
}

describe('profit like the game counts it', () => {
  it('matches the game panel: 98,356 in 6:54:32 is 14,236 per hour', () => {
    const tracker = trackerWith(
      { ms: MS(6, 54, 32), gold: 5_448_466, abates: 10, bolas: { 1: 11 }, pocoes: { 202: 875 }, revives: { 206: 1000 } },
      { catalogoBolas: [{ id: 1, nome: 'Poke Ball', priceGold: 10 }] },
    );
    // 11 × 10 + 875 × 400 + 1000 × 5000 = 5,350,110 spent.
    assert.equal(summarizePokeIdleTracker(tracker, T0).session?.profitPerHour, 14_236);
  });

  it('has no profit when a used item has no known price, and lets the welcome price win', () => {
    assert.equal(summarizePokeIdleTracker(trackerWith({ ms: MS(1, 0, 0), gold: 1000, pocoes: { 999: 3 } }), T0).session?.profitPerHour, null);
    assert.equal(summarizePokeIdleTracker(trackerWith({ ms: MS(1, 0, 0), gold: 1000, bolas: { 7: 1 } }), T0).session?.profitPerHour, null);
    const cheaper = trackerWith(
      { ms: MS(1, 0, 0), gold: 1000, pocoes: { 200: 2 } },
      { itensNossos: [{ id: 200, name: 'Small Potion', category: 'heal', npcPrice: 10 }] },
    );
    assert.equal(summarizePokeIdleTracker(cheaper, T0).session?.profitPerHour, 980);
  });

  it('knows the XP still missing for the next level', () => {
    assert.equal(summarizePokeIdleTracker(trackerWith({ ms: 1 }), T0).xpToNext, 500);
  });
});

describe('how long supplies last', () => {
  const session = (durationMs: number, balls: number): PokeIdleSessionTotals =>
    ({ durationMs, spent: { ball: balls ? { 1: balls } : {}, potion: {}, revive: {} } }) as unknown as PokeIdleSessionTotals;
  const balls = (count: number, selected = true): PokeIdleSupply[] => [{ id: 1, kind: 'ball', name: 'Poke Ball', count, selected }];

  it('6,000 balls with 1,000 used in 2 h last 12 h', () => {
    assert.equal(supplyForecast(balls(6000), session(MS(2, 0, 0), 1000), true).ball.hoursLeft, 12);
  });

  it('says nothing before 10 minutes, without use, without a choice or when not hunting; 0 when gone', () => {
    assert.equal(supplyForecast(balls(6000), session(MS(0, 9, 0), 100), true).ball.hoursLeft, null);
    assert.equal(supplyForecast(balls(6000), session(MS(2, 0, 0), 0), true).ball.hoursLeft, null);
    assert.equal(supplyForecast(balls(6000, false), session(MS(2, 0, 0), 1000), true).ball.hoursLeft, null);
    assert.equal(supplyForecast(balls(6000), session(MS(2, 0, 0), 1000), false).ball.hoursLeft, null);
    assert.equal(supplyForecast(balls(0), session(MS(2, 0, 0), 1000), true).ball.hoursLeft, 0);
    assert.equal(supplyForecast(balls(0, false), null, true).ball.selected, false);
  });
});

const raw = {
  version: 1,
  activeGameId: 'pokeidle',
  globalMuted: true,
  profiles: [
    { id: 'profile-1', label: 'A', partition: 'persist:profile-1' },
    { id: 'profile-2', label: 'B', partition: 'persist:profile-2' },
  ],
  games: [
    {
      id: 'pokeidle', name: 'PokeIdle', url: 'https://pokeidle.io/', profileIds: ['profile-1', 'profile-2'], layoutMode: 'grid-2x2',
      goalByProfile: { 'profile-1': 'shiny', 'profile-2': 'xp', ghost: 'shiny' },
      mapTipsByProfile: { 'profile-1': false, 'profile-2': 'maybe' },
      autoHuntByProfile: { 'profile-2': true, 'profile-1': 'yes' },
    },
  ],
};

describe('choices per account', () => {
  it('keeps only valid non-default values, through saving, exporting and importing', () => {
    const game = validateAndNormalizeConfig(raw).games[0];
    assert.deepEqual(game.goalByProfile, { 'profile-1': 'shiny' });
    assert.deepEqual(game.mapTipsByProfile, { 'profile-1': false });
    assert.deepEqual(game.autoHuntByProfile, { 'profile-2': true });
    const exported = sanitizeConfigForExport(validateAndNormalizeConfig(raw));
    const imported = validateAndNormalizeConfig(JSON.parse(JSON.stringify(exported)));
    assert.deepEqual(imported.games[0], game);
    const broken = validateAndNormalizeConfig({ ...raw, games: [{ ...raw.games[0], goalByProfile: 'shiny', mapTipsByProfile: [false] }] });
    assert.equal(broken.games[0].goalByProfile, undefined);
    assert.equal(broken.games[0].mapTipsByProfile, undefined);
  });

  it('survives editing the game in the settings form', () => {
    const stored = validateAndNormalizeConfig(raw).games[0];
    const edited: GameConfig = { id: 'pokeidle', name: 'Poke', url: 'https://pokeidle.io/', profileIds: ['profile-1', 'profile-2'], layoutMode: 'grid-2x2' };
    const kept = keepAccountChoices(edited, stored);
    assert.equal(kept.name, 'Poke');
    assert.deepEqual(kept.goalByProfile, stored.goalByProfile);
    assert.deepEqual(kept.mapTipsByProfile, stored.mapTipsByProfile);
    assert.deepEqual(kept.autoHuntByProfile, stored.autoHuntByProfile);
  });
});

describe('daily history', () => {
  it('adds Pokémon XP and shinies per day', () => {
    const history: ProgressHistory = {};
    recordProgress(history, 'pokeidle:profile-1', 'a', { pokemonXp: 100, shiniesSeen: 1, shiniesCaught: 0 }, T0);
    recordProgress(history, 'pokeidle:profile-1', 'a', { pokemonXp: 250, shiniesSeen: 3, shiniesCaught: 1 }, T0 + 1000);
    const today = Object.values(history['pokeidle:profile-1'].days)[0];
    assert.deepEqual(today, { pokemonXp: 150, shiniesSeen: 2, shiniesCaught: 1 });
  });
});
