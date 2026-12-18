import type { PokeIdleProfileSummary } from './pokeidle';
import { huntsForGoal, huntValue, isSafeHunt, type HuntForecast } from './pokeidle-hunts';
import type { AccountGoal } from './types';

/**
 * Auto map (XP or Outland): moves an account to a clearly better hunt through the game's own address shortcut
 * (`?hunt=<slug>`), after pressing the game's own buttons to give up the fight and heal the team.
 */

/** Time in a hunt before moving again: enough for the game to accept another move. */
export const AUTO_HUNT_SETTLE_MS = 45_000;
/** Clicks or keys in the account's page hold the move back for this long. */
export const AUTO_HUNT_HANDS_OFF_MS = 60_000;
export const AUTO_HUNT_MIN_GAIN_PERCENT = 10;
export const AUTO_HUNT_COOLDOWN_MS = 30 * 60_000;
export const AUTO_HUNT_CONFIRM_MS = 240_000;
/** Giving up the fight costs trainer XP: the better map has to pay it back within this time. */
export const AUTO_HUNT_PAYBACK_MIN = 15;
/** Waited after the first refusal; twice as long after the second. */
export const AUTO_HUNT_RETRY_MS = 5 * 60_000;
export const AUTO_HUNT_MAX_FAILURES = 3;
export const AUTO_HUNT_LOG_SIZE = 20;
/** A map the game would not open is left out of the automatic choice for this long. */
export const AUTO_HUNT_REFUSED_MS = 24 * 3_600_000;
/** Between tries to take back to a hunt an account the hub itself left in the city. */
export const RESCUE_EVERY_MS = 5 * 60_000;
/** After this the hub stops and only warns: reloading all night helps nobody. */
export const RESCUE_MAX_TRIES = 12;
export const RESCUE_EXPIRE_MS = 12 * 3_600_000;

/** Written before the hub gives up a fight, so an account is never forgotten in the city. */
export interface HuntRescue {
  fromSlug: string;
  toSlug: string;
  at: number;
  tries: number;
  nextAt: number;
  /** The account was seen out of the hunt: from here, being in any hunt ends the rescue. */
  left: boolean;
  /** Game account it is about: another login in the same profile is none of its business. */
  nick: string;
}

/** Falling this many times in the same stretch means the hunt is too strong: going back only repeats it. */
export const FALLS_MAX = 3;
export const FALLS_WINDOW_MS = 2 * 3_600_000;
/** A stopped account is reloaded after this, and less often each time it did not help. */
export const RELOAD_STOPPED_MS = 10 * 60_000;
export const RELOAD_STOPPED_MAX_MS = 60 * 60_000;

export function reloadWait(tries: number): number {
  return Math.min(RELOAD_STOPPED_MS * 2 ** tries, RELOAD_STOPPED_MAX_MS);
}

export interface AutoHuntSaved {
  logs: Record<string, AutoHuntEntry[]>;
  rescues: Record<string, HuntRescue>;
  refused: Record<string, Record<string, number>>;
}

export function rescueWait(tries: number): number {
  // First try: what stopped the move was often only a hiccup.
  return tries === 0 ? 60_000 : RESCUE_EVERY_MS;
}

export interface AutoHuntEntry {
  at: number;
  fromSlug: string;
  fromName: string;
  toSlug: string;
  toName: string;
  /** Null when the gain is not a percentage: a move into the Outland, or one the player asked for. */
  gainPercent: number | null;
  result: 'pending' | 'done' | 'failed';
}

/** Why an account is not moving right now; shown in the best-map window. */
export type AutoHuntReason =
  | 'off'
  | 'shiny'
  | 'no-data'
  | 'special-place'
  | 'city'
  | 'not-hunting'
  | 'in-use'
  | 'no-maps'
  | 'arriving'
  | 'best-already'
  | 'small-gain'
  | 'cooldown'
  | 'level-up'
  | 'busy'
  | 'pending'
  | 'after-failure'
  | 'human-check'
  | 'next-event';

/** Where a move is: out of the fight, healing, going to the hunt, or returning to the old one. */
export type AutoHuntStep = 'leaving' | 'healing' | 'going' | 'returning';

