import { heroLabel } from './valoridle-actions';
import type { ValorCarryHelp } from './valor-help';
import { valorHeroName } from './valoridle-export';

/**
 * "Passar XP": one DPS carries the team and gets the EXP of the others, the way the top of the server plays. The other
 * analyses put everyone at the same level, and there a carry never shows up. Here each hero fights at its real level.
 */

/** Teams of the game a hero may be in; the game refuses to consume whoever is in one. */
export type ValorCarryTeam = 'gbt' | 'twt' | 'atk' | 'def';

export interface ValorCarryGive {
  fromHeroId: number;
  toHeroId: number;
  fromLabel: string;
  toLabel: string;
  percent: number;
  /** Price in the game's shop; 0 when the item is already in the bag. */
  gold: number;
  experience: number;
  /** In the team of today: the team has to change before. */
  inTeam: boolean;
  leave: ValorCarryTeam[];
  /** The equal hero that stays in the account; empty for the low rarities, that need none. */
  stays: string;
  /** The account it comes from, its mark and its `orgKey` there; all empty when it is of this one. */
  from: string;
  mark: string;
  key: string;
  /** 1: only tomorrow, when the shop sells that Transferência again. */
  day: number;
  /** The copy of this account that goes back in the same trade; empty when that account keeps one of its own. */
  back: string;
}

export interface ValorCarryScore {
  /** Per hero, at the best stage, with the frontier where it is. */
  xp: number;
  stage: number;
  /** The last boss in a row it beats at least half of the time; 0 when it does not beat the one of the frontier. */
  boss: number;
  /** Going past those bosses, the stages behind give less: what is left of the XP there. */
  ahead: { frontier: number; xp: number; stage: number };
}

export interface ValorCarryHero {
  id: number;
  name: string;
  label: string;
  level: number;
  /** After the transfers, and after a week of farm. */
  after: number;
  week: number;
}

/** The one who carries comes from another account by trade, with all its EXP; `back` goes there in its place. */
export interface ValorCarryWhole {
  from: string;
  key: string;
  mark: string;
  back: string;
  /** The teams each one has to leave first. */
  leave: ValorCarryTeam[];
  backLeave: ValorCarryTeam[];
}

/** A support of the base formation that the account does not have, idle in another one: it comes by trade and nothing goes back. */
export interface ValorCarryGuest {
  from: string;
  key: string;
  mark: string;
  label: string;
}

export interface ValorCarryPlan {
  whole?: ValorCarryWhole;
  guest?: ValorCarryGuest;
  carrier: ValorCarryHero;
  team: ValorCarryHero[];
  gives: ValorCarryGive[];
  now: ValorCarryScore;
  day: ValorCarryScore;
  week: ValorCarryScore;
}

export interface ValorCarryReport {
  finishedAt: number;
  today: ValorCarryScore;
  /** The team of today after the same week. */
  same: ValorCarryScore;
  plan: ValorCarryPlan;
  /** The one that lost: with (or without) heroes of the team giving their EXP. */
  other: Pick<ValorCarryPlan, 'whole' | 'gives' | 'day' | 'week' | 'carrier'> | null;
  /** False when a week of the plan is no better than a week of the team of today. */
  pays: boolean;
  /** Only when the accounts below were asked to send EXP. */
  help?: ValorCarryHelp | null;
}

/** Below this gain in XP a plan that consumes heroes is not worth the trouble. */
const MIN_GAIN = 0.03;
/** Consuming who fights has no way back: only for a gain that stands out. */
const TEAM_GAIN = 0.08;
/** Spending heroes of the other accounts has to beat by this much one that comes whole: after a month both ways end nearly the same. */
const BURN_GAIN = 0.15;
const TEAMS = ['gbt', 'twt', 'atk', 'def'] as const;

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {});
const list = (value: unknown): Dict[] => (Array.isArray(value) ? value.map(dict) : []);
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const ids = (value: unknown): number[] => (Array.isArray(value) ? value.map(num) : []);

export function carryScore(value: unknown): ValorCarryScore {
  const raw = dict(value);
  const [here, ahead] = [dict(raw.parada), dict(raw.nova)];
  let boss = 0;
  for (const row of list(raw.chefes)) {
    if (num(row.vit) < 0.5) break;
    boss = num(row.fase);
  }
  return { xp: num(here.xp), stage: num(here.fase), boss, ahead: { frontier: num(ahead.fronteira), xp: num(ahead.xp), stage: num(ahead.fase) } };
}

/** One team the simulator put together, and who gives EXP in it. */
export interface ValorCarryTry {
  party: number[];
  heroes: Dict;
  gives: Dict[];
  carrier: number;
  /** The carrier is of another account and comes whole. */
  whole?: Dict;
  /** The same team of the try at this position, with a missing support where the tank was. */
  of?: number;
  /** That support, when it is of another account. */
  guest?: Dict;
  /** What it would get from its own account alone, when others help. */
  alone?: Dict[];
}

/** The hero of a give that is of another account, told by who knows the accounts. */
export type ValorCarryOutside = (give: Dict) => { hero: Dict; from: string; mark: string; key: string; back: Dict | null } | null;

