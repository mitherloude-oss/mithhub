import { L } from '../shared/messages';
import type { ValorMarketFilters, ValorMarketPage, ValorMarketStep } from '../shared/valor-market';
import type { ValorMarketRow } from '../shared/valoridle-export';
import { assertValorReady } from './valor-apply';
import type { ValorGameDeps } from './valor-actions';

export interface ValorMarketDeps extends Pick<ValorGameDeps, 'read' | 'press' | 'inspect' | 'wait'> {
  look: (profileId: string) => Promise<ValorMarketPage | null>;
  step: (profileId: string, step: ValorMarketStep, asks: boolean) => Promise<boolean>;
  rows: (profileId: string) => Promise<ValorMarketRow[]>;
  /** Scrolls to a listing and outlines it; false when it is not on screen. */
  point: (profileId: string, id: string) => Promise<boolean>;
}

/** Every "Ver mais anúncios" brings up to 120 more to the screen. */
const READ_TAPS = 5;
const FIND_TAPS = 8;
const TAP_GAP_MS = 1_800;
const LOOK_MS = 500;
/** The game itself gives up on the server after 10 s a question. */
const ANSWER_MS = 30_000;
/** The game only searches a name this long after the last letter. */
const QUERY_MS = 1_000;
const REDRAW_MS = 2_500;
/** These filters are asked to the server; the others only hide what was already loaded. */
const ASKS = new Set(['r', 'cur', 'mode']);

/** The Market of one account, used the way a person would, stopping when the game or the person needs it. */
class Visit {
  private touched = 0;
  home = '';

  constructor(
    private readonly deps: ValorMarketDeps,
    private readonly id: string,
  ) {}

  rest(ms: number): Promise<void> {
    return this.deps.wait ? this.deps.wait(ms) : new Promise((resolve) => setTimeout(resolve, ms));
  }

  async start(): Promise<void> {
    await assertValorReady(this.deps, this.id);
    const page = await this.deps.inspect(this.id);
    this.touched = page?.inputAt ?? 0;
    this.home = page?.tab ?? '';
  }

  /** True after a click or key of the person in this account: from then on the hub only leaves it alone. */
  async taken(): Promise<boolean> {
    return ((await this.deps.inspect(this.id))?.inputAt ?? 0) > this.touched;
  }

  private async check(): Promise<void> {
    await assertValorReady(this.deps, this.id);
    if (await this.taken()) throw new Error(L`Você mexeu no jogo: parei de usar o Mercado nesta conta. Aperte de novo quando quiser.`);
  }

  async settled(): Promise<ValorMarketPage> {
    for (let waited = 0; waited < ANSWER_MS; waited += LOOK_MS) {
      await this.rest(LOOK_MS);
      await this.check();
      const page = await this.deps.look(this.id);
      if (page?.error) throw new Error(L`O Mercado do jogo respondeu: ${page.error}`);
      if (page?.ready) return page;
    }
    throw new Error(L`O Mercado do jogo demorou demais para responder. Tente de novo.`);
  }

  /** Opens "Mercado" and returns how the person had left it. */
  async open(): Promise<ValorMarketPage> {
    await this.check();
    // Every entry asks the server again; a Market already on screen is as fresh as the next choice.
    if (this.home !== 'mercado') await this.deps.step(this.id, { act: 'open' }, true);
    const first = await this.deps.look(this.id);
    if (!first?.tab) throw new Error(L`Não achei o Mercado nesta conta: o jogo pode ter mudado.`);
    if (first.tab !== 'buy') await this.deps.step(this.id, { act: 'mkTab', v: 'buy' }, false);
    return { ...(await this.settled()), tab: first.tab };
  }

  async choose(step: ValorMarketStep): Promise<ValorMarketPage> {
    await this.check();
    const asks = 'filter' in step ? ASKS.has(step.filter) : 'act' in step && step.act === 'mkKind';
    if (!(await this.deps.step(this.id, step, asks))) throw new Error(L`Não achei um filtro do Mercado nesta conta: o jogo pode ter mudado.`);
    if ('query' in step) await this.rest(QUERY_MS);
    return this.settled();
  }

  /** One tap on "Ver mais anúncios", with a person's pause before it; null when there is nothing more. */
  async more(page: ValorMarketPage): Promise<ValorMarketPage | null> {
    if (!page.more) return null;
    await this.rest(TAP_GAP_MS);
    await this.check();
    if (!(await this.deps.step(this.id, { act: 'mkMore' }, false))) return null;
    const next = await this.settled();
    return next.shown > page.shown || next.more ? next : null;
  }