export interface AutoHuntStatus {
  /** Trainer XP that leaving the fight takes now, and how long the current hunt needs to make it back. */
  leaveCost: { xp: number; minutes: number } | null;
  step: AutoHuntStep | null;
  enabled: boolean;
  reason: AutoHuntReason | null;
  /** Hunt it would move to and the expected gain, when one is in sight. */
  targetName: string | null;
  gainPercent: number | null;
  last: AutoHuntEntry | null;
  /** Turned off by the hub after the game refused three moves in a row. */
  stoppedAfterFailures: boolean;
  /** Left in the city by a move that did not finish; the hub keeps trying to take it back. */
  rescuing: boolean;
}

export interface AutoHuntMemory {
  /** Hunt seen at the last look, and since when. */
  slug: string | null;
  slugSince: number;
  lastSwapAt: number | null;
  failures: number;
  retryAt: number | null;
  pending: { fromSlug: string; toSlug: string; at: number; manual: boolean } | null;
  /** Levels, active Pokémon and type of the day at the last look; a change is a moment to decide. */
  moment: string | null;
  /** Hunt whose measured pace was already looked at in this stay. */
  measuredSlug: string | null;
  /** Something relevant changed and no decision has settled it yet. */
  due: boolean;
}

export function newAutoHuntMemory(now: number): AutoHuntMemory {
  return { slug: null, slugSince: now, lastSwapAt: null, failures: 0, retryAt: null, pending: null, moment: null, measuredSlug: null, due: true };
}

export type AutoHuntAccount = Pick<PokeIdleProfileSummary, 'status' | 'nick' | 'huntSlug' | 'inSpecialPlace' | 'bestHunts'> &
  Partial<Pick<PokeIdleProfileSummary, 'level' | 'activePokemon' | 'levelPercent' | 'xpToNext' | 'humanCheck' | 'sessionTaken' | 'freeToLeave'>>;

export interface AutoHuntInput {
  enabled: boolean;
  goal: AccountGoal;
  account: AutoHuntAccount | undefined;
  /** The player clicked or typed in this account's page a moment ago. */
  inUse: boolean;
  /** Another account is in the middle of a move. */
  otherPending: boolean;
  /** Maps the game refused lately. */
  refused?: ReadonlySet<string>;
  memory: AutoHuntMemory;
  now: number;
}

export type AutoHuntDecision =
  | { kind: 'swap'; from: HuntForecast; target: HuntForecast; gainPercent: number | null }
  | { kind: 'wait'; reason: AutoHuntReason; target?: HuntForecast; gainPercent?: number | null };

/**
 * Notes the hunt the account is in now. A new hunt is a moment to decide, and one the player picked
 * by hand does not have to wait for the pause between automatic moves.
 */
export function observeHunt(memory: AutoHuntMemory, slug: string | null, now: number): AutoHuntMemory {
  if (memory.slug === slug) return memory;
  const byHand = memory.slug !== null && slug !== null && memory.pending === null;
  return { ...memory, slug, slugSince: now, measuredSlug: null, due: true, lastSwapAt: byHand ? null : memory.lastSwapAt };
}

/**
 * Marks the moments worth a decision: the Pokémon or the trainer levels up, the active Pokémon or the
 * type of the day changes, or the pace of the current hunt is measured for the first time. Between
 * them the account is left alone. Arriving in a hunt and turning the switch on are moments too.
 */
export function noteMoment(memory: AutoHuntMemory, account: AutoHuntAccount | undefined): AutoHuntMemory {
  let next = memory;
  const pokemon = account?.activePokemon;
  // An account still loading (after a reload, for one) says nothing new.
  if (account?.nick && account.level !== null && account.level !== undefined && pokemon && pokemon.level !== null) {
    const moment = JSON.stringify([account.level, pokemon.id, pokemon.level, account.bestHunts?.dayType ?? null]);
    if (moment !== memory.moment) next = { ...next, moment, due: next.due || memory.moment !== null };
  }
  const slug = account?.huntSlug ?? null;
  const current = slug ? account?.bestHunts?.hunts.find((hunt) => hunt.current && hunt.slug === slug) : undefined;
  if (slug && current?.measured && next.slug === slug && next.measuredSlug !== slug) {
    next = { ...next, measuredSlug: slug, due: true };
  }
  return next;
}

/** Only these answers settle a moment: any other wait keeps it open until the account can be judged. */
const SETTLED: ReadonlySet<AutoHuntReason> = new Set(['best-already', 'small-gain']);

export function settleMoment(memory: AutoHuntMemory, decision: AutoHuntDecision): AutoHuntMemory {
  if (!memory.due || (decision.kind === 'wait' && !SETTLED.has(decision.reason))) return memory;
  return { ...memory, due: false };
}

