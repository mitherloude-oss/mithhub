import { heroUses } from './valor-alt';
import { orgKey, type ValorOrgMove, type ValorOrgReport, type ValorOrgSetup } from './valor-org';
import { keepDressed, type ValorSetup } from './valoridle-swaps';

/** The game takes up to 4 objects of each side in one trade. */
export const TRADE_MAX = 4;
/** Mythic. */
const TOP_RARITY = 5;

/** One trade between two accounts, already with what each side gives. */
export interface ValorTradeBatch {
  a: string;
  b: string;
  aGives: ValorOrgMove[];
  bGives: ValorOrgMove[];
}

/**
 * What to do: only the trades that bring something to the main account, all that make the teams, the
 * leftovers (Mythic and better, or every one), or only putting the teams on.
 */
export const VALOR_TRADE_STEPS = ['main', 'team', 'spareTop', 'spare', 'apply'] as const;
export type ValorTradeStep = (typeof VALOR_TRADE_STEPS)[number];

export interface ValorTradeRun {
  step: ValorTradeStep;
  heroes: boolean;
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

/** The name the game shows to the friends of the account. */
export const nickOf = (saveText: string): string => {
  const { nick } = dict(dict(JSON.parse(saveText)).prof);
  return typeof nick === 'string' ? nick.trim().slice(0, 16) : '';
};
export const sameNick = (a: string, b: string): boolean => a !== '' && a.trim().toLowerCase() === b.trim().toLowerCase();

/** Heroes first, then the rarest: the same order the screen lists them in. */
const byWeight = (a: ValorOrgMove, b: ValorOrgMove): number => Number(b.kind === 'hero') - Number(a.kind === 'hero') || b.r - a.r;

/** The trades still to make, in the order of the screen. */
export function tradeBatches(report: ValorOrgReport, gone: readonly string[], step: ValorTradeStep): ValorTradeBatch[] {
  if (step === 'apply') return [];
  // Each trade costs a diamond to both: what the main account sends back only rides along with what it receives.
  if (step === 'main') return tradeBatches(report, gone, 'team').filter(({ a, bGives }) => a === report.accounts[0]?.profileId && bGives.length > 0);
  const done = new Set(gone);
  const spare = step !== 'team';
  const left = report.moves.filter((move) => move.spare === spare && (step !== 'spareTop' || move.r >= TOP_RARITY) && !done.has(orgKey(move)));
  const order = report.accounts.map(({ profileId }) => profileId);
  return order.flatMap((a, i) =>
    order.slice(i + 1).flatMap((b) => {
      const go = left.filter(({ from, to }) => from === a && to === b).sort(byWeight);
      const back = left.filter(({ from, to }) => from === b && to === a).sort(byWeight);
      const part = (list: ValorOrgMove[], at: number): ValorOrgMove[] => list.slice(at * TRADE_MAX, (at + 1) * TRADE_MAX);
      return Array.from({ length: Math.ceil(Math.max(go.length, back.length) / TRADE_MAX) }, (_, at) => ({ a, b, aGives: part(go, at), bGives: part(back, at) }));
    }),
  );
}

/** Diamonds by account: the game takes one from each side of a trade. */
export function tradeCost(batches: readonly ValorTradeBatch[]): Record<string, number> {
  const cost: Record<string, number> = {};
  for (const { a, b } of batches) for (const id of [a, b]) cost[id] = (cost[id] ?? 0) + 1;
  return cost;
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
