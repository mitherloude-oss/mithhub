import { heroUses } from './valor-alt';
import { orgKey, type ValorOrgMove, type ValorOrgReport, type ValorOrgSetup } from './valor-org';
import { firstKey, planTrades, straightTrades, tradeCost, type ValorTradeBatch, type ValorTradeMove } from './valor-trade-plan';
import { keepDressed, type ValorSetup } from './valoridle-swaps';

/** Mythic. */
const TOP_RARITY = 5;

/**
 * What to do: only the trades that bring something to the main account's team, all that make the teams, the
 * teams and the leftovers (Mythic and better, or every one), or only putting the teams on. Each one holds
 * the ones before it: planned together, teams and leftovers share the same trades.
 */
export const VALOR_TRADE_STEPS = ['main', 'team', 'spareTop', 'spare', 'apply'] as const;
export type ValorTradeStep = (typeof VALOR_TRADE_STEPS)[number];

/** Which plan the trades are of: the two of "Organizar todas", the EXP that comes from the accounts below, or what the cycle of supports brings from them. */
export const VALOR_TRADE_PLANS = ['items', 'heroes', 'xp', 'cycle'] as const;
export type ValorTradePlanKind = (typeof VALOR_TRADE_PLANS)[number];

/** What a round of trades needs to know of a plan. The first account is the main one. */
export interface ValorTradeSource extends Pick<ValorOrgReport, 'moves'> {
  accounts: Array<Pick<ValorOrgReport['accounts'][number], 'profileId' | 'setup'> & Partial<Pick<ValorOrgReport['accounts'][number], 'bag'>>>;
  /** Who leaves may be in the map team of its account: another hero takes the place before the trades. */
  clear?: boolean;
}

export interface ValorTradeRun {
  step: ValorTradeStep;
  plan: ValorTradePlanKind;
  /** The first account of the plan. */
  main: string;
  /** 'placing' the hub puts the things in; 'confirm' waits for the person; 'dressing' puts the teams on. */
  status: 'placing' | 'confirm' | 'dressing' | 'done' | 'stopped';
  /** This trade, from 1, and how many. */
  at: number;
  total: number;
  a: string;
  b: string;
  error: string | null;
}

/** What the game shows on the screen about friends and trades. */
export interface ValorTradePage {
  /** The friends panel is open; the lists are only read from it. */
  chat: boolean;
  /** The list already came from the server. */
  listed: boolean;
  friends: Array<{ u: string; n: string }>;
  /** Trades still open, by who they are with. */
  open: Array<{ id: string; n: string }>;
  /** The trade window, once it has loaded. */
  trade: { n: string; mine: string[]; theirs: string[] } | null;
  /** The game went back to the list of things to place: it did not take the last one. */
  refused: boolean;
  /** The last notice of the game about it. */
  said: string;
}

/** Runs inside the page and only reads what is drawn. The hub finds the other account by the name the game shows. */
export function readValorTrade(doc: Document): ValorTradePage {
  const text = (element: Element | null | undefined): string => (element?.textContent ?? '').trim();
  const withWho = (title: string): string => (title.startsWith('Troca com ') ? title.slice(10).trim() : '');
  const panel = doc.querySelector<HTMLElement>('#cdPan');
  const chat = panel !== null && !panel.hidden;
  const modal = doc.querySelector<HTMLElement>('#modal');
  const box = modal && !modal.classList.contains('hidden') ? modal : null;
  const sides = box?.querySelector('.trm .tr-cols') ?? null;
  const marks = (selector: string): string[] => Array.from(sides?.querySelectorAll<HTMLElement>(`${selector} .tr-ob`) ?? []).map((one) => one.dataset.oid ?? '');
  const notices = Array.from(doc.querySelectorAll('#toasts .toast span')).map(text);
  return {
    chat,
    listed: chat && Array.from(panel.querySelectorAll('h4')).some((title) => text(title).startsWith('Amigos')),
    friends: chat ? Array.from(panel.querySelectorAll<HTMLElement>('.cf [data-act="chatFrMenu"]')).map(({ dataset }) => ({ u: dataset.u ?? '', n: dataset.n ?? '' })) : [],
    open: chat ? Array.from(panel.querySelectorAll<HTMLElement>('.cf.tr')).map((row) => ({ id: row.querySelector<HTMLElement>('[data-act="trShow"]')?.dataset.id ?? '', n: withWho(text(row.querySelector('b'))) })) : [],
    trade: sides ? { n: withWho(text(box?.querySelector('.trm h2'))), mine: marks('.tr-side.me'), theirs: marks('.tr-side:not(.me)') } : null,
    refused: Boolean(box?.querySelector('.trp')),
    said: notices.filter((one) => /troca|amig|VIP|objeto|conta|servidor|n.o deu|aguarde|espere|limite|her.i/i.test(one)).pop()?.slice(0, 200) ?? '',
  };
}

