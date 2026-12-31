import { BLOCK, heroUses, itemUses, MIN_RARITY, tradable } from './valor-alt';
import type { ValorCarryTeam } from './valor-carry';
import { fixedHeroes, type ValorFixedChoice } from './valor-fixed';
import type { ValorHelpSource } from './valor-help';
import { orgKey, type ValorOrgMove } from './valor-org';
import type { ValorMarketRow } from './valoridle-export';
import { markOf, type ValorTradeSource } from './valor-trade';
import { heroesInUse, heroLabel, heroTotalXp, levelWith } from './valoridle-actions';
import { valorHeroName, valorItemName, valorPetName, valorRarityName, valorSlotName } from './valoridle-export';
import type { ValorSetup } from './valoridle-swaps';

/**
 * "Ciclo de apoios": the supports of the team give their EXP to the DPS and an equal one, at level 1, takes the place with
 * the same pieces. The simulator (`src/sim/ciclo.js`) says whether it pays and until when; here is what to do today.
 */

/** How an account is analyzed: the whole account at equal levels, or everything for one DPS. Never mixed. */
export const VALOR_MODES = ['standard', 'xp'] as const;
export type ValorMode = (typeof VALOR_MODES)[number];

export type ValorCycleWay = 'nada' | 'uma' | 'ciclo';

export interface ValorCyclePlan {
  id: ValorCycleWay;
  /** After 7, 15 and 30 days: `farm` is the EXP won fighting until then, without what was passed. */
  days: Array<{ day: number; level: number; farm: number; xp: number; boss: number }>;
  heroes: number;
  gold: number;
}

/** The EXP bonus of the team: only the hero with the most counts, up to a limit, and one pet. */
export interface ValorCycleBonus {
  limit: number;
  now: number;
  who: string;
  pet: number;
  /** Moving what the account already has: it fought, and pays. */
  change: { to: string; total: number; pet: number; gain: number; boss: [number, number]; lines: string[] } | null;
  /** What it could reach with pieces that are idle in the accounts below. */
  outside: { to: string; total: number; pieces: string[] } | null;
}

export interface ValorCycleReport {
  finishedAt: number;
  dps: { id: number; label: string; name: string };
  level: number;
  /** At this level of the DPS the cycle ends. */
  stop: number;
  now: { xp: number; stage: number; boss: number };
  plans: ValorCyclePlan[];
  /** The way to follow. */
  best: ValorCycleWay;
  shop: { price: number; day: number };
  bonus: ValorCycleBonus | null;
  /** Equal heroes idle in the accounts below, that can take a place here. */
  mates: ValorOrgMove[];
  /** The EXP pieces of `bonus.outside`, ready to be traded. */
  pieces: ValorTradeSource | null;
  /** Heroes spent since this answer, and on the last day one was. */
  spent: { total: number; day: string; today: number };
  /** The characters of the team that fought: with another team, the answer is another. */
  team: number[];
  /** The simulator fought with a new one this good; a worse one would not give what the screen says. */
  least: number;
}

/** Listings of the Market that can take a place of the team, the cheapest first in each currency. */
export interface ValorCycleOffers {
  readAt: number;
  rows: Array<Pick<ValorMarketRow, 'id' | 'kind' | 'name' | 'r' | 'cur' | 'price' | 'info' | 'pot'>>;
}

export interface ValorCycleMate {
  /** 0 while it is in another account: there it is told by the mark. */
  id: number;
  label: string;
  mark: string;
  /** The account it comes from by trade; empty when it is already here. */
  from: string;
}

export type ValorCycleTeam = ValorCarryTeam | 'dun';

export interface ValorCycleStep {
  fromHeroId: number;
  fromLabel: string;
  name: string;
  experience: number;
  levelAfter: number;
  mate: ValorCycleMate | null;
  /** Other teams of the game it is in: the hub takes it out of them after the place is filled. */
  leave: ValorCycleTeam[];
  /** 'mate': no equal hero to take the place; 'teams': the only one of a team, and the game does not let it out; 'item': no Transferência left. */
  blocked: 'mate' | 'teams' | 'item' | null;
}

export interface ValorCycleRound {
  dpsId: number;
  dpsLabel: string;
  level: number;
  /** The DPS got to the level where the cycle ends. */
  over: boolean;
  /** The DPS left the team: the plan was made for another one. */
  changed: boolean;
  /** All that can be spent in a day already was. */
  full: boolean;
  steps: ValorCycleStep[];
  /** Transferências of 30% in the bag, and how many the shop still sells today. */
  bag: number;
  shop: number;
  gold: number;
}