/** The hero of the team that is among the ones who could carry; the plan is only of the transfers to it. */
export function carryTry(scenario: unknown, state: unknown): ValorCarryTry | null {
  const [plan, team] = [dict(scenario), dict(state)];
  const party = ids(team.party);
  const carrier = ids(plan.carrega).find((id) => party.includes(id)) ?? 0;
  const gives = list(dict(plan.passar)[String(carrier)]);
  const whole = plan.vem === undefined ? null : dict(plan.vem);
  // It would come for nothing.
  if (whole && carrier !== num(whole.de)) return null;
  // Whoever gives is gone: a team that counts on it is not a plan.
  if (!party.some(Boolean) || gives.some((give) => party.includes(num(give.de))) || (whole && party.includes(num(whole.volta)))) return null;
  // A copy that ended in the team does not go back.
  const kept = gives.map((give) => (party.includes(num(give.volta)) ? { ...give, volta: 0 } : give));
  const alone = plan.so === undefined ? {} : { alone: list(dict(plan.so)[String(carrier)]).filter((give) => !party.includes(num(give.de))) };
  return { party, heroes: dict(team.heroes), gives: kept, carrier, ...alone, ...(whole ? { whole } : {}) };
}

function planOf(save: Dict, one: ValorCarryTry, measured: Dict, outside: ValorCarryOutside): ValorCarryPlan | null {
  const heroes = new Map(list(save.heroes).map((hero) => [num(hero.id), hero]));
  const [after, week] = [dict(measured.niveis), dict(measured.niveisSemana)];
  const label = (id: number): string => (heroes.has(id) ? heroLabel(heroes.get(id)!) : '');
  const team = one.party.filter((id) => heroes.has(id)).map((id) => ({ id, name: valorHeroName(heroes.get(id)!.a), label: label(id), level: num(heroes.get(id)!.lv), after: num(after[id]), week: num(week[id]) }));
  // Nobody of the list in the team: the one who ends highest carries.
  const carrier = team.find(({ id }) => id === one.carrier) ?? [...team].sort((a, b) => b.after - a.after)[0];
  if (!carrier) return null;
  const gives = one.gives.map((give) => {
    const far = num(give.conta) > 0 ? outside(give) : null;
    return {
      fromHeroId: num(give.de),
      toHeroId: num(give.para),
      fromLabel: far ? heroLabel(far.hero) : label(num(give.de)),
      toLabel: label(num(give.para)),
      percent: num(give.pct),
      gold: num(give.ouro),
      experience: num(give.xp),
      inTeam: give.noTime === true,
      leave: TEAMS.filter((team) => Array.isArray(give.tirar) && give.tirar.includes(team)),
      stays: label(num(give.fica)),
      from: far?.from ?? '',
      mark: far?.mark ?? '',
      key: far?.key ?? '',
      day: num(give.dia),
      back: far?.back ? heroLabel(far.back) : '',
    };
  });
  const far = one.whole ? outside(one.whole) : null;
  if (one.whole && !far) return null;
  const leaving = (teams: unknown): ValorCarryTeam[] => TEAMS.filter((team) => Array.isArray(teams) && teams.includes(team));
  const whole = far ? { whole: { from: far.from, key: far.key, mark: far.mark, back: far.back ? heroLabel(far.back) : '', leave: leaving(one.whole!.tirar), backLeave: leaving(one.whole!.tirarVolta) } } : {};
  const come = one.guest ? outside(one.guest) : null;
  if (one.guest && !come) return null;
  const guest = come ? { guest: { from: come.from, key: come.key, mark: come.mark, label: heroLabel(come.hero) } } : {};
  return { ...whole, ...guest, carrier, team, gives, now: carryScore(measured.agora), day: carryScore(measured.amanha), week: carryScore(measured.semana) };
}

const better = (one: ValorCarryScore, than: ValorCarryScore, gain: number): boolean =>
  // One more boss alone never pays for spending the team: that way needs the EXP too.
  (one.xp >= than.xp * (1 + gain) && one.boss >= than.boss - 10) || (gain < TEAM_GAIN && one.boss >= than.boss + 10 && one.xp >= than.xp * (1 - MIN_GAIN));

/** Which plan to follow, from the fights at the real levels. The first of `tries` is the one that spares the team. */
export function carryReport(saveText: string, tries: readonly ValorCarryTry[], text: string, finishedAt: number, outside: ValorCarryOutside = () => null): { report: ValorCarryReport; chosen: number } | null {
  const [save, raw] = [dict(JSON.parse(saveText)), dict(JSON.parse(text))];
  const measured = list(raw.times);
  const plans = tries.map((one, i) => planOf(save, one, dict(measured[i]), outside));
  let chosen = plans.findIndex(Boolean);
  if (chosen < 0) return null;
  plans.forEach((plan, i) => {
    const best = plans[chosen]!;
    if (!plan || i === chosen) return;
    const burns = (one: ValorCarryPlan): boolean => one.gives.some(({ from }) => from);
    if (plan.whole && burns(best)) {
      if (best.week.xp < plan.week.xp * (1 + BURN_GAIN)) chosen = i;
      return;
    }
    if (best.whole && burns(plan)) {
      if (plan.week.xp >= best.week.xp * (1 + BURN_GAIN)) chosen = i;
      return;
    }
    // Without the tank it may pass fewer bosses for some days: what counts there is the EXP, clearly above the noise.
    if (tries[i].of === chosen) {
      if (plan.week.xp >= best.week.xp * (1 + MIN_GAIN)) chosen = i;
      return;
    }
    const spares = !plan.gives.some(({ inTeam }) => inTeam) || best.gives.some(({ inTeam }) => inTeam);
    if (better(plan.week, best.week, spares ? 0 : TEAM_GAIN)) chosen = i;
  });
  const plan = plans[chosen]!;
  const other = plans.find((one, i) => one && i !== chosen && tries[i].of === undefined && i !== tries[chosen].of) ?? null;
  const same = carryScore(raw.semana);
  return { chosen, report: { finishedAt, today: carryScore(raw.hoje), same, plan, other: other && { ...(other.whole ? { whole: other.whole } : {}), gives: other.gives, day: other.day, week: other.week, carrier: other.carrier }, pays: better(plan.week, same, MIN_GAIN) } };
}