/** One object to put in one trade. */
export interface ValorTradePut {
  trade: string;
  /** Who the trade is with, as the game shows it. */
  nick: string;
  kind: 'hero' | 'item';
  id: number;
}
/** 'done' was pressed. In every other answer nothing was: 'loading' the trade is still opening, 'other' the one on the screen is with somebody else. */
export type ValorTradePlaced = 'done' | 'loading' | 'other' | 'person' | 'late';

/**
 * Runs inside the page: the game puts the object in the trade opened last, whoever it is with. So the right
 * one is opened, its name is read and the object goes in, all in one script. Undressing and the person close
 * the window; with it closed, opening it again is the only way to know. Needs the other functions beside it.
 */
export function placeInPage(
  doc: Document,
  put: ValorTradePut,
  until: number,
  press: (doc: Document, action: Record<string, string | number | undefined>) => void,
  read: (doc: Document) => ValorTradePage,
  look: (doc: Document) => { needs: string | null },
): ValorTradePlaced {
  if (Date.now() > until) return 'late';
  if (look(doc).needs) return 'person';
  const other = (page: ValorTradePage): boolean => page.trade !== null && page.trade.n.trim().toLowerCase() !== put.nick.trim().toLowerCase();
  if (other(read(doc))) return 'other';
  press(doc, { act: 'trShow', id: put.trade });
  const page = read(doc);
  if (page.trade === null) return 'loading';
  if (other(page)) return 'other';
  press(doc, { act: 'trPut', kind: put.kind, id: put.id });
  return 'done';
}

/** The trade the person approved, as it has to be on the screen of one account. */
export interface ValorTradeAccept {
  trade: string;
  nick: string;
  mine: string[];
  theirs: string[];
}
/** 'done' was pressed, or was already. In every other answer nothing was: 'changed' what is in the trade is not what was approved. */
export type ValorTradeAccepted = 'done' | 'loading' | 'other' | 'changed' | 'person' | 'late';

/**
 * Runs inside the page, only when the person turned "Confirmar as trocas entre as minhas contas" on: the one place where
 * the hub accepts a trade. The right one is opened, both sides are read, and the button is pressed only when they are
 * exactly what was approved, all in one script. The same button takes the acceptance back, so its text is read first.
 */
export function acceptInPage(
  doc: Document,
  order: ValorTradeAccept,
  until: number,
  press: (doc: Document, action: Record<string, string | number | undefined>) => void,
  read: (doc: Document) => ValorTradePage,
  look: (doc: Document) => { needs: string | null },
): ValorTradeAccepted {
  if (Date.now() > until) return 'late';
  if (look(doc).needs) return 'person';
  press(doc, { act: 'trShow', id: order.trade });
  const { trade } = read(doc);
  if (trade === null) return 'loading';
  if (trade.n.trim().toLowerCase() !== order.nick.trim().toLowerCase()) return 'other';
  const same = (one: string[], than: string[]): boolean => one.slice().sort().join() === than.slice().sort().join();
  if (!same(trade.mine, order.mine) || !same(trade.theirs, order.theirs)) return 'changed';
  const button = doc.querySelector<HTMLButtonElement>('#modal .trm [data-act="trOkGo"]');
  const text = (button?.textContent ?? '').trim();
  if (text.startsWith('Desfazer')) return 'done';
  if (!button || button.disabled || text !== 'Confirmar troca') return 'loading';
  press(doc, { act: 'trOkGo' });
  return 'done';
}