/** What the person confirmed, line by line. */
export interface ValorCycleOrder {
  dpsId: number;
  steps: Array<{ fromHeroId: number; fromLabel: string; leave: ValorCycleTeam[]; mateId: number; mateLabel: string; mateMark: string; mateFrom: string }>;
}

const TEAMS: readonly ValorCycleTeam[] = ['atk', 'def', 'gbt', 'twt', 'dun'];
/** Only the names of teams there are. */
export const cleanTeams = (raw: unknown): ValorCycleTeam[] => (Array.isArray(raw) ? TEAMS.filter((team) => raw.includes(team)) : []);

/** The only transfer paid with gold that is worth a hero. */
export const CYCLE_ITEM = 'xp30';
const CYCLE_SHARE = 0.3;
/** More than two a day leaves the team weak for longer than the EXP pays. */
const CYCLE_A_DAY = 2;
/** Below this part of a day of farm, the hero is not worth spending yet. The simulator uses the same. */
const WORTH_DAYS = 0.25;
/** The same fights with other luck differ by 1% to 2%, and the plan by about as much again: only a clear gain is worth heroes. */
const CYCLE_GAIN = 0.05;
/** After 30 days all the ways end nearly the same: more than this behind, the cycle cost more than it gave. */
const CYCLE_LOSS = 0.03;
const OFFERS = 4;
const DAY_MS = 86_400_000;

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {});
const list = (value: unknown): Dict[] => (Array.isArray(value) ? value.map(dict) : []);
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const heroesOf = (save: Dict): Map<number, Dict> => new Map(list(save.heroes).map((hero) => [num(hero.id), hero]));
const partyOf = (save: Dict): number[] => (Array.isArray(save.party) ? save.party.map(num) : []);
const pieceName = (item: Dict): string => `${valorItemName(item.nm)} (${valorSlotName(item.s)})`;

/** Only what is known: a choice comes from the screen and from the saved file. */
export function cleanModes(raw: unknown): Record<string, ValorMode> {
  return Object.fromEntries(Object.entries(dict(raw)).filter((one): one is [string, ValorMode] => one[1] === 'xp'));
}

/** Idle EXP pieces of the accounts below, for the simulator to see whether one of them reaches the limit. */
export function cycleOutside(sources: readonly ValorHelpSource[]): string {
  return JSON.stringify(
    sources.flatMap(({ save: text }, at) => {
      const save = dict(JSON.parse(text));
      const uses = itemUses(save, heroUses(save));
      return list(save.items).filter((item) => num(item.r) >= MIN_RARITY && tradable(item) && !uses.has(num(item.id))).map((item) => ({ ...item, eq: 0, id: (at + 1) * BLOCK + num(item.id) }));
    }),
  );
}

/** Heroes of the accounts below that nobody uses there, equal to a support of this team. */
function matesOf(save: Dict, main: string, dps: number, least: number, sources: readonly ValorHelpSource[]): ValorOrgMove[] {
  const heroes = heroesOf(save);
  const kinds = new Set(partyOf(save).filter((id) => id !== dps && heroes.has(id)).map((id) => heroes.get(id)!.a));
  return sources.flatMap(({ profileId, save: text }) => {
    const theirs = dict(JSON.parse(text));
    const uses = heroUses(theirs);
    return list(theirs.heroes)
      .filter((hero) => kinds.has(hero.a) && num(hero.r) >= MIN_RARITY && tradable(hero) && !hero.fixo && !hero.br && potential(hero) >= least && !uses.has(num(hero.id)))
      .map((hero): ValorOrgMove => ({ kind: 'hero', id: num(hero.id), name: valorHeroName(hero.a), r: num(hero.r), level: num(hero.lv), refine: 0, wornBy: '', uses: [], mark: markOf(hero), from: profileId, to: main, spare: false }));
  });
}

