import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDefaultConfig } from '../config/defaults';
import { validateAndNormalizeConfig } from '../config/store';
import {
  createPokeIdleTracker,
  ingestPokeIdleFrame,
  ingestPokeIdleStorage,
  POKEIDLE_QUIET_MS,
  summarizePokeIdleTracker,
} from '../shared/pokeidle';
import { supportsProfileSummary } from '../shared/summary';

const T0 = 1_700_000_000_000;
const HOUR = 3_600_000;

function welcome(estado: Record<string, unknown>): string {
  return JSON.stringify({
    t: 'welcome',
    hunts: [{ slug: 'viridian', nome: 'Viridian Forest' }],
    estado: { cheio: true, nick: 'Muinos', level: 120, huntSlug: 'viridian', ...estado },
  });
}

function session(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    ms: 2 * HOUR,
    xpTreinador: 2_000,
    xpPokemon: 4_000,
    gold: 600,
    abates: 50,
    capturas: 3,
    shiniesVistos: 2,
    shinies: 1,
    bossTokens: 4,
    fragShiny: 0,
    ...overrides,
  });
}

describe('pokeidle read-only summary', () => {
  it('builds totals, hourly rates and drops from the game session', () => {
    const tracker = createPokeIdleTracker('profile-1', T0);
    ingestPokeIdleFrame(tracker, welcome({ xp: 150, xpNivel: 100, xpProximo: 200, gold: 999 }), T0);
    ingestPokeIdleStorage(tracker, { 'sessao-hunt:muinos': session() }, T0);
    const summary = summarizePokeIdleTracker(tracker, T0);

    assert.equal(summary.nick, 'Muinos');
    assert.equal(summary.level, 120);
    assert.equal(summary.levelPercent, 50);
    assert.equal(summary.huntName, 'Viridian Forest');
    assert.equal(summary.gold, 999);
    assert.equal(summary.session?.trainerXpPerHour, 1_000);
    assert.equal(summary.session?.pokemonXpPerHour, 2_000);
    assert.equal(summary.session?.goldPerHour, 300);
    assert.deepEqual(summary.session?.drops, [{ id: 'bossTokens', count: 4 }]);
  });

  it('merges partial estado deltas like the game client', () => {
    const tracker = createPokeIdleTracker('profile-1', T0);
    ingestPokeIdleFrame(
      tracker,
      welcome({ activeId: 7, pokemons: [{ id: 7, nome: 'Pikachu', level: 10 }, { id: 8, nome: 'Onix', level: 5 }] }),
      T0,
    );
    ingestPokeIdleFrame(
      tracker,
      JSON.stringify({ t: 'estado', estado: { level: 121, pkParcial: [{ id: 7, level: 11 }], pkFora: [8] } }),
      T0,
    );
    const summary = summarizePokeIdleTracker(tracker, T0);
    assert.equal(summary.level, 121);
    assert.equal(summary.nick, 'Muinos');
    assert.deepEqual(summary.activePokemon, { id: '7', name: 'Pikachu', level: 11, shiny: false });
    assert.equal(tracker.pokemons.size, 1);
  });

  it('goes waiting -> hunting -> stopped, and reports leaving the hunt', () => {
    const tracker = createPokeIdleTracker('profile-1', T0);
    const status = (now: number): string => summarizePokeIdleTracker(tracker, now).status;
    ingestPokeIdleFrame(tracker, welcome({}), T0);
    assert.equal(status(T0), 'waiting');
    ingestPokeIdleFrame(tracker, '{"t":"batalha","ev":[]}', T0 + 1_000);
    assert.equal(status(T0 + 2_000), 'hunting');
    assert.equal(status(T0 + 2_000 + POKEIDLE_QUIET_MS), 'stopped');
    ingestPokeIdleFrame(tracker, '{"t":"estado","estado":{"noCentro":true}}', T0 + 3_000);
    assert.equal(status(T0 + 3_000), 'city');
  });

  it('never shows another account kept in the same browser profile', () => {
    const tracker = createPokeIdleTracker('profile-1', T0);
    const stored = { 'sessao-hunt:old': session({ gold: 1 }), 'sessao-hunt:new': session({ gold: 2 }) };
    ingestPokeIdleStorage(tracker, stored, T0);
    assert.equal(summarizePokeIdleTracker(tracker, T0).session, null);

    ingestPokeIdleStorage(tracker, { ...stored, 'sessao-hunt:new': session({ gold: 3 }) }, T0 + 5_000);
    const moving = summarizePokeIdleTracker(tracker, T0 + 5_000);
    assert.equal(moving.nick, 'new');
    assert.equal(moving.status, 'hunting');
    assert.equal(moving.session?.gold, 3);

    ingestPokeIdleFrame(tracker, welcome({ nick: 'Third' }), T0 + 6_000);
    ingestPokeIdleStorage(tracker, stored, T0 + 7_000);
    assert.equal(summarizePokeIdleTracker(tracker, T0 + 7_000).session, null);
  });

  it('accepts frames whose type is not the first field', () => {
    const tracker = createPokeIdleTracker('profile-1', T0);
    ingestPokeIdleFrame(tracker, '{"estado":{"cheio":true,"nick":"A","level":3},"t":"estado"}', T0);
    ingestPokeIdleFrame(tracker, '{"ev":[],"t":"batalha"}', T0 + 5);
    assert.equal(summarizePokeIdleTracker(tracker, T0).level, 3);
    assert.equal(tracker.lastActivityAt, T0 + 5);
  });

  it('ignores malformed frames and storage', () => {
    const tracker = createPokeIdleTracker('profile-1', T0);
    ingestPokeIdleFrame(tracker, '{"t":"estado", broken', T0);
    ingestPokeIdleFrame(tracker, 'null', T0);
    ingestPokeIdleStorage(tracker, { 'sessao-hunt:muinos': 'not json', token: 'x' }, T0);
    assert.equal(summarizePokeIdleTracker(tracker, T0).session, null);
  });
});

describe('all-profiles summary setting', () => {
  it('only supports PokeIdle and Huntera with two or more embedded profiles', () => {
    const base = createDefaultConfig().games.find((g) => g.id === 'pokeidle');
    assert.ok(base);
    const two = { ...base, profileIds: ['profile-1', 'profile-2'] };
    assert.equal(supportsProfileSummary(two), true);
    assert.equal(supportsProfileSummary({ ...two, profileIds: ['profile-1'] }), true);
    assert.equal(supportsProfileSummary({ ...two, launchMode: 'external' }), false);
    assert.equal(supportsProfileSummary({ ...two, id: 'uoidle', url: 'https://uoidle.com/' }), false);
  });

  it('persists only known game ids', () => {
    const config = validateAndNormalizeConfig({
      ...createDefaultConfig(),
      summaryGameIds: ['pokeidle', 'gone', 42, 'pokeidle'],
    });
    assert.deepEqual(config.summaryGameIds, ['pokeidle']);
  });
});