/** Giving up a fight takes 10% of the trainer XP made in the current level, by the game's own rule. */
export function leaveFightCost(
  account: Partial<Pick<PokeIdleProfileSummary, 'levelPercent' | 'xpToNext' | 'freeToLeave'>> | undefined,
  trainerXpPerHour: number,
): { xp: number; minutes: number } | null {
  // The game's catch-up boost makes leaving free.
  if (account?.freeToLeave) return { xp: 0, minutes: 0 };
  const percent = account?.levelPercent;
  const toNext = account?.xpToNext;
  if (percent === null || percent === undefined || toNext === null || toNext === undefined || percent >= 100 || trainerXpPerHour <= 0) return null;
  const xp = Math.round(((toNext * percent) / (100 - percent)) * 0.1);
  return { xp, minutes: (xp / trainerXpPerHour) * 60 };
}

/** Every rule must hold for a move; the first that fails is the reason shown. */
export function decideAutoHunt(input: AutoHuntInput): AutoHuntDecision {
  const { account, memory, now } = input;
  const wait = (reason: AutoHuntReason, target?: HuntForecast, gainPercent?: number | null): AutoHuntDecision => ({ kind: 'wait', reason, target, gainPercent });
  if (input.goal === 'shiny') return wait('shiny');
  if (!input.enabled) return wait('off');
  if (memory.pending) return wait('pending');
  if (memory.retryAt !== null && now < memory.retryAt) return wait('after-failure');
  if (!account?.nick) return wait('no-data');
  if (account.humanCheck) return wait('human-check');
  if (account.sessionTaken) return wait('not-hunting');
  if (account.inSpecialPlace) return wait('special-place');
  if (account.status === 'city') return wait('city');
  if (account.status !== 'hunting' || !account.huntSlug) return wait('not-hunting');
  const report = account.bestHunts;
  if (!report || report.hunts.length === 0) return wait('no-maps');
  const current = report.hunts.find((hunt) => hunt.current && hunt.slug === account.huntSlug);
  // Without a measure both sides are the same kind of estimate, so the comparison still holds.
  if (!current) return wait('no-maps');
  const best = huntsForGoal(report.hunts, input.goal).find((hunt) => isSafeHunt(hunt) && !input.refused?.has(hunt.slug));
  if (!best || best.slug === current.slug) return wait('best-already');
  const here = huntValue(current, input.goal);
  const gainPercent = here > 0 ? Math.round((huntValue(best, input.goal) / here - 1) * 100) : null;
  if (memory.slug !== account.huntSlug || now - memory.slugSince < AUTO_HUNT_SETTLE_MS) return wait('arriving', best, gainPercent);
  if (gainPercent !== null && gainPercent < AUTO_HUNT_MIN_GAIN_PERCENT) return wait(gainPercent <= 0 ? 'best-already' : 'small-gain', best, gainPercent);
  if (!memory.due) return wait('next-event', best, gainPercent);
  if (memory.lastSwapAt !== null && now - memory.lastSwapAt < AUTO_HUNT_COOLDOWN_MS) return wait('cooldown', best, gainPercent);
  const cost = leaveFightCost(account, current.trainerXpPerHour);
  // Right after a level-up the cost is close to nothing, so a move too dear now only waits for that.
  const gain = input.goal === 'xp' && gainPercent !== null ? gainPercent / 100 : 1;
  if (cost && cost.minutes / gain > AUTO_HUNT_PAYBACK_MIN) return wait('level-up', best, gainPercent);
  if (input.inUse) return wait('in-use', best, gainPercent);
  if (input.otherPending) return wait('busy', best, gainPercent);
  return { kind: 'swap', from: current, target: best, gainPercent };
}

export function startSwap(memory: AutoHuntMemory, fromSlug: string, toSlug: string, now: number, manual = false): AutoHuntMemory {
  return { ...memory, lastSwapAt: now, pending: { fromSlug, toSlug, at: now, manual } };
}

/**
 * Checks a move in progress: done once the game reports the new hunt; failed when every try ended
 * (`over`) or the time ran out, which pauses the account for some minutes. A move the player asked for never counts as a
 * failure of the automatic ones.
 */
