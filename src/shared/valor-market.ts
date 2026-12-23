import type { ValorMarketRow } from './valoridle-export';

/** What to look for in the Market. Rarity, currency, slot, potential and order are filters of the game itself. */
export interface ValorMarketFilters {
  kind: 'both' | 'item' | 'hero';
  /** Rarities of the game, from 3 (Épico) to 6 (Supremo, which also takes the ones above it). */
  rarities: number[];
  /** Least potential of a hero, one of the steps the game has; 0 takes any. */
  pot: number;
  cur: '' | 'gold' | 'dia';
  /** Highest price in each currency; 0 is no limit. */
  maxGold: number;
  maxDia: number;
  auctions: boolean;
  slot: string;
  /** Who comes first when there are more listings than the hub reads. */
  sort: 'new' | 'pa' | 'rar';
}

export const VALOR_MARKET_RARITIES = [3, 4, 5, 6] as const;
export const VALOR_MARKET_POTS = [0, 60, 75, 80, 90, 98] as const;
export const VALOR_MARKET_SLOTS = ['arma', 'habilidade', 'mouse', 'mousepad', 'teclado', 'idolo'] as const;

export const defaultValorMarket = (): ValorMarketFilters => ({ kind: 'both', rarities: [...VALOR_MARKET_RARITIES], pot: 0, cur: '', maxGold: 0, maxDia: 0, auctions: false, slot: '', sort: 'new' });