function bonusOf(save: Dict, raw: Dict, sources: readonly ValorHelpSource[]): { bonus: ValorCycleBonus; moves: Array<Pick<ValorOrgMove, 'id' | 'from'> & { item: Dict }> } {
  const heroes = heroesOf(save);
  const items = new Map(list(save.items).map((item) => [num(item.id), item]));
  const name = (id: unknown): string => (heroes.has(num(id)) ? valorHeroName(heroes.get(num(id))!.a) : '');
  const [change, outside] = [dict(raw.troca), dict(raw.ajuda)];
  const lines = Object.entries(dict(dict(change.setup).heroes)).flatMap(([id, value]) => {
    const [hero, wanted] = [heroes.get(Number(id)), dict(value)];
    if (!hero) return [];
    const eq = dict(hero.eq);
    const pieces = Object.entries(dict(wanted.eq)).flatMap(([slot, item]) => (num(eq[slot]) === num(item) || !items.has(num(item)) ? [] : [`${name(Number(id))}: ${pieceName(items.get(num(item))!)}`]));
    const pet = typeof wanted.pt === 'string' && wanted.pt && wanted.pt !== hero.pt ? [`${name(Number(id))}: ${valorPetName(dict(dict(save.pets)[wanted.pt]).sp)}`] : [];
    return [...pieces, ...pet];
  });
  const far = (Array.isArray(outside.pecas) ? outside.pecas.map(num) : []).flatMap((id) => {
    const source = sources[Math.floor(id / BLOCK) - 1];
    const item = source && list(dict(JSON.parse(source.save)).items).find((one) => num(one.id) === id % BLOCK);
    return item ? [{ id: id % BLOCK, from: source.profileId, item }] : [];
  });
  return {
    moves: far,
    bonus: {
      limit: num(raw.teto),
      now: num(raw.hoje),
      who: name(raw.quem),
      pet: num(raw.pet),
      change: lines.length > 0 ? { to: name(change.para), total: num(change.soma), pet: num(change.pet), gain: num(change.ganho), boss: Array.isArray(change.chefe) ? [num(change.chefe[0]), num(change.chefe[1])] : [0, 0], lines } : null,
      outside: far.length > 0 ? { to: name(outside.id), total: num(outside.soma), pieces: far.map(({ item }) => pieceName(item)) } : null,
    },
  };
}

/** Spending heroes has to pay soon and cost nothing later; between the two ways that do, the one that wins more. */
export function bestCycle(plans: readonly ValorCyclePlan[]): ValorCycleWay {
  const at = (plan: ValorCyclePlan, day: number): number => plan.days.find((one) => one.day === day)?.farm ?? 0;
  const none = plans.find(({ id }) => id === 'nada');
  // Winning nothing at all, any way would look better.
  if (!none || at(none, 15) <= 0) return 'nada';
  const good = plans.filter((plan) => plan !== none && plan.heroes > 0 && at(plan, 15) >= at(none, 15) * (1 + CYCLE_GAIN) && at(plan, 30) >= at(none, 30) * (1 - CYCLE_LOSS));
  return [...good].sort((a, b) => at(b, 15) - at(a, 15))[0]?.id ?? 'nada';
}

/** The answer of the simulator, and what of the save goes on the screen with it. */
export function parseCycle(text: string, saveText: string, main: string, sources: readonly ValorHelpSource[], finishedAt: number): { report: ValorCycleReport; setup: ValorSetup | null } | null {
  const [raw, save] = [dict(JSON.parse(text)), dict(JSON.parse(saveText))];
  const dps = heroesOf(save).get(num(raw.dps));
  const plans = list(raw.planos).map((plan): ValorCyclePlan => ({
    id: plan.id === 'uma' || plan.id === 'ciclo' ? plan.id : 'nada',
    days: list(plan.dias).map((one) => ({ day: num(one.dia), level: num(one.nivel), farm: num(one.farm), xp: num(one.xp), boss: num(one.chefe) })),
    heroes: num(plan.trocas),
    gold: num(plan.ouro),
  }));
  if (!dps || plans.length === 0 || plans.some(({ days }) => days.length === 0)) return null;
  const now = dict(raw.hoje);
  const heroes = heroesOf(save);
  const least = num(dict(raw.troca).pot);
  const found = raw.xp ? bonusOf(save, dict(raw.xp), sources) : null;
  const moves = (found?.moves ?? []).map(({ id, from, item }): ValorOrgMove => ({ kind: 'item', id, name: valorItemName(item.nm), r: num(item.r), level: 0, refine: num(item.rf), wornBy: '', uses: [], mark: markOf(item), from, to: main, spare: false }));
  const setup = dict(dict(raw.xp).troca).setup;
  return {
    setup: found?.bonus.change && setup ? (setup as ValorSetup) : null,
    report: {
      finishedAt,
      dps: { id: num(raw.dps), label: heroLabel(dps), name: valorHeroName(dps.a) },
      level: num(raw.nivel),
      stop: num(raw.para),
      now: { xp: num(now.xp), stage: num(now.fase), boss: num(now.chefe) },
      plans,
      best: bestCycle(plans),
      shop: { price: num(dict(raw.loja).preco), day: num(dict(raw.loja).dia) },
      bonus: found?.bonus ?? null,
      mates: matesOf(save, main, num(raw.dps), least, sources),
      pieces: moves.length > 0 ? { clear: true, moves, accounts: [...new Set([main, ...moves.map(({ from }) => from)])].map((profileId) => ({ profileId })) } : null,
      spent: { total: 0, day: '', today: 0 },
      team: partyOf(save).flatMap((id) => (heroes.has(id) ? [num(heroes.get(id)!.a)] : [])),
      least,
    },
  };
}