export function settleSwap(
  memory: AutoHuntMemory,
  slug: string | null,
  now: number,
  /** 'held': it stopped before leaving the hunt (a dialog, a human check), so nothing was lost. */
  over: boolean | 'held' = false,
): { memory: AutoHuntMemory; result: 'done' | 'failed' | 'held' | null; giveUp: boolean } {
  const pending = memory.pending;
  if (!pending) return { memory, result: null, giveUp: false };
  if (slug === pending.toSlug) {
    return { memory: { ...memory, pending: null, failures: 0, retryAt: null, slug, slugSince: now }, result: 'done', giveUp: false };
  }
  if (!over && now - pending.at < AUTO_HUNT_CONFIRM_MS) return { memory, result: null, giveUp: false };
  if (!pending.manual && over === 'held') {
    return { memory: { ...memory, pending: null, lastSwapAt: null, retryAt: now + AUTO_HUNT_RETRY_MS, due: true }, result: 'held', giveUp: false };
  }
  // In a third hunt: the player chose it on the way, which is not a refusal.
  const byHand = slug !== null && pending.fromSlug !== '' && slug !== pending.fromSlug;
  if (byHand) return { memory: { ...memory, pending: null }, result: 'failed', giveUp: false };
  if (pending.manual) return { memory: { ...memory, pending: null, lastSwapAt: null }, result: 'failed', giveUp: false };
  const failures = memory.failures + 1;
  return {
    memory: { ...memory, pending: null, failures, retryAt: now + AUTO_HUNT_RETRY_MS * failures },
    result: 'failed',
    giveUp: failures >= AUTO_HUNT_MAX_FAILURES,
  };
}

/** The game's address with its hunt shortcut, straight to the game page instead of its front page. */
export function huntShortcutUrl(gameUrl: string, slug: string): string {
  const url = new URL(gameUrl);
  if (url.pathname === '/') url.pathname = '/app';
  url.searchParams.set('hunt', slug);
  return url.toString();
}

export function appendAutoHuntLog(log: readonly AutoHuntEntry[], entry: AutoHuntEntry): AutoHuntEntry[] {
  return [...log, entry].slice(-AUTO_HUNT_LOG_SIZE);
}

/** The whole file: the logs by account, plus what must survive a restart under keys no account uses. */
export function normalizeAutoHuntSaved(raw: unknown): AutoHuntSaved {
  const saved: AutoHuntSaved = { logs: normalizeAutoHuntLogs(raw), rescues: {}, refused: {} };
  // A move cannot survive a restart: what was on its way ends as not done (a rescue may still finish it).
  for (const entries of Object.values(saved.logs)) entries.forEach((entry) => { if (entry.result === 'pending') entry.result = 'failed'; });
  const part = (key: string): Array<[string, Record<string, unknown>]> => {
    const value = raw && typeof raw === 'object' ? (raw as Record<string, unknown>)[key] : null;
    return value && typeof value === 'object' ? Object.entries(value).filter((e): e is [string, Record<string, unknown>] => Boolean(e[1]) && typeof e[1] === 'object') : [];
  };
  for (const [id, r] of part('_rescues')) {
    if (typeof r.toSlug !== 'string' || typeof r.fromSlug !== 'string' || typeof r.at !== 'number' || typeof r.nick !== 'string') continue;
    saved.rescues[id] = { fromSlug: r.fromSlug, toSlug: r.toSlug, at: r.at, tries: typeof r.tries === 'number' ? r.tries : 0, nextAt: 0, left: r.left === true, nick: r.nick };
  }
  for (const [id, maps] of part('_refused')) {
    saved.refused[id] = Object.fromEntries(Object.entries(maps).filter((e): e is [string, number] => typeof e[1] === 'number'));
  }
  return saved;
}

/** Saved logs come from disk: anything malformed is dropped. */
export function normalizeAutoHuntLogs(raw: unknown): Record<string, AutoHuntEntry[]> {
  const result: Record<string, AutoHuntEntry[]> = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result;
  for (const [profileId, entries] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(entries)) continue;
    const valid = entries.filter(
      (e): e is AutoHuntEntry =>
        Boolean(e) &&
        typeof e === 'object' &&
        typeof (e as AutoHuntEntry).at === 'number' &&
        typeof (e as AutoHuntEntry).fromSlug === 'string' &&
        typeof (e as AutoHuntEntry).toSlug === 'string' &&
        typeof (e as AutoHuntEntry).fromName === 'string' &&
        typeof (e as AutoHuntEntry).toName === 'string' &&
        ((e as AutoHuntEntry).gainPercent === null || typeof (e as AutoHuntEntry).gainPercent === 'number') &&
        ['pending', 'done', 'failed'].includes((e as AutoHuntEntry).result),
    );
    if (valid.length > 0) result[profileId] = valid.slice(-AUTO_HUNT_LOG_SIZE);
  }
  return result;
}