/** Accepts only known values: the choice comes from the screen and from the saved file. */
export function cleanValorMarket(value: unknown): ValorMarketFilters {
  const raw = (value !== null && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const base = defaultValorMarket();
  const one = <T>(options: readonly T[], found: unknown, otherwise: T): T => options.find((option) => option === found) ?? otherwise;
  const price = (found: unknown): number => (Number.isSafeInteger(found) && (found as number) > 0 ? (found as number) : 0);
  const rarities = Array.isArray(raw.rarities) ? VALOR_MARKET_RARITIES.filter((r) => (raw.rarities as unknown[]).includes(r)) : [];
  return {
    kind: one(['both', 'item', 'hero'] as const, raw.kind, base.kind),
    rarities: rarities.length > 0 ? rarities : base.rarities,
    pot: one<number>(VALOR_MARKET_POTS, raw.pot, 0),
    cur: one(['', 'gold', 'dia'] as const, raw.cur, ''),
    maxGold: price(raw.maxGold),
    maxDia: price(raw.maxDia),
    auctions: raw.auctions === true,
    slot: one<string>(VALOR_MARKET_SLOTS, raw.slot, ''),
    sort: one(['new', 'pa', 'rar'] as const, raw.sort, 'new'),
  };
}

/** The part the game has no filter for (several rarities, highest price), and a second look at the rest. */
export function matchesValorMarket(row: ValorMarketRow, filters: ValorMarketFilters, slotName = ''): boolean {
  if (row.kind === 'other' || !row.id || row.price <= 0) return false;
  if (filters.kind !== 'both' && row.kind !== filters.kind) return false;
  if (!filters.rarities.includes(Math.min(6, row.r))) return false;
  if (filters.cur && row.cur !== filters.cur) return false;
  if (!filters.auctions && row.mode === 'leilao') return false;
  const max = row.cur === 'dia' ? filters.maxDia : filters.maxGold;
  if (max > 0 && row.price > max) return false;
  return row.kind === 'hero' ? row.pot >= filters.pot : !filters.slot || row.info === slotName;
}

/** The seller as a number, only to tell the listings of the account itself: the nickname is never kept. */
export function sellerMark(nick: string): number {
  let mark = 7;
  for (const letter of nick.trim()) mark = (Math.imul(mark, 31) + letter.codePointAt(0)!) | 0;
  return mark;
}

const numbersOf = (row: ValorMarketRow): number[] => (row.kind === 'hero' ? [...row.bars, Number(/Nv (\d+)/.exec(row.info)?.[1] ?? 0)] : row.lines.map((line) => Number((/[\d.,]+/.exec(line)?.[0] ?? '0').replace(/\./g, '').replace(',', '.'))));
const sameThing = (row: ValorMarketRow): string => JSON.stringify([row.kind, row.name.replace(/ \+\d$/, ''), row.r, row.cur, row.kind === 'hero' ? '' : [row.info, ...row.lines.map((line) => line.replace(/[\d.,]+/, '#'))]]);

/** Of equal things in the same currency, one that costs the same or more and is not better in anything never wins: it is not tested. */
export function bestOffers(rows: readonly ValorMarketRow[]): ValorMarketRow[] {
  const groups = new Map<string, ValorMarketRow[]>();
  const order = [...rows].sort((a, b) => a.price - b.price);
  for (const row of order) {
    const kept = groups.get(sameThing(row)) ?? [];
    const mine = numbersOf(row);
    if (!kept.some((other) => numbersOf(other).every((value, i) => value >= mine[i]))) groups.set(sameThing(row), [...kept, row]);
  }
  const left = new Set([...groups.values()].flat());
  return rows.filter((row) => left.has(row));
}

/**
 * The most promising ones when there are too many to fight: a few of every slot and hero role, the rarest
 * and strongest first. Half of the places go to what the account can pay for; a null balance is unknown.
 */
export function pickOffers(rows: readonly ValorMarketRow[], max: number, balance: { gold: number; dia: number | null }): ValorMarketRow[] {
  const strength = (row: ValorMarketRow): number => row.r * 1e6 + (row.kind === 'hero' ? row.pot : numbersOf(row).reduce((sum, value) => sum + value, 0));
  const groups = new Map<string, ValorMarketRow[]>();
  for (const row of [...rows].sort((a, b) => strength(b) - strength(a) || a.price - b.price)) {
    const group = row.kind === 'hero' ? row.info.split(' · ')[0] : row.info;
    groups.set(group, [...(groups.get(group) ?? []), row]);
  }
  const places = new Map([...groups.values()].flatMap((group) => group.map((row, place): [ValorMarketRow, number] => [row, place])));
  const order = [...rows].sort((a, b) => places.get(a)! - places.get(b)!);
  const pays = (row: ValorMarketRow): boolean => row.price <= ((row.cur === 'dia' ? balance.dia : balance.gold) ?? 0);
  return [...new Set([...order.filter(pays).slice(0, Math.ceil(max / 2)), ...order])].slice(0, max);
}

/** The save for the Market search: it always says 0 diamonds, because the game keeps them on its server. Null is unknown. */
export const saveWithDiamonds = (save: string, dia: number | null): string => JSON.stringify({ ...(JSON.parse(save) as object), dia });

/** A button or filter of the Market. Nothing here buys, bids, sells or cancels. */
export type ValorMarketStep = { act: 'open' } | { act: 'mkTab' | 'mkKind'; v: string } | { act: 'mkClear' | 'mkMore' } | { filter: string; v: string } | { query: string };

export interface ValorMarketPage {
  /** Tab of the Market ('buy' lists what others sell); empty while the Market is not on screen. */
  tab: string;
  /** The last choice was already answered: the list is the one that was asked for. */
  ready: boolean;
  error: string;
  more: boolean;
  /** Listings drawn. */
  shown: number;
  kind: string;
  query: string;
  filters: Record<string, string>;
}

/** Runs inside the page: only looks at the Market screen. */
export function readValorMarketPage(doc: Document): ValorMarketPage {
  const panel = doc.querySelector('#panel .mkp');
  const refresh = panel?.querySelector<HTMLButtonElement>('[data-act="mkRefresh"]');
  const filters: Record<string, string> = {};
  for (const select of Array.from(panel?.querySelectorAll<HTMLSelectElement>('select[data-chg="mkF"]') ?? [])) filters[select.dataset.k ?? ''] = select.value;
  // The game draws the whole panel again when the server answers, which drops the mark of pressValorMarket.
  const asked = panel?.hasAttribute('data-mithhub') === true && !panel.querySelector('.rkp-mode');
  return {
    tab: panel?.querySelector<HTMLElement>('.mk-tab.on')?.dataset.v ?? '',
    ready: Boolean(refresh && !refresh.disabled && !asked),
    error: panel?.querySelector(':scope > .rkp-msg.bad')?.textContent?.trim().slice(0, 200) ?? '',
    more: Boolean(panel?.querySelector('[data-act="mkMore"]')),
    shown: panel?.querySelectorAll('.mkc').length ?? 0,
    kind: panel?.querySelector<HTMLElement>('.mk-kinds .chip.on')?.dataset.v ?? '',
    query: panel?.querySelector<HTMLInputElement>('input[data-inp="mkq"]')?.value ?? '',
    filters,
  };
}

/**
 * Runs inside the page: uses a button or filter that is on the Market screen; false when it is not
 * there. Only these buttons exist for it, so no listing can be bought by mistake. `asks` marks the
 * screen until the answer of the server draws it again.
 */
export function pressValorMarket(doc: Document, step: ValorMarketStep, asks: boolean): boolean {
  const panel = doc.querySelector('#panel .mkp');
  if ('act' in step && step.act === 'open') {
    const tab = doc.createElement('button');
    Object.assign(tab.dataset, { act: 'tab', tab: 'mercado' });
    tab.style.display = 'none';
    doc.body.append(tab);
    tab.click();
    tab.remove();
  } else if (!panel) {
    return false;
  } else if ('query' in step) {
    const input = panel.querySelector<HTMLInputElement>('input[data-inp="mkq"]');
    if (!input) return false;
    input.value = step.query;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  } else if ('filter' in step) {
    const select = panel.querySelector<HTMLSelectElement>(`select[data-chg="mkF"][data-k="${step.filter}"]`);
    if (!select) return false;
    const before = select.value;
    select.value = step.v;
    if (select.value !== step.v) {
      select.value = before;
      return false;
    }
    select.dispatchEvent(new Event('change', { bubbles: true }));
  } else {
    if (!['mkTab', 'mkKind', 'mkClear', 'mkMore'].includes(step.act)) return false;
    const button = panel.querySelector<HTMLButtonElement>(`button[data-act="${step.act}"]${'v' in step ? `[data-v="${step.v}"]` : ''}`);
    if (!button || button.disabled) return false;
    button.click();
  }
  if (asks) doc.querySelector('#panel .mkp')?.setAttribute('data-mithhub', '');
  return true;
}

/** Runs inside the page: takes the person to one listing and outlines it, without opening it. */
export function showValorListing(doc: Document, id: string): boolean {
  const card = Array.from(doc.querySelectorAll<HTMLElement>('#panel .mkc[data-id]')).find((el) => el.dataset.id === id);
  if (!card) return false;
  doc.getElementById('mithhub-listing')?.remove();
  const style = doc.createElement('style');
  style.id = 'mithhub-listing';
  // In a sheet, not in the card: the game draws the cards again all the time.
  style.textContent = `#panel .mkc[data-id="${CSS.escape(id)}"]{outline:4px solid #ffc23d!important;outline-offset:2px;box-shadow:0 0 24px #ffc23d!important}`;
  doc.head.append(style);
  const box = card.getBoundingClientRect();
  if (box.top < 0 || box.bottom > (doc.defaultView?.innerHeight ?? 0)) card.scrollIntoView({ block: 'center' });
  setTimeout(() => style.remove(), 60_000);
  return true;
}
