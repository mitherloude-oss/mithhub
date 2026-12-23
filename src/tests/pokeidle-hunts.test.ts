import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  activeXpBonus,
  createPokeIdleTracker,
  ingestPokeIdleFrame,
  ingestPokeIdleStorage,
  normalizePaces,
  updateBestHunts,
  type PokeIdleTracker,
} from '../shared/pokeidle';
import { goldOfLevel, xpOfLevel, type HuntPace, type SpeciesTable } from '../shared/pokeidle-hunts';
import { SPECIES_JSON } from '../shared/pokeidle-species-data';

const T0 = 1_797_500_000_000;
const MIN = 60_000;
const species = JSON.parse(SPECIES_JSON) as SpeciesTable;
const CHART = { FIRE: { GRASS: 2, BUG: 2, STEEL: 2, WATER: 0.5, ROCK: 0.5 }, FLYING: { GRASS: 2, BUG: 2, STEEL: 0.5, ROCK: 0.5 }, ROCK: { BUG: 2, STEEL: 0.5 } };
// Treecko (grass), Scizor (bug/steel), Squirtle (water): what a Charizard meets.
const HUNTS = [
  { slug: 'treecko', nome: 'Treecko', nivel: 500, especies: [{ pokeId: 252, pontos: 16 }] },
  { slug: 'scizor', nome: 'Scizor', nivel: 470, especies: [{ pokeId: 212, pontos: 16 }] },
  { slug: 'squirtle', nome: 'Squirtle', nivel: 600, especies: [{ pokeId: 7, pontos: 16 }] },
  { slug: 'locked', nome: 'Locked', nivel: 700, especies: [{ pokeId: 252, pontos: 16 }] },
];

function account(estado: Record<string, unknown> = {}): PokeIdleTracker {
  const tracker = createPokeIdleTracker('profile-1', T0);
  ingestPokeIdleFrame(
    tracker,
    JSON.stringify({
      t: 'welcome', hunts: HUNTS, tabelaTipos: CHART,
      estado: {
        cheio: true, nick: 'A', level: 609, huntSlug: 'scizor', activeId: 1, bonusXp: { tr: 1.7325, pk: 1.5, partes: [] },
        pokemons: [{ id: 1, speciesId: 6, nome: 'Charizard', level: 608, ivs: {} }], ...estado,
      },
    }),
    T0,
  );
  return tracker;
}

function play(tracker: PokeIdleTracker, minutes: number, kills: number, paces: Record<string, HuntPace>, xpPerKill = 97_502): boolean {
  ingestPokeIdleStorage(tracker, { 'sessao-hunt:a': JSON.stringify({ ms: minutes * MIN, abates: kills, xpTreinador: kills * xpPerKill, xpPokemon: kills, gold: 1 }) }, T0);
  return updateBestHunts(tracker, species, paces, T0 + minutes * MIN);
}