/** The trades that bring the heroes of an order; null when every one is already here. */
export function cycleTrades(report: Pick<ValorCycleReport, 'mates'>, main: string, order: ValorCycleOrder): ValorTradeSource | null {
  const marks = new Set(order.steps.flatMap(({ mateFrom, mateMark }) => (mateFrom ? [mateMark] : [])));
  const moves = report.mates.filter(({ mark }) => mark && marks.has(mark));
  return moves.length > 0 ? { clear: true, moves, accounts: [...new Set([main, ...moves.map(({ from }) => from)])].map((profileId) => ({ profileId })) } : null;
}

/** Where else the hero is. The game never lets the last one of the PvP defense or of the dungeons out; `left` are the ones that leave before it. */
export function otherTeams(save: Dict, id: number, left: ReadonlySet<number> = new Set()): { leave: ValorCycleTeam[]; stuck: boolean } {
  const pvp = dict(save.pvp);
  const dungeon = Array.isArray(save.presets) && Number.isSafeInteger(save.dunPs) ? dict(save.presets[save.dunPs as number]).ids : [];
  const teams: Array<[ValorCycleTeam, unknown]> = [['atk', pvp.atk], ['def', pvp.def], ['gbt', save.gbt], ['twt', save.twt], ['dun', dungeon]];
  const inside = teams.map(([name, team]) => ({ name, team: Array.isArray(team) ? team.map(num).filter((one) => one > 0 && !left.has(one)) : [] })).filter(({ team }) => team.includes(id));
  return { leave: inside.map(({ name }) => name), stuck: inside.some(({ name, team }) => (name === 'def' || name === 'dun') && team.every((one) => one === id)) };
}

/** The average of the six attributes. */
const potential = (hero: Dict): number => (Array.isArray(hero.b) && hero.b.length > 0 ? hero.b.map(num).reduce((sum, one) => sum + one, 0) / hero.b.length : 0);
/** The day of the shop turns at midnight in Brasília. */
export const shopDay = (now: number): string => new Date(now - 3 * 3_600_000).toISOString().slice(0, 10);

/**
 * What can be passed today, from the save of now: the two supports with the most EXP, and the equal hero that takes each
 * place. While the cycle goes on the weakest copy comes in, because it will be spent too; in the last round, the best one.
 */
export function cycleRound(save: Dict, report: ValorCycleReport, choice: ValorFixedChoice | undefined, gone: readonly string[], now: number): ValorCycleRound | null {
  const heroes = heroesOf(save);
  const dps = heroes.get(report.dps.id);
  const party = partyOf(save);
  const none = { dpsId: report.dps.id, dpsLabel: report.dps.label, level: 0, bag: 0, shop: 0, gold: 0, over: false, changed: true, full: false, steps: [] };
  if (heroes.size === 0) return null;
  if (!dps || !party.includes(report.dps.id)) return none;
  const fixed = fixedHeroes(save, choice);
  const used = heroesInUse(save);
  const bought = dict(save.xpBuy);
  const bag = Math.max(0, Math.floor(num(dict(save.cons)[CYCLE_ITEM])));
  const shop = Math.max(0, report.shop.day - (bought.d === shopDay(now) ? num(bought[CYCLE_ITEM]) : 0));
  const base = { dpsId: report.dps.id, dpsLabel: heroLabel(dps), level: num(dps.lv), bag, shop, gold: report.shop.price, over: false, changed: false, full: false };
  const today = report.spent.day === shopDay(now) ? report.spent.today : 0;
  // With one round only, it is of the size that was fought.
  const quota = Math.min(CYCLE_A_DAY - today, report.best === 'uma' ? (report.plans.find(({ id }) => id === 'uma')?.heroes ?? CYCLE_A_DAY) - report.spent.total : CYCLE_A_DAY);
  if (num(dps.lv) >= report.stop) return { ...base, over: true, steps: [] };
  if (quota <= 0) return { ...base, full: true, steps: [] };
  const donors = party
    .flatMap((id) => (id !== report.dps.id && heroes.has(id) ? [heroes.get(id)!] : []))
    .filter((hero) => report.team.includes(num(hero.a)) && !fixed.has(num(hero.id)) && !hero.lk && !hero.br && num(hero.r) < 7 && !hero.ex && heroTotalXp(hero) * CYCLE_SHARE >= report.now.xp * (DAY_MS / 60_000) * WORTH_DAYS)
    .sort((a, b) => heroTotalXp(b) - heroTotalXp(a))
    .slice(0, quota);
  let passed = 0;
  let items = bag;
  const taken = new Set<string>();
  const left = new Set<number>();
  const steps: ValorCycleStep[] = [];
  for (const hero of donors) {
    if (levelWith(dps, passed) >= report.stop) break;
    const experience = Math.floor(heroTotalXp(hero) * CYCLE_SHARE);
    passed += experience;
    const last = levelWith(dps, passed) >= report.stop;
    const free = list(save.heroes).filter((one) => one.a === hero.a && one !== hero && num(one.r) >= MIN_RARITY && potential(one) >= report.least && !used.has(num(one.id)) && !taken.has(String(num(one.id))) && (last || !fixed.has(num(one.id))));
    const [own] = free.sort((a, b) => (last ? -1 : 1) * (num(a.r) - num(b.r) || potential(a) - potential(b)));
    const name = valorHeroName(hero.a);
    const far = own ? undefined : report.mates.filter((move) => move.name === name && !gone.includes(orgKey(move)) && !taken.has(move.mark ?? '')).sort((a, b) => (last ? -1 : 1) * (a.r - b.r))[0];
    const mate: ValorCycleMate | null = own ? { id: num(own.id), label: heroLabel(own), mark: markOf(own), from: '' } : far ? { id: 0, label: `${far.name} ${valorRarityName(far.r)} Nv ${far.level}`, mark: far.mark ?? '', from: far.from } : null;
    if (mate) taken.add(mate.from ? mate.mark : String(mate.id));
    const { leave, stuck } = otherTeams(save, num(hero.id), left);
    const blocked = stuck ? 'teams' : !mate ? 'mate' : items <= 0 ? 'item' : null;
    if (!blocked) {
      items -= 1;
      left.add(num(hero.id));
    }
    steps.push({ fromHeroId: num(hero.id), fromLabel: heroLabel(hero), name, experience, levelAfter: levelWith(dps, passed), mate, leave, blocked });
  }
  return { ...base, steps };
}