  /** The filters and the tab of before. Never in the way of the person nor of a human check. */
  async leave(before: ValorMarketPage | null): Promise<void> {
    const page = await this.deps.inspect(this.id);
    if (!page || page.needs || page.inputAt > this.touched) return;
    if (before) {
      const steps: ValorMarketStep[] = [{ act: 'mkClear' }];
      if (before.kind) steps.push({ act: 'mkKind', v: before.kind });
      for (const [filter, v] of Object.entries(before.filters)) if (v && !(filter === 'sort' && v === 'new')) steps.push({ filter, v });
      if (before.query) steps.push({ query: before.query });
      if (before.tab !== 'buy') steps.push({ act: 'mkTab', v: before.tab });
      for (const step of steps) await this.deps.step(this.id, step, false);
    }
    if (this.home !== 'mercado') await this.deps.press(this.id, { act: 'tab', tab: this.home || 'jogar' });
  }
}

/** Opens the Market in this account, sets the filters, loads listings, reads them and puts everything back. */
export async function readMarketOf(deps: ValorMarketDeps, profileId: string, filters: ValorMarketFilters, onProgress: (read: number) => void = () => {}): Promise<ValorMarketRow[]> {
  const visit = new Visit(deps, profileId);
  await visit.start();
  const found = new Map<string, ValorMarketRow>();
  let before: ValorMarketPage | null = null;
  try {
    before = await visit.open();
    let page = await visit.choose({ act: 'mkClear' });
    await visit.choose({ filter: 'r', v: String(Math.min(...filters.rarities)) });
    if (filters.cur) await visit.choose({ filter: 'cur', v: filters.cur });
    if (!filters.auctions) await visit.choose({ filter: 'mode', v: 'fix' });
    if (filters.sort !== 'new') await visit.choose({ filter: 'sort', v: filters.sort });
    for (const kind of ['item', 'hero'] as const) {
      if (filters.kind !== 'both' && filters.kind !== kind) continue;
      page = await visit.choose({ act: 'mkKind', v: kind });
      if (kind === 'item' && filters.slot) page = await visit.choose({ filter: 'slot', v: filters.slot });
      if (kind === 'hero' && filters.pot) page = await visit.choose({ filter: 'pot', v: String(filters.pot) });
      for (let tap = 0, next: ValorMarketPage | null = page; tap < READ_TAPS && next; tap += 1) {
        onProgress(found.size + page.shown);
        next = await visit.more(page);
        if (next) page = next;
      }
      for (const row of await deps.rows(profileId)) if (row.id) found.set(row.id, row);
      onProgress(found.size);
    }
  } finally {
    await visit.leave(before).catch(() => undefined);
  }
  return [...found.values()];
}

/** Takes the person to one listing and stays there: 'gone' when the Market no longer has it. */
export async function goToListing(deps: ValorMarketDeps, profileId: string, row: Pick<ValorMarketRow, 'id' | 'kind' | 'name' | 'r' | 'cur'>): Promise<'found' | 'gone' | 'unseen'> {
  const visit = new Visit(deps, profileId);
  await visit.start();
  await visit.open();
  await visit.choose({ act: 'mkClear' });
  // The search of the game takes the name without the refine.
  await visit.choose({ query: row.name.replace(/ \+\d$/, '') });
  await visit.choose({ filter: 'r', v: String(row.r) });
  await visit.choose({ filter: 'cur', v: row.cur });
  let page: ValorMarketPage | null = await visit.choose({ act: 'mkKind', v: row.kind });
  // A window of the game (a pack, a new hero) would cover the listing.
  await deps.press(profileId, { act: 'closeModal' });
  for (let tap = 0; tap <= FIND_TAPS && page; tap += 1) {
    if (await deps.point(profileId, row.id)) {
      // The game draws the list once more when it learns which sellers are online, and the scroll is lost.
      await visit.rest(REDRAW_MS);
      if (!(await visit.taken())) await deps.point(profileId, row.id);
      return 'found';
    }
    const next: ValorMarketPage | null = await visit.more(page);
    if (!next && !page.more) return 'gone';
    page = next;
  }
  return 'unseen';
}
