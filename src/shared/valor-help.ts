import { BLOCK, hasVip, heroUses, MIN_RARITY, RESERVE_MS, tradable } from './valor-alt';
import { SUPPORTS } from './valor-base';
import type { ValorCarryReport, ValorCarryScore, ValorCarryTry } from './valor-carry';
import type { ValorOrgMove, ValorOrgSetup } from './valor-org';
import { markOf, type ValorTradeSource } from './valor-trade';
import { heroLabel, levelWith } from './valoridle-actions';
import type { ValorAnalysisResult } from './valoridle';
import { valorHeroName, valorHeroRole } from './valoridle-export';
import type { ValorSetup } from './valoridle-swaps';

/** One account that sends EXP, or the one that gets it. */
export interface ValorHelpSource {
  profileId: string;
  label: string;
  save: string;
}

/** What sending costs to one account: its best team before and after, at the real levels. */
export interface ValorHelpAccount {
  profileId: string;
  /** The game trades only between accounts with VIP. */
  vip: boolean;
  /** Null when it could not be measured. */
  loss: { today: ValorCarryScore; after: ValorCarryScore; same: ValorCarryScore; week: ValorCarryScore } | null;
}

/** "Passar XP" with the accounts below sending heroes: who goes, who comes back and what it costs. */
export interface ValorCarryHelp {
  trades: ValorTradeSource & { finishedAt: number };
  /** In a week, the same team with only the EXP of its own account. */
  alone: ValorCarryScore | null;
  mainVip: boolean;
  accounts: ValorHelpAccount[];
  /** The strong ones that cannot leave their account, and what holds each. */
  held: ValorHelpHeld[];
}

export interface ValorHelpHeld {
  profileId: string;
  label: string;
  why: 'seal' | 'fixed' | 'lock' | 'only';
}

/** The numbers of the heroes that go back start here: far from every account that sends. */
const BACK = 50 * BLOCK;
/** Below this level a hero has little EXP to give: not worth a line. */
const HELD_LEVEL = 100;
/** The game does not let a Divine hero be the one that is spent. */
const DIVINE = 7;

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {});
const list = (value: unknown): Dict[] => (Array.isArray(value) ? value.map(dict) : []);
const num = (value: unknown): number => (Number.isFinite(Number(value)) ? Number(value) : 0);

/**
 * Who sends EXP to `main`, by the order of the profiles: the first two accounts are the ones to make strong, and
 * the ones after them work for those two. With only two, the second one sends to the first.
 */
export function helpDonors(order: readonly string[], main: string): string[] {
  const strong = order.length > 2 ? 2 : 1;
  const at = order.indexOf(main);
  return at >= 0 && at < strong ? order.slice(strong) : [];
}

/** The heroes of those accounts, for the simulator: which can leave, and where the game uses each one. */
export function helpFile(sources: readonly ValorHelpSource[]): string {
  return JSON.stringify(
    sources.flatMap(({ save: text }, at) => {
      const save = dict(JSON.parse(text));
      const uses = heroUses(save);
      const pvp = dict(save.pvp);
      const has = (team: unknown, id: number): boolean => Array.isArray(team) && team.map(num).includes(id);
      const dungeon = Array.isArray(save.presets) && Number.isSafeInteger(save.dunPs) ? dict(save.presets[save.dunPs as number]).ids : [];
      return list(save.heroes).filter((hero) => num(hero.r) >= MIN_RARITY).map((hero) => {
        const id = num(hero.id);
        const teams = { gbt: save.gbt, twt: save.twt, atk: pvp.atk, def: pvp.def };
        return {
          // Whole, without its pieces and pet: one of them may come to carry.
          ...hero, eq: {}, pt: '',
          id: (at + 1) * BLOCK + id,
          conta: at + 1,
          sai: tradable(hero) && !hero.fixo && !hero.br && num(hero.r) < DIVINE && !hero.ex && !has(dungeon, id),
          noTime: uses.get(id)?.includes('team') === true,
          tirar: Object.entries(teams).filter(([, team]) => has(team, id)).map(([name]) => name),
        };
      });
    }),
  );
}

/** The hero of a give that comes from another account, and the copy of this one that goes back in its place. */
export function helpHeroes(give: Dict, mainSave: string, sources: readonly ValorHelpSource[]): { from: ValorHelpSource; hero: Dict; back: Dict | null } | null {
  const from = sources[num(give.conta) - 1];
  if (!from) return null;
  const find = (text: string, id: number): Dict | undefined => list(dict(JSON.parse(text)).heroes).find((hero) => num(hero.id) === id);
  const hero = find(from.save, num(give.de) % BLOCK);
  return hero ? { from, hero, back: (num(give.volta) && find(mainSave, num(give.volta))) || null } : null;
}