/** The team with the new one in the place, dressed with all that the other wears; null when one of them is not as confirmed. */
export function cycleSwap(save: Dict, fromId: number, mateId: number): ValorSetup | null {
  const heroes = heroesOf(save);
  const [from, mate] = [heroes.get(fromId), heroes.get(mateId)];
  const party = partyOf(save);
  if (!from || !mate || from === mate || from.a !== mate.a || !party.includes(fromId) || heroesInUse(save).has(mateId)) return null;
  const eq = Object.fromEntries(Object.entries(dict(from.eq)).flatMap(([slot, item]) => (num(item) ? [[slot, num(item)]] : [])));
  return {
    party: party.map((id) => (id === fromId ? mateId : id)),
    heroes: { [mateId]: { ab: Array.isArray(from.ab) ? from.ab.map(num) : [], eq, ...(typeof from.pt === 'string' && from.pt ? { pt: from.pt } : {}) } },
  } as ValorSetup;
}

/** Heroes of an account below that the next rounds are going to ask for: the weakest ones, as many as one day takes of each. */
export function cycleHolds({ mates, best }: Pick<ValorCycleReport, 'mates' | 'best'>, profileId: string, text: string): number[] {
  if (best === 'nada') return [];
  const mine = mates.filter(({ from }) => from === profileId).sort((a, b) => a.r - b.r);
  const kept = new Set(mine.filter((one, at) => mine.slice(0, at).filter(({ name }) => name === one.name).length < CYCLE_A_DAY).map(({ mark }) => mark));
  return list(dict(JSON.parse(text)).heroes).filter((hero) => markOf(hero) && kept.has(markOf(hero))).map((hero) => num(hero.id));
}

/** The cheapest ones of each currency for the places that nobody of the accounts can take. */
export function cycleOffers(rows: readonly ValorMarketRow[], names: readonly string[], least: number, readAt: number): ValorCycleOffers {
  const fit = rows.filter((row) => row.kind === 'hero' && !row.mine && row.mode !== 'leilao' && row.r >= MIN_RARITY && row.pot >= least && row.price > 0 && names.includes(row.name));
  const chosen = names.flatMap((name) =>
    (['dia', 'gold'] as const).flatMap((cur) => fit.filter((row) => row.name === name && row.cur === cur).sort((a, b) => a.price - b.price || b.r - a.r || b.pot - a.pot).slice(0, OFFERS / 2)),
  );
  return { readAt, rows: chosen.map(({ id, kind, name, r, cur, price, info, pot }) => ({ id, kind, name, r, cur, price, info, pot })) };
}
