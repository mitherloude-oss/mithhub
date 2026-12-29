import { heroLabel } from './valoridle-actions';
import { valorHeroName, valorHeroRole } from './valoridle-export';

/**
 * The formation the top of the server uses (Top 40 of the frontier, 27/12/2026: Seraphine in 37 teams, Ellie in 32, Elyon in
 * 30, one single DPS in 37), checked in the simulator with the four accounts of the owner. Four places are always the same;
 * the fifth depends on what the account wants.
 */
export type ValorBasePlace = 'carry' | 'support' | 'fifth';

export interface ValorBaseSlot {
  place: ValorBasePlace;
  /** Who fits, the best first. */
  wants: string[];
  /** The one of the account that takes the place; null when it has none. */
  hero: { id: number; label: string; level: number; inTeam: boolean } | null;
}

export const VALOR_CARRIES = ['Raga', 'Aeron', 'Rey', 'Naja'];
export const SUPPORTS = ['Seraphine', 'Ellie', 'Elyon'];
const FIFTH = ['Koda', 'Isa'];

type Dict = Record<string, unknown>;
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const mean = (value: unknown): number => (Array.isArray(value) && value.length > 0 ? value.reduce<number>((sum, one) => sum + num(one), 0) / value.length : 0);

/** The base formation with the heroes of one account: who is already fighting wins, then the rarest, then the best rolled. */
export function valorBase(heroes: readonly Dict[], party: ReadonlySet<unknown>): ValorBaseSlot[] {
  const taken = new Set<number>();
  const slot = (place: ValorBasePlace, wants: string[], fits: (hero: Dict) => boolean): ValorBaseSlot => {
    const wanted = (hero: Dict): number => (wants.includes(valorHeroName(hero.a)) ? 1 : 0);
    const inTeam = (hero: Dict): number => (party.has(hero.id) ? 1 : 0);
    const [best] = heroes
      .filter((hero) => !taken.has(num(hero.a)) && (inTeam(hero) || num(hero.r) >= 3) && fits(hero))
      .sort((a, b) => inTeam(b) - inTeam(a) || num(b.r) - num(a.r) || wanted(b) - wanted(a) || mean(b.b) - mean(a.b));
    if (!best) return { place, wants, hero: null };
    taken.add(num(best.a));
    return { place, wants, hero: { id: num(best.id), label: heroLabel(best), level: num(best.lv), inTeam: party.has(best.id) } };
  };
  const named = (names: string[]) => (hero: Dict): boolean => names.includes(valorHeroName(hero.a));
  const role = (name: string) => (hero: Dict): boolean => valorHeroRole(hero.a) === name;
  const carry = slot('carry', VALOR_CARRIES, role('DPS'));
  const supports = SUPPORTS.map((name) => slot('support', [name], named([name])));
  // Koda first: with it the team goes further. A tank only while the DPS is not far above the others.
  const fifth = slot('fifth', FIFTH, named(['Koda']));
  return [carry, ...supports, fifth.hero ? fifth : ((one) => (one.hero ? one : slot('fifth', FIFTH, role('Tanque'))))(slot('fifth', FIFTH, named(['Isa'])))];
}