/** Why the strong heroes of these accounts did not come: without it, a plan with no help looks like a mistake. */
export function helpHeld(sources: readonly ValorHelpSource[], moves: readonly ValorOrgMove[]): ValorHelpHeld[] {
  return sources.flatMap(({ profileId, save: text }) => {
    const heroes = list(dict(JSON.parse(text)).heroes);
    const going = new Set(moves.filter(({ from }) => from === profileId).map(({ id }) => id));
    return heroes
      .filter((hero) => num(hero.r) >= MIN_RARITY && num(hero.lv) >= HELD_LEVEL && !going.has(num(hero.id)))
      .sort((a, b) => num(b.lv) - num(a.lv))
      .flatMap((hero): ValorHelpHeld[] => {
        const equal = heroes.some((other) => other !== hero && other.a === hero.a && num(other.r) >= num(hero.r));
        const why = hero.vs ? 'seal' : hero.fixo ? 'fixed' : hero.lk ? 'lock' : equal ? null : 'only';
        return why ? [{ profileId, label: heroLabel(hero), why }] : [];
      });
  });
}

/** The account with the hero that comes whole already in it: it fights before it arrives. */
export function withWhole(mainSave: string, wholes: readonly Dict[], sources: readonly ValorHelpSource[]): string {
  const save = dict(JSON.parse(mainSave));
  const coming = wholes.flatMap((whole) => {
    const found = helpHeroes(whole, mainSave, sources);
    return found ? [{ ...found.hero, id: num(whole.de), eq: {}, pt: '' }] : [];
  });
  return coming.length > 0 ? JSON.stringify({ ...save, heroes: [...list(save.heroes), ...coming] }) : mainSave;
}

/** The two abilities each support uses without a tank in the team (29/12/2026, every pair fought in the simulator). */
const SUPPORT_ABILITIES: Record<string, number[]> = { Seraphine: [0, 1], Ellie: [2, 1], Elyon: [3, 1] };

/**
 * Each team again with a support of the base formation that it lacks where the tank is, with the pieces and the pet of the
 * tank. The search starts from the team of today and never found this change alone, worth 16% to 22% in the main account:
 * even at level 1, the support gives almost all it has. An idle one of the account comes first, then one idle in the others.
 */
export function guestTries(mainSave: string, tries: readonly ValorCarryTry[], sources: readonly ValorHelpSource[]): ValorCarryTry[] {
  const [mine, others] = [dict(JSON.parse(mainSave)), sources.map(({ save }) => dict(JSON.parse(save)))];
  const idle = (save: Dict): Dict[] => {
    const uses = heroUses(save);
    return list(save.heroes).filter((hero) => num(hero.r) >= MIN_RARITY && !hero.ex && !uses.get(num(hero.id))?.some((use) => use !== 'preset')).sort((a, b) => num(b.r) - num(a.r) || num(b.lv) - num(a.lv));
  };
  const [near, far] = [idle(mine), others.map((save) => idle(save).filter((hero) => tradable(hero) && !hero.fixo && !hero.br))];
  const all = new Map([...list(mine.heroes).map((hero) => [num(hero.id), hero] as const), ...others.flatMap((save, at) => list(save.heroes).map((hero) => [(at + 1) * BLOCK + num(hero.id), hero] as const))]);
  return tries.flatMap((one, of) => {
    const names = one.party.map((id) => valorHeroName(all.get(id)?.a));
    const tank = one.party.find((id) => id !== one.carrier && valorHeroRole(all.get(id)?.a) === 'Tanque');
    const missing = SUPPORTS.find((name) => !names.includes(name));
    if (!tank || !missing) return [];
    const gone = new Set([...one.gives, ...(one.whole ? [one.whole] : [])].flatMap((give) => [num(give.de), num(give.volta)]));
    const own = near.find((hero) => valorHeroName(hero.a) === missing && !gone.has(num(hero.id)));
    // From an account that already trades in this plan it rides along; from another one it costs one more trade.
    const trades = new Set([...one.gives, ...(one.whole ? [one.whole] : [])].map((give) => num(give.conta)));
    const guest = own ? null : far.flatMap((heroes, at) => heroes.filter((hero) => valorHeroName(hero.a) === missing && !gone.has((at + 1) * BLOCK + num(hero.id))).slice(0, 1).map((hero) => ({ de: (at + 1) * BLOCK + num(hero.id), conta: at + 1, volta: 0 }))).sort((a, b) => Number(trades.has(b.conta)) - Number(trades.has(a.conta)))[0];
    const id = own ? num(own.id) : (guest?.de ?? 0);
    if (!id) return [];
    const { [String(tank)]: place, ...rest } = one.heroes;
    const before = dict(all.get(tank));
    const heroes = { ...rest, [id]: { eq: before.eq, pt: before.pt, ...dict(place), ab: SUPPORT_ABILITIES[missing] } };
    return [{ ...one, of, party: one.party.map((member) => (member === tank ? id : member)), heroes, ...(guest ? { guest } : {}) }];
  });
}

