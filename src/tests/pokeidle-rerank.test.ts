import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createPokeIdleTracker,
  ingestPokeIdleFrame,
  ingestPokeIdleStorage,
  PACE_RERANK_MS,
  paceMoved,
  summarizePokeIdleTracker,
  updateBestHunts,
  type PokeIdleTracker,
} from '../shared/pokeidle';
import { decideAutoHunt, newAutoHuntMemory, type AutoHuntDecision } from '../shared/pokeidle-autohunt';
import type { HuntPace, SpeciesTable } from '../shared/pokeidle-hunts';
import { SPECIES_JSON } from '../shared/pokeidle-species-data';

const T0 = 1_797_500_000_000;
const MIN = 60_000;
const species = JSON.parse(SPECIES_JSON) as SpeciesTable;
const CHART = { FIRE: { GRASS: 2, BUG: 2, STEEL: 2, WATER: 0.5, ROCK: 0.5 }, FLYING: { GRASS: 2, BUG: 2, STEEL: 0.5, ROCK: 0.5 }, ROCK: { BUG: 2, STEEL: 0.5 } };
const HUNTS = [
  { slug: 'treecko', nome: 'Treecko', nivel: 500, especies: [{ pokeId: 252, pontos: 16 }] },
  { slug: 'scizor', nome: 'Scizor', nivel: 470, especies: [{ pokeId: 212, pontos: 16 }] },
  { slug: 'squirtle', nome: 'Squirtle', nivel: 600, especies: [{ pokeId: 7, pontos: 16 }] },
];

function account(): PokeIdleTracker {
  const tracker = createPokeIdleTracker('profile-1', T0);
  ingestPokeIdleFrame(
    tracker,
    JSON.stringify({
      t: 'welcome', hunts: HUNTS, tabelaTipos: CHART,
      estado: {
        cheio: true, nick: 'A', level: 609, huntSlug: 'scizor', activeId: 1, bonusXp: { tr: 1.7325, pk: 1.5, partes: [] },
        pokemons: [{ id: 1, speciesId: 6, nome: 'Charizard', level: 608, ivs: {} }],
      },
    }),
    T0,
  );
  return tracker;
}

/** Reads the session the way the 5 s poll does. */
function read(tracker: PokeIdleTracker, paces: Record<string, HuntPace>, ms: number, kills: number, fresh: boolean): void {
  const now = T0 + ms;
  ingestPokeIdleStorage(tracker, { 'sessao-hunt:a': JSON.stringify({ ms, abates: kills, xpTreinador: kills * 97_502, xpPokemon: kills, gold: 1 }) }, now);
  ingestPokeIdleFrame(tracker, '{"t":"batalha"}', now);
  if (fresh) tracker.rankedFrom = null;
  updateBestHunts(tracker, species, paces, now);
}

function decide(tracker: PokeIdleTracker, now: number): AutoHuntDecision {
  const summary = summarizePokeIdleTracker(tracker, now);
  return decideAutoHunt({
    enabled: true,
    goal: 'xp',
    account: summary,
    inUse: false,
    otherPending: false,
    memory: { ...newAutoHuntMemory(T0), slug: summary.huntSlug },
    now,
  });
}

describe('pokeidle ranking under a moving pace', () => {
  it('makes the same Auto XP choice as ranking on every read', () => {
    const cached = account();
    const fresh = account();
    const cachedPaces: Record<string, HuntPace> = {};
    const freshPaces: Record<string, HuntPace> = {};
    let ranks = 0;
    let last = cached.bestHunts;
    // An hour in Scizor read every 5 s, with the pace wobbling around 488 kills/h.
    for (let ms = 0; ms <= 60 * MIN; ms += 5_000) {
      const kills = Math.floor((ms / 3_600_000) * 488 * (1 + 0.04 * Math.sin(ms / 400_000)));
      read(cached, cachedPaces, ms, kills, false);
      read(fresh, freshPaces, ms, kills, true);
      if (cached.bestHunts !== last) ranks++;
      last = cached.bestHunts;
      const a = decide(cached, T0 + ms);
      const b = decide(fresh, T0 + ms);
      assert.equal(a.kind, b.kind, `at ${ms / MIN} min`);
      assert.equal(a.kind === 'wait' ? a.reason : 'swap', b.kind === 'wait' ? b.reason : 'swap', `at ${ms / MIN} min`);
      assert.equal(a.target?.slug, b.target?.slug, `at ${ms / MIN} min`);
      assert.deepEqual(cached.bestHunts?.hunts.map((h) => h.slug), fresh.bestHunts?.hunts.map((h) => h.slug), `at ${ms / MIN} min`);
      assert.ok(Math.abs((a.gainPercent ?? 0) - (b.gainPercent ?? 0)) <= 1, `gain at ${ms / MIN} min`);
    }
    assert.ok(cachedPaces.scizor);
    // 721 reads; the ranking is made again far fewer times.
    assert.ok(ranks > 1 && ranks < 200, String(ranks));
  });

  it('ranks again at once when a hunt is measured for the first time', () => {
    const tracker = account();
    const paces: Record<string, HuntPace> = {};
    read(tracker, paces, 4 * MIN, 32, false);
    const before = tracker.bestHunts;
    assert.equal(before?.hunts.find((h) => h.current)?.measured, false);
    read(tracker, paces, 5 * MIN, 40, false);
    assert.notEqual(tracker.bestHunts, before);
    assert.equal(tracker.bestHunts?.hunts.find((h) => h.current)?.measured, true);
  });
});

describe('pokeidle pace drift', () => {
  it('waits on small drifts and ranks on big ones, new hunts or after a while', () => {
    assert.equal(paceMoved({ a: 500 }, { a: 500 }, PACE_RERANK_MS * 10), false);
    assert.equal(paceMoved({ a: 500 }, { a: 503 }, MIN), false);
    assert.equal(paceMoved({ a: 500 }, { a: 495.1 }, MIN), false);
    assert.equal(paceMoved({ a: 500 }, { a: 505 }, MIN), true);
    assert.equal(paceMoved({ a: 500 }, { a: 503 }, PACE_RERANK_MS), true);
    assert.equal(paceMoved({ a: 500 }, { a: 500, b: 300 }, 0), true);
    assert.equal(paceMoved({ a: 500, b: 300 }, { a: 500 }, 0), true);
    assert.equal(paceMoved({}, {}, 0), false);
  });
});