/** The name the game shows to the friends of the account. */
export const nickOf = (saveText: string): string => {
  const { nick } = dict(dict(JSON.parse(saveText)).prof);
  return typeof nick === 'string' ? nick.trim().slice(0, 16) : '';
};
export const sameNick = (a: string, b: string): boolean => a !== '' && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The moves still to make, each from the account it is in now: a round that stopped halfway may have left a piece in the account it only passes through. */
function movesLeft(report: ValorTradeSource, gone: readonly string[], away: Readonly<Record<string, string>>): ValorTradeMove[] {
  const moved = new Set(gone);
  return report.moves.flatMap((move): ValorTradeMove[] => {
    const key = orgKey(move);
    if (!moved.has(key)) return [move];
    const here = away[key];
    return here && here !== move.to ? [{ ...move, from: here, origin: move.from }] : [];
  });
}

/** What each step has to take, and what may ride along when a trade still has room. */
function wantedBy(report: ValorTradeSource, left: readonly ValorTradeMove[], step: ValorTradeStep): { must: ValorTradeMove[]; extra: ValorTradeMove[] } {
  const main = report.accounts[0]?.profileId;
  const isMust = ({ spare, to, r }: ValorTradeMove): boolean => (step === 'main' ? !spare && to === main : !spare || step === 'spare' || (step === 'spareTop' && r >= TOP_RARITY));
  const must = left.filter(isMust);
  // A leftover that rides along is not worth a full bag. The count of the report is the one after every move.
  const bag = report.accounts[0]?.bag;
  const room = { item: Infinity, hero: Infinity };
  if (bag) {
    const spares = (kind: 'item' | 'hero'): number => report.moves.filter((move) => move.spare && move.kind === kind).length;
    if (bag.itemsMax > 0) room.item = bag.itemsMax - bag.items + spares('item');
    if (bag.heroesMax > 0) room.hero = bag.heroesMax - bag.heroes + spares('hero');
  }
  for (const { spare, kind } of must) if (spare) room[kind] -= 1;
  const extra = left.filter((move) => !isMust(move)).sort((a, b) => b.r - a.r).filter(({ spare, kind }) => !spare || (room[kind] -= 1) >= 0);
  return { must, extra };
}

/** The trades still to make, in the order they have to be made. */
export function tradeBatches(report: ValorTradeSource, gone: readonly string[], step: ValorTradeStep, away: Readonly<Record<string, string>> = {}): ValorTradeBatch[] {
  if (step === 'apply') return [];
  const { must, extra } = wantedBy(report, movesLeft(report, gone, away), step);
  return planTrades(report.accounts.map(({ profileId }) => profileId), must, extra);
}

/** An object of a trade, told by its place in the moves of the report. */
export interface ValorTradeRef extends Pick<ValorTradeMove, 'then' | 'origin'> {
  move: number;
}

/** One thing the person can ask for, already planned: the screen shows it and the hub makes the same one. */
export interface ValorTradeChoice {
  step: ValorTradeStep;
  /** Diamonds each account pays, in the order of the accounts. */
  cost: Array<[string, number]>;
  /** Trades it does not make, compared with sending each object straight to its account. */
  saved: number;
  /** Leftovers that go for free in the room left. */
  rides: number;
  trades: Array<{ a: string; b: string; aGives: ValorTradeRef[]; bGives: ValorTradeRef[] }>;
}