/** Everything that changes account: who gives the EXP, and the copies that go back in the same trades. */
export function helpMoves(gives: readonly Dict[], main: ValorHelpSource, sources: readonly ValorHelpSource[]): ValorOrgMove[] {
  const uses = new Map([main, ...sources].map(({ profileId, save }) => [profileId, heroUses(dict(JSON.parse(save)))]));
  const move = (hero: Dict, from: string, to: string): ValorOrgMove => ({
    kind: 'hero', id: num(hero.id), name: valorHeroName(hero.a), r: num(hero.r), level: num(hero.lv), refine: 0, wornBy: '',
    uses: uses.get(from)!.get(num(hero.id)) ?? [], mark: markOf(hero), from, to, spare: false,
  });
  return gives.flatMap((give) => {
    const found = helpHeroes(give, main.save, sources);
    if (!found) return [];
    return [move(found.hero, found.from.profileId, main.profileId), ...(found.back ? [move(found.back, main.profileId, found.from.profileId)] : [])];
  });
}

/** The account that sends, with the copies that come back already in it. A hero is traded without its pieces and its pet. */
export function withBack(text: string, mainSave: string, back: readonly ValorOrgMove[]): string {
  const save = dict(JSON.parse(text));
  const ids = new Set(back.map(({ id }) => id));
  const coming = list(dict(JSON.parse(mainSave)).heroes).filter((hero) => ids.has(num(hero.id)));
  return JSON.stringify({ ...save, heroes: [...list(save.heroes), ...coming.map((hero) => ({ ...hero, id: BACK + num(hero.id), eq: {}, pt: '' }))] });
}

/** The save with the levels everyone would have after this much EXP: a hero that starts now is chosen for what it will be. */
export function grownSave(text: string, experience: number): string {
  const save = dict(JSON.parse(text));
  return JSON.stringify({ ...save, heroes: list(save.heroes).map((hero) => ({ ...hero, lv: levelWith(hero, experience), xp: 0 })) });
}

/** A team told by the marks of the game, that survive a trade. */
export function setupByMark(text: string, setup: ValorSetup): ValorOrgSetup {
  const save = dict(JSON.parse(text));
  const refs = (things: unknown): ((id: number) => string) => {
    const marks = new Map(list(things).map((thing) => [num(thing.id), markOf(thing) ? `o:${markOf(thing)}` : `i:${num(thing.id)}`]));
    return (id) => marks.get(id) ?? '';
  };
  const [hero, item] = [refs(save.heroes), refs(save.items)];
  return {
    party: setup.party.map((id) => (id ? hero(id) : '')),
    heroes: Object.fromEntries(
      setup.party.filter((id) => id && hero(id)).map((id) => {
        const { ab = [], eq = {}, pt = '' } = setup.heroes[String(id)] ?? {};
        return [hero(id), { ab, eq: Object.fromEntries(Object.entries(eq).flatMap(([slot, piece]) => (piece && item(piece) ? [[slot, item(piece)]] : []))), pt }];
      }),
    ),
  };
}

export const helpVip = (text: string, now: number): boolean => hasVip(dict(JSON.parse(text)), now);

/** Heroes this plan still counts on in this account: combining leaves them alone until the EXP was passed. */
export function helpHolds({ trades }: Pick<ValorCarryHelp, 'trades'>, text: string): number[] {
  const teams = trades.accounts.flatMap(({ setup }) => setup?.party ?? []).flatMap((ref) => (ref.startsWith('o:') ? [ref.slice(2)] : []));
  const marks = new Set([...trades.moves.flatMap(({ mark }) => (mark ? [mark] : [])), ...teams]);
  return list(dict(JSON.parse(text)).heroes).filter((hero) => marks.has(markOf(hero))).map((hero) => num(hero.id));
}

/** Kept on disk between two openings of the hub: the second part of the transfers waits for the next day. Old or broken ones are dropped. */
export function parseKeptHelp(raw: unknown, now: number): Map<string, { carry: ValorCarryReport; result: ValorAnalysisResult }> {
  const whole = (value: unknown): boolean => {
    const { carry, result } = dict(value);
    const { help, plan, finishedAt } = dict(carry);
    const { trades, accounts } = dict(help);
    return now - num(finishedAt) < RESERVE_MS && Array.isArray(dict(plan).gives) && Array.isArray(dict(plan).team) && Array.isArray(accounts) && Array.isArray(dict(help).held) && Array.isArray(dict(trades).moves) && Array.isArray(dict(trades).accounts) && Array.isArray(dict(result).steps) && Array.isArray(dict(result).transfers) && Array.isArray(dict(result).refine);
  };
  return new Map(Object.entries(dict(raw)).filter(([, value]) => whole(value))) as Map<string, { carry: ValorCarryReport; result: ValorAnalysisResult }>;
}
