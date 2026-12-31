import { heroLabel } from './valoridle-actions';

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {});
const list = (value: unknown): Dict[] => (Array.isArray(value) ? value.map(dict) : []);
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** "Heróis fixos" of one account: `on` were fixed by the person, `off` have the seal and were let go by the person. */
export interface ValorFixedChoice {
  on: number[];
  off: number[];
}

/** One hero of the list where the person chooses who stays. */
export interface ValorFixable {
  id: number;
  label: string;
  inTeam: boolean;
  /** Has the Selo de Valor: fixed unless the person says otherwise. */
  seal: boolean;
}

const NONE: ValorFixedChoice = { on: [], off: [] };
/** Below this a hero has almost no EXP to give. */
const WORTH_LEVEL = 30;
const MAX_KEPT = 400;

/** Accepts only hero numbers: the choice comes from the screen and from the saved file. */
export function cleanFixed(raw: unknown): ValorFixedChoice {
  const ids = (value: unknown): number[] => (Array.isArray(value) ? [...new Set(value.filter((id): id is number => Number.isSafeInteger(id) && id > 0))].slice(-MAX_KEPT) : []);
  const { on, off } = dict(raw);
  return { on: ids(on), off: ids(off) };
}

export function cleanFixedAccounts(raw: unknown): Record<string, ValorFixedChoice> {
  return Object.fromEntries(Object.entries(dict(raw)).map(([id, choice]) => [id, cleanFixed(choice)] as const).filter(([, { on, off }]) => on.length + off.length > 0));
}

export const isFixed = (id: number, seal: boolean, { on, off }: ValorFixedChoice = NONE): boolean => on.includes(id) || (seal && !off.includes(id));

/** The heroes that never turn into EXP, by the numbers of this save. */
export function fixedHeroes(save: Dict, choice?: ValorFixedChoice): Set<number> {
  return new Set(list(save.heroes).filter((hero) => isFixed(num(hero.id), Boolean(hero.vs), choice)).map((hero) => num(hero.id)));
}

/** The save with a sign on who is fixed, for the plan and the simulator: neither uses them as EXP nor sends them away. */
export function saveWithFixed(text: string, choice?: ValorFixedChoice): string {
  const save = dict(JSON.parse(text));
  const fixed = fixedHeroes(save, choice);
  return fixed.size === 0 ? text : JSON.stringify({ ...save, heroes: list(save.heroes).map((hero) => (fixed.has(num(hero.id)) ? { ...hero, fixo: 1 } : hero)) });
}

/** Who the person can choose: the team first, then who has EXP worth giving or the seal, the highest level first. */
export function fixableHeroes(save: Dict): ValorFixable[] {
  const team = new Set(Array.isArray(save.party) ? save.party.map(num) : []);
  return list(save.heroes)
    .filter((hero) => team.has(num(hero.id)) || num(hero.lv) >= WORTH_LEVEL || Boolean(hero.vs))
    .sort((a, b) => Number(team.has(num(b.id))) - Number(team.has(num(a.id))) || num(b.lv) - num(a.lv) || num(b.r) - num(a.r))
    .map((hero) => ({ id: num(hero.id), label: heroLabel(hero), inTeam: team.has(num(hero.id)), seal: Boolean(hero.vs) }));
}