/** Every step that still has something to trade. One that costs the same as the next, which does more, is left out. */
export function tradeChoices(report: ValorTradeSource, gone: readonly string[], away: Readonly<Record<string, string>> = {}): ValorTradeChoice[] {
  const left = movesLeft(report, gone, away);
  const order = report.accounts.map(({ profileId }) => profileId);
  const at = new Map(report.moves.map((move, i) => [firstKey(move), i]));
  let size = 0;
  const made = VALOR_TRADE_STEPS.filter((step) => step !== 'apply').flatMap((step): ValorTradeChoice[] => {
    const { must, extra } = wantedBy(report, left, step);
    if (must.length === size) return [];
    size = must.length;
    const batches = planTrades(order, must, extra);
    const cost = tradeCost(batches);
    const refs = (moves: readonly ValorTradeMove[]): ValorTradeRef[] => moves.map((move) => ({ move: at.get(firstKey(move))!, ...(move.then ? { then: move.then } : {}), ...(move.origin ? { origin: move.origin } : {}) }));
    const taken = new Set(must);
    return [
      {
        step,
        cost: order.flatMap((id): Array<[string, number]> => (cost[id] ? [[id, cost[id]]] : [])),
        saved: Math.max(0, straightTrades(must) - batches.length),
        rides: batches.flatMap(({ aGives, bGives }) => [...aGives, ...bGives]).filter((move) => move.spare && !taken.has(move) && !move.then && !move.origin).length,
        trades: batches.map(({ a, b, aGives, bGives }) => ({ a, b, aGives: refs(aGives), bGives: refs(bGives) })),
      },
    ];
  });
  return made.filter((choice, i) => choice.trades.length > 0 && choice.trades.length !== made[i + 1]?.trades.length);
}

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {});
const list = (value: unknown): Dict[] => (Array.isArray(value) ? value.map(dict) : []);
/** The mark the game's server gave the object: it stays the same when the object changes account; its number does not. */
export const markOf = (thing: Dict): string => (typeof dict(thing.c).o === 'string' ? (dict(thing.c).o as string) : '');

const rows = (save: Dict, kind: 'hero' | 'item'): Dict[] => list(kind === 'hero' ? save.heroes : save.items);

/** The object of a move in the save of who gives it; null when it is no longer there. */
export function thingToGive(saveText: string, { kind, id, mark }: Pick<ValorOrgMove, 'kind' | 'id' | 'mark'>): { mark: string; wornBy: number; slot: string; used: boolean } | null {
  const save = dict(JSON.parse(saveText));
  // A trade that was cancelled can give it back with another number.
  const found = rows(save, kind).find((row) => (mark ? markOf(row) === mark : Number(row.id) === id));
  if (!found || !markOf(found)) return null;
  const wearer = kind === 'item' ? list(save.heroes).find((hero) => Object.values(dict(hero.eq)).includes(found.id)) : undefined;
  const slot = wearer ? (Object.entries(dict(wearer.eq)).find(([, item]) => item === found.id)?.[0] ?? '') : '';
  return { mark: markOf(found), wornBy: wearer ? Number(wearer.id) : 0, slot, used: kind === 'hero' && (heroUses(save).get(Number(found.id)) ?? []).some((use) => use !== 'preset') };
}

export const numberOf = (saveText: string, kind: 'hero' | 'item', mark: string): number | null => {
  const found = rows(dict(JSON.parse(saveText)), kind).find((row) => markOf(row) === mark);
  return found ? Number(found.id) : null;
};