describe('pokeidle best hunt', () => {
  it('matches the XP and gold per kill seen in the real accounts', () => {
    assert.equal(Math.round(xpOfLevel(700) * 2.079), 192_507);
    assert.equal(Math.round(xpOfLevel(470) * 1.7325), 97_502);
    assert.equal(Math.round(xpOfLevel(500) * 1.7325), 105_343);
    assert.equal(xpOfLevel(20), 248);
    assert.ok(Math.abs(goldOfLevel(700) / 2132 - 1) < 0.02);
    assert.ok(Math.abs(goldOfLevel(470) / 1678 - 1) < 0.02);
  });

  it('lists only unlocked hunts and prefers the type advantage over a higher level', () => {
    const tracker = account();
    updateBestHunts(tracker, species, {}, T0);
    const report = tracker.bestHunts;
    assert.deepEqual(report?.hunts.map((h) => h.slug).sort(), ['scizor', 'squirtle', 'treecko']);
    assert.notEqual(report?.hunts[0].slug, 'squirtle');
    assert.equal(report?.hunts.find((h) => h.slug === 'scizor')?.trainerXpPerKill, 97_502);
    assert.equal(report?.calibrated, false);
    assert.equal(report?.levelsToCap, 6);
  });

  it('uses the measured pace and calibrates the other hunts with it', () => {
    const tracker = account();
    const paces: Record<string, HuntPace> = {};
    assert.equal(play(tracker, 45, 366, paces), true);
    const scizor = tracker.bestHunts?.hunts.find((h) => h.slug === 'scizor');
    assert.equal(scizor?.killsPerHour, 488);
    assert.equal(scizor?.measured, true);
    assert.equal(scizor?.trainerXpPerHour, 47_580_976);
    assert.equal(tracker.bestHunts?.calibrated, true);
    // The third account really made 474 kills/h with a Charizard of the same level on Treecko.
    const treecko = tracker.bestHunts?.hunts.find((h) => h.slug === 'treecko');
    assert.ok(Math.abs((treecko?.killsPerHour ?? 0) / 474 - 1) < 0.15, String(treecko?.killsPerHour));
    assert.equal(treecko?.measured, false);
  });

  it('does not keep the pace of a strong Pokémon for the weak one that took its place', () => {
    const killsPerHour = (over: Record<string, unknown> = {}): number => {
      const tracker = account(over);
      updateBestHunts(tracker, species, { scizor: { killsPerHour: 998, load: 0.05, kills: 40, at: T0 } }, T0);
      return tracker.bestHunts?.hunts.find((hunt) => hunt.slug === 'scizor')?.killsPerHour ?? 0;
    };
    const load = (() => {
      const tracker = account();
      const paces: Record<string, HuntPace> = {};
      play(tracker, 45, 366, paces);
      return paces.scizor.load;
    })();
    // The same fight as when it was measured: the measured pace, untouched.
    const same = account();
    updateBestHunts(same, species, { scizor: { killsPerHour: 998, load, kills: 40, at: T0 } }, T0);
    assert.equal(same.bestHunts?.hunts.find((hunt) => hunt.slug === 'scizor')?.killsPerHour, 998);
    // Measured with a fight much lighter than today's.
    assert.ok(killsPerHour() < 700, String(killsPerHour()));
  });

  it('does not credit kills from another hunt to the current one', () => {
    const tracker = account();
    const paces: Record<string, HuntPace> = {};
    assert.equal(play(tracker, 45, 366, paces, 50_000), false);
    assert.equal(play(tracker, 49, 400, paces, 50_000), false);
    assert.equal(play(tracker, 51, 416, paces, 50_000), true);
    assert.equal(Math.round(paces.scizor.killsPerHour), 500);
  });

  it('slows down hunts of the day type, except for shielded newcomers', () => {
    const kph = (estado: Record<string, unknown>): number | undefined => {
      const tracker = account({ diaSazonal: { tipo: 'GRASS', fim: T0 + MIN }, ...estado });
      updateBestHunts(tracker, species, {}, T0);
      return tracker.bestHunts?.hunts.find((h) => h.slug === 'treecko')?.killsPerHour;
    };
    const normal = kph({ diaSazonal: null }) ?? 0;
    assert.ok((kph({}) ?? 0) < normal / 1.5);
    assert.equal(kph({ loja: { medianaServidor: 900 } }), normal);
    assert.equal(kph({ diaSazonal: { tipo: 'GRASS', fim: T0 - 1 } }), normal);
    assert.ok((kph({ diaSazonal: { tipo: 'FIRE', fim: T0 + MIN } }) ?? 0) > normal);
  });

  it('drops XP bonuses that already expired', () => {
    const bonus = { tr: 3, pk: 1.5, partes: [{ tr: 2, pk: 1, ate: T0 - 1 }, { tr: 1.5, pk: 1.5, ate: T0 + 1 }] };
    assert.deepEqual(activeXpBonus({ bonusXp: bonus }, T0), { trainer: 1.5, pokemon: 1.5 });
    assert.deepEqual(activeXpBonus(null, T0), { trainer: 1, pokemon: 1 });
  });

  it('waits when the map or the Pokémon is unknown, and ignores broken saves', () => {
    const tracker = account({ activeId: 99 });
    assert.equal(updateBestHunts(tracker, species, {}, T0), false);
    assert.equal(tracker.bestHunts, null);
    assert.deepEqual(normalizePaces({ a: { x: { killsPerHour: 5, load: 2, kills: 40, at: 1 }, y: 'z' } }), {
      a: { x: { killsPerHour: 5, load: 2, kills: 40, at: 1 } },
    });
    assert.deepEqual(normalizePaces('x'), {});
  });
});

describe('pokeidle hunt ranking cache', () => {
  it('gives back the same ranking object while nothing it uses changed', () => {
    const tracker = account();
    updateBestHunts(tracker, species, {}, T0);
    const first = tracker.bestHunts;
    assert.ok(first);
    updateBestHunts(tracker, species, {}, T0 + 15_000);
    assert.equal(tracker.bestHunts, first);
  });

  it('ranks again when the Pokémon levels up', () => {
    const tracker = account();
    updateBestHunts(tracker, species, {}, T0);
    const first = tracker.bestHunts;
    ingestPokeIdleFrame(tracker, JSON.stringify({ t: 'estado', estado: { pkParcial: [{ id: 1, level: 609 }] } }), T0 + MIN);
    updateBestHunts(tracker, species, {}, T0 + MIN);
    assert.notEqual(tracker.bestHunts, first);
  });
});