/** The final team in the numbers the account uses today. What did not arrive is left as it is; with `stay`, who is in the team stays and only an empty place is filled. `due` are the things that still leave this account. */
export function setupToday(saveText: string, wanted: ValorOrgSetup, due: readonly ValorOrgMove[] = [], stay = false): { setup: ValorSetup; missing: number } {
  const save = dict(JSON.parse(saveText));
  const index = (kind: 'hero' | 'item'): ((ref: string) => number) => {
    const all = rows(save, kind);
    const marks = new Map(all.map((row) => [`o:${markOf(row)}`, Number(row.id)]));
    const numbers = new Map(all.map((row) => [`i:${Number(row.id)}`, Number(row.id)]));
    return (ref) => marks.get(ref) ?? numbers.get(ref) ?? 0;
  };
  const [hero, item] = [index('hero'), index('item')];
  let missing = 0;
  // A hero that was traded away may still be written in its place.
  const today = (Array.isArray(save.party) ? save.party : []).map((id) => hero(`i:${Number(id)}`));
  const here = new Set(today.filter(Boolean));
  const party = wanted.party.map((ref, slot) => {
    const id = ref ? hero(ref) : 0;
    if (ref && !id) missing += 1;
    if (stay) return today[slot] || (here.has(id) ? 0 : id);
    return id || (ref ? (today[slot] ?? 0) : 0);
  });
  const heroes: ValorSetup['heroes'] = {};
  for (const [ref, { ab, eq, pt }] of Object.entries(wanted.heroes)) {
    const id = hero(ref);
    if (!id) continue;
    const pieces = Object.entries(eq).flatMap(([slot, piece]) => {
      const number = item(piece);
      if (!number) missing += 1;
      return number ? [[slot, number] as const] : [];
    });
    heroes[id] = { ab, eq: Object.fromEntries(pieces), ...(pt && pt in dict(save.pets) ? { pt } : {}) };
  }
  // Two places cannot hold the same hero: the one that did not arrive keeps who was there only if free.
  const seen = new Set<number>();
  const setup: ValorSetup = { party: party.map((id) => (id && !seen.has(id) ? (seen.add(id), id) : 0)), heroes };
  // Everything arrived: exactly the plan.
  return { setup: stay || missing > 0 ? keepDressed(saveText, setup, new Set(due.filter(({ kind }) => kind === 'item').map(({ id, mark }) => item(mark ? `o:${mark}` : `i:${id}`)).filter(Boolean))) : setup, missing };
}

/**
 * The map team without the ones that are about to leave the account: the game trades only who is in no team. Who the
 * final team wants comes first, then the rarest one, never two of the same character. Null when nobody of the team
 * leaves; `empty` counts the places nobody could take.
 */
export function teamWithout(saveText: string, leaving: readonly Pick<ValorOrgMove, 'mark'>[], wanted?: ValorOrgSetup): { setup: ValorSetup; empty: number } | null {
  const save = dict(JSON.parse(saveText));
  const heroes = list(save.heroes);
  const byId = new Map(heroes.map((hero) => [Number(hero.id), hero]));
  const marks = new Set(leaving.flatMap(({ mark }) => (mark ? [mark] : [])));
  const goes = (id: number): boolean => byId.has(id) && marks.has(markOf(byId.get(id)!));
  const party = (Array.isArray(save.party) ? save.party : []).map((id) => Number(id) || 0);
  if (!party.some(goes)) return null;
  const kinds = new Set(party.filter((id) => byId.has(id) && !goes(id)).map((id) => byId.get(id)!.a));
  const first = (hero: Dict): number => Number(wanted?.party.includes(`o:${markOf(hero)}`) || wanted?.party.includes(`i:${Number(hero.id)}`));
  const free = heroes.filter((hero) => !party.includes(Number(hero.id)) && !goes(Number(hero.id)) && !hero.ex).sort((a, b) => first(b) - first(a) || Number(b.r) - Number(a.r) || Number(b.lv) - Number(a.lv));
  let empty = 0;
  const next = party.map((id) => {
    if (!goes(id)) return id;
    const heir = free.find((hero) => !kinds.has(hero.a));
    if (!heir) {
      empty += 1;
      return id;
    }
    kinds.add(heir.a);
    return Number(heir.id);
  });
  return { setup: { party: next, heroes: {} }, empty };
}
