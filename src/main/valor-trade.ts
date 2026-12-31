import { hasVip } from '../shared/valor-alt';
import { L } from '../shared/messages';
import { setupByMark } from '../shared/valor-help';
import type { ValorOrgMove, ValorOrgSetup } from '../shared/valor-org';
import { nickOf, numberOf, sameNick, setupToday, teamWithout, thingToGive, tradeBatches, type ValorTradeAccept, type ValorTradeAccepted, type ValorTradePage, type ValorTradePlaced, type ValorTradePlanKind, type ValorTradePut, type ValorTradeRun, type ValorTradeSource, type ValorTradeStep } from '../shared/valor-trade';
import type { ValorTradeBatch, ValorTradeMove } from '../shared/valor-trade-plan';
import { emptySlots, fillGaps, setupOfSave, type ValorAction } from '../shared/valoridle-swaps';
import type { ValorGameDeps } from './valor-actions';
import { applyValorSetup, assertValorReady, freshValorSave } from './valor-apply';

/** The only buttons of the trade the hub presses. Cancelling belongs to the person, and so does confirming, unless they turned `accepts` on. */
export type TradeButton = { act: 'chatOpen' } | { act: 'chatTab'; t: 'f' } | { act: 'chatToggle' } | { act: 'trBack' } | { act: 'trOpenU'; u: string; n: string } | { act: 'trShow'; id: string };

interface Deps extends Pick<ValorGameDeps, 'read' | 'press' | 'inspect' | 'wait' | 'runExclusive'> {
  look: (profileId: string) => Promise<ValorTradePage | null>;
  tap: (profileId: string, button: TradeButton) => Promise<void>;
  /** Puts one object in: the trade is opened, checked and filled in one script. `go` is asked right before it leaves and throws to give up. */
  put: (profileId: string, put: ValorTradePut, go: () => void) => Promise<ValorTradePlaced>;
  /** Confirms in one account the trade that is on its screen, only when it is exactly the one approved. */
  accept?: (profileId: string, order: ValorTradeAccept, go: () => void) => Promise<ValorTradeAccepted>;
  /** The person let the hub confirm the trades between their own accounts. */
  accepts?: () => boolean;
  labelOf: (profileId: string) => string;
  onChange: (run: ValorTradeRun) => void;
  /** A trade was confirmed: how each account is after it. */
  traded?: (profileId: string, save: string) => void;
  now?: () => number;
}

const LOOK_MS = 1_000;
/** The game itself gives up on the server long before this. */
const ANSWER_MS = 30_000;
/** How long the person has to look and confirm; the trade stays open in the game after that. */
const PERSON_MS = 15 * 60_000;
/** The game keeps its list of friends for 20 s before asking again. */
const LIST_MS = 60_000;
const LIST_AGAIN_MS = 6_000;
/** The game saves by itself; from time to time the hub makes sure. */
const FRESH_EVERY = 10;
/** Looks after the hub confirmed: past them, the game did not take it and the person is asked to. */
const ACCEPT_LOOKS = 15;
const PUT_GAP_MS = 1_200;

class Stopped extends Error {}

/** Puts the trades of an "Organizar todas" answer, or of "Passar XP" with other accounts, together, one at a time, and waits for the person to confirm each. */
export class ValorTrades {
  private run: ValorTradeRun | null = null;
  private stopping = false;
  /** The team of each account from which a hero or a piece was taken out, until the round ends. */
  private readonly before = new Map<string, ValorOrgSetup>();

  constructor(private readonly deps: Deps) {}

  get snapshot(): ValorTradeRun | null {
    return this.run;
  }

  get busy(): boolean {
    return this.run !== null && this.run.status !== 'done' && this.run.status !== 'stopped';
  }

  stop(): void {
    if (this.busy) this.stopping = true;
  }

  /** One round. It never throws: what went wrong is in the state, where the person is looking. */
  async start(report: ValorTradeSource, gone: readonly string[], step: ValorTradeStep, away: Readonly<Record<string, string>> = {}, plan: ValorTradePlanKind = 'items'): Promise<void> {
    if (this.busy) return;
    this.stopping = false;
    const batches = tradeBatches(report, gone, step, away);
    this.run = { step, plan, main: report.accounts[0]?.profileId ?? '', status: 'placing', at: 0, total: batches.length, a: '', b: '', error: null };
    this.tell({});
    this.before.clear();
    try {
      // In the cycle only what was idle was promised: whoever is in use since then stays where it is, and the round stops.
      if (report.clear && plan !== 'cycle') await this.clear(report, batches);
      for (const [i, batch] of batches.entries()) {
        this.tell({ status: 'placing', at: i + 1, a: batch.a, b: batch.b });
        // Always in the order of the profiles: two rounds can never hold each other.
        await this.deps.runExclusive(batch.a, () => this.deps.runExclusive(batch.b, () => this.trade(batch)));
      }
      // Only leftovers were traded: the teams are as the person left them.
      const teams = batches.some(({ aGives, bGives }) => [...aGives, ...bGives].some(({ spare }) => !spare));
      if (report.clear) {
        // The main account has its own button for the team; here only who gave gets one, when it was found.
        if (report.accounts.some(({ setup }) => setup)) await this.dress(report, false);
      } else if (teams || step === 'main' || step === 'team' || step === 'apply') await this.dress(report, step === 'main');
      this.tell({ status: 'done' });
    } catch (error) {
      const bare = await this.putBack();
      const why = error instanceof Stopped ? null : error instanceof Error ? error.message : String(error);
      this.tell({ status: 'stopped', error: [why, ...bare].filter(Boolean).join(' ') || null });
    }
  }

  private tell(change: Partial<ValorTradeRun>): void {
    this.run = { ...this.run!, ...change };
    this.deps.onChange(this.run);
  }

  private async rest(ms: number): Promise<void> {
    await (this.deps.wait ? this.deps.wait(ms) : new Promise((resolve) => setTimeout(resolve, ms)));
    if (this.stopping) throw new Stopped();
  }

  /** Looks until the page is as wanted. What the game said meanwhile explains why it never was. */
  private async until(id: string, ready: (page: ValorTradePage) => boolean, what: string): Promise<ValorTradePage> {
    let said = '';
    for (let waited = 0; waited < ANSWER_MS; waited += LOOK_MS) {
      await this.rest(LOOK_MS);
      const page = await this.deps.look(id);
      if (!page) continue;
      if (ready(page)) return page;
      if (page.said) said = page.said;
      if (page.refused) {
        await this.deps.tap(id, { act: 'trBack' });
        break;
      }
    }
    throw new Error(`${this.deps.labelOf(id)}: ${what}${said ? ` ${L`O jogo respondeu: "${said}"`}` : ''}`);
  }

  /** Opens the friends of the account and looks there until `found` answers; the panel is closed again after. */
  private async inFriends<T>(id: string, found: (page: ValorTradePage) => T | undefined, limit = LIST_MS): Promise<T | undefined> {
    const { deps } = this;
    const wasOpen = (await deps.look(id))?.chat === true;
    if (!wasOpen) await deps.tap(id, { act: 'chatOpen' });
    try {
      for (let waited = 0; waited < limit; waited += LOOK_MS) {
        if (waited % LIST_AGAIN_MS === 0) await deps.tap(id, { act: 'chatTab', t: 'f' });
        await this.rest(LOOK_MS);
        const page = await deps.look(id);
        const answer = page?.listed ? found(page) : undefined;
        if (answer !== undefined) return answer;
      }
      return undefined;
    } finally {
      if (!wasOpen && (await deps.look(id))?.chat) await deps.tap(id, { act: 'chatToggle' });
    }
  }

  private async trade({ a, b, aGives, bGives }: ValorTradeBatch): Promise<void> {
    const { deps } = this;
    const saves = new Map<string, string>();
    for (const id of [a, b]) {
      await assertValorReady(deps, id);
      const save = await freshValorSave(deps, id);
      if (!hasVip(JSON.parse(save), (deps.now ?? Date.now)())) throw new Error(L`${deps.labelOf(id)} está sem VIP: o jogo só deixa trocar entre contas com VIP.`);
      if (!nickOf(save)) throw new Error(L`${deps.labelOf(id)} está sem nick no jogo: crie um no Perfil do jogo e continue.`);
      saves.set(id, save);
    }
    const [nickA, nickB] = [nickOf(saves.get(a)!), nickOf(saves.get(b)!)];
    const plan = (from: string, to: string, moves: readonly ValorTradeMove[]) => ({
      from,
      to,
      gives: moves.flatMap((move) => {
        const thing = thingToGive(saves.get(from)!, move);
        return thing ? [{ move, mark: thing.mark, used: thing.used }] : [];
      }),
      // With nobody: maybe already inside a trade that was left open.
      lost: moves.filter((move) => move.mark && !thingToGive(saves.get(from)!, move) && numberOf(saves.get(to)!, move.kind, move.mark) === null),
    });
    const sides = [plan(a, b, aGives), plan(b, a, bGives)];
    for (const { from, gives } of sides) {
      const used = gives.find((give) => give.used);
      if (used) throw new Error(L`${used.move.name} está em uso em ${deps.labelOf(from)}: tire da equipe no jogo e continue.`);
    }
    const nothing = sides.every(({ gives }) => gives.length === 0);
    if (nothing && sides.every(({ lost }) => lost.length === 0)) return;

    const friend = await this.inFriends(a, (page) => {
      const row = page.friends.find(({ n }) => sameNick(n, nickB));
      return row ? { ...row, open: page.open.some(({ n }) => sameNick(n, nickB)) } : undefined;
    }, ANSWER_MS);
    if (!friend) throw new Error(L`Não achei ${nickB} na lista de amigos de ${deps.labelOf(a)}. As duas contas precisam ser amigas no jogo.`);
    if (nothing && !friend.open) return;
    await deps.tap(a, { act: 'trOpenU', u: friend.u, n: friend.n });
    const { trade: inside } = await this.until(a, ({ trade }) => trade !== null && sameNick(trade.n, nickB), L`a troca não abriu.`);
    // One left open before: what is in there and in the list stays; anything else is for the person to decide.
    for (const [side, marks] of [[sides[0], inside!.mine], [sides[1], inside!.theirs]] as const) {
      for (const mark of marks) {
        const move = side.lost.find((one) => one.mark === mark);
        if (!move) throw new Error(L`Já há uma troca aberta entre ${deps.labelOf(a)} e ${deps.labelOf(b)}, com coisas dentro. Confirme ou cancele no jogo e continue.`);
        side.gives.push({ move, mark, used: false });
      }
    }
    if (sides.every(({ gives }) => gives.length === 0)) return;
    const trade = await this.inFriends(b, (page) => page.open.find(({ id, n }) => id !== '' && sameNick(n, nickA)));
    if (!trade) throw new Error(L`${deps.labelOf(b)}: a troca não apareceu nesta conta.`);
    await deps.tap(b, { act: 'trShow', id: trade.id });
    await this.until(b, (page) => page.trade !== null && sameNick(page.trade.n, nickA), L`a troca não apareceu nesta conta.`);

    const placed = new Set([...inside!.mine, ...inside!.theirs]);
    for (const { from, gives } of sides) {
      for (const { move, mark } of gives) {
        if (placed.has(mark)) continue;
        await this.place(from, { trade: trade.id, nick: from === a ? nickB : nickA, kind: move.kind, id: await this.undress(from, move) });
        await this.until(from, (page) => page.trade?.mine.includes(mark) === true, L`${move.name} não entrou na troca.`);
        await this.rest(PUT_GAP_MS);
      }
    }
    const marks = (list: string[]): string => list.slice().sort().join();
    const [mine, theirs] = sides.map(({ gives }) => marks(gives.map(({ mark }) => mark)));
    // Both windows open, for the person to compare. Undressing closes them, so they are shown again.
    for (const [id, own, other] of [[a, mine, theirs], [b, theirs, mine]] as const) {
      await deps.tap(id, { act: 'trShow', id: trade.id });
      await this.until(id, (page) => page.trade !== null && marks(page.trade.mine) === own && marks(page.trade.theirs) === other, L`a troca não ficou como a lista. Cancele no jogo e tente de novo.`);
    }
    if (deps.accept && deps.accepts?.()) {
      for (const [at, [id, nick]] of ([[a, nickB], [b, nickA]] as const).entries()) {
        const order = { trade: trade.id, nick, mine: sides[at].gives.map(({ mark }) => mark), theirs: sides[1 - at].gives.map(({ mark }) => mark) };
        try {
          await this.accept(id, order);
          await this.rest(PUT_GAP_MS);
        } catch (error) {
          if (at === 0 && !(error instanceof Stopped)) throw error;
          throw new Error(`${error instanceof Stopped ? L`Parado por você.` : (error as Error).message} ${L`Confira a troca no jogo: ${deps.labelOf(a)} pode já ter confirmado. Se não quiser trocar, cancele lá.`}`);
        }
      }
    } else this.tell({ status: 'confirm' });
    await this.confirmed(sides);
  }

  private async place(id: string, put: ValorTradePut): Promise<void> {
    for (let waited = 0; waited < ANSWER_MS; waited += LOOK_MS) {
      const answer = await this.deps.put(id, put, () => {
        if (this.stopping) throw new Stopped();
      });
      if (answer === 'done') return;
      if (answer === 'person') throw new Error(L`O jogo pediu uma verificação de humano: parei tudo. Responda no jogo.`);
      if (answer === 'other') throw new Error(L`${this.deps.labelOf(id)}: outra troca foi aberta nesta conta. Não coloquei mais nada: feche a outra e continue.`);
      await this.rest(LOOK_MS);
    }
    throw new Error(`${this.deps.labelOf(id)}: ${L`a troca não abriu.`}`);
  }

  /** The person approved this very trade before the round. Any difference on the screen leaves it for them to decide. */
  private async accept(id: string, order: ValorTradeAccept): Promise<void> {
    for (let waited = 0; waited < ANSWER_MS; waited += LOOK_MS) {
      const answer = await this.deps.accept!(id, order, () => {
        if (this.stopping) throw new Stopped();
      });
      if (answer === 'done') return;
      if (answer === 'person') throw new Error(L`O jogo pediu uma verificação de humano: parei tudo. Responda no jogo.`);
      if (answer === 'other' || answer === 'changed') throw new Error(L`${this.deps.labelOf(id)}: a troca na tela não é a que você aprovou. Não confirmei: confira no jogo.`);
      await this.rest(LOOK_MS);
    }
    // The button never came: the person can still press it.
    this.tell({ status: 'confirm' });
  }

  /** The game only takes what nobody wears. Answers its number now. */
  private async undress(id: string, move: ValorOrgMove): Promise<number> {
    for (let tries = 0; tries < 4; tries += 1) {
      const save = await freshValorSave(this.deps, id);
      const thing = thingToGive(save, move);
      if (!thing) break;
      if (!thing.slot) return numberOf(save, move.kind, thing.mark)!;
      if (this.run?.plan === 'cycle') throw new Error(L`${move.name} está em uso em ${this.deps.labelOf(id)}: tire da equipe no jogo e continue.`);
      this.remember(id, save);
      await this.deps.press(id, { act: 'eqRemove', h: thing.wornBy, slot: thing.slot } as ValorAction);
      await this.rest(LOOK_MS);
    }
    throw new Error(L`${this.deps.labelOf(id)}: não consegui soltar ${move.name}.`);
  }

  /** The person confirms, or cancels: what tells is where the things are, in the save of each account. A page they reload meanwhile does not write: nothing is pressed here, so it just waits. */
  private async confirmed(sides: ReadonlyArray<{ from: string; to: string; gives: ReadonlyArray<{ move: ValorOrgMove; mark: string }> }>): Promise<void> {
    const all = sides.flatMap(({ from, to, gives }) => gives.map(({ move, mark }) => ({ from, to, kind: move.kind, mark })));
    const ids = [...new Set(all.flatMap(({ from, to }) => [from, to]))];
    for (let look = 1; look * 2 * LOOK_MS <= PERSON_MS; look += 1) {
      await this.rest(2 * LOOK_MS);
      const saves = new Map<string, string>();
      for (const id of ids) {
        const text = look % FRESH_EVERY === 0 ? await freshValorSave(this.deps, id, false) : await this.deps.read(id);
        if (text) saves.set(id, text);
      }
      if (look === ACCEPT_LOOKS && this.run?.status === 'placing') this.tell({ status: 'confirm' });
      if (saves.size < ids.length) continue;
      if (all.every(({ to, kind, mark }) => numberOf(saves.get(to)!, kind, mark) !== null)) {
        for (const [id, save] of saves) this.deps.traded?.(id, save);
        return;
      }
      if (all.every(({ from, kind, mark }) => numberOf(saves.get(from)!, kind, mark) !== null)) throw new Error(L`A troca foi cancelada: tudo voltou para o dono. Parei aqui.`);
    }
    throw new Error(L`Esperei 15 minutos e a troca não foi confirmada. Ela continua aberta no jogo: confirme ou cancele, e depois continue daqui.`);
  }

  /** Who is about to leave gets out of the map team first, with another hero in the place: nothing else of the account changes. */
  private async clear(report: ValorTradeSource, batches: readonly ValorTradeBatch[]): Promise<void> {
    const leaving = batches.flatMap(({ aGives, bGives }) => [...aGives, ...bGives]).filter(({ kind }) => kind === 'hero');
    for (const { profileId, setup } of report.accounts) {
      const mine = leaving.filter(({ from }) => from === profileId);
      if (mine.length === 0) continue;
      if (this.stopping) throw new Stopped();
      this.tell({ status: 'placing', a: '', b: '' });
      await this.deps.runExclusive(profileId, async () => {
        const save = await freshValorSave(this.deps, profileId);
        const team = teamWithout(save, mine, setup);
        if (!team) return;
        this.remember(profileId, save);
        if (team.empty > 0) throw new Error(L`${this.deps.labelOf(profileId)}: não há outro herói para pôr no lugar de quem sai do time.`);
        await applyValorSetup(this.deps, profileId, team.setup);
      });
    }
  }

  /** How the account was before the round touched it: only the first time counts. */
  private remember(profileId: string, save: string): void {
    const now = this.before.has(profileId) ? null : setupOfSave(save);
    if (now) this.before.set(profileId, setupByMark(save, now));
  }

  /**
   * The round stopped: every account it touched gets back the team it had, with what is still there; a place whose
   * piece already left, or waits inside an open trade, takes the best idle one. Answers what could not be filled.
   */
  private async putBack(): Promise<string[]> {
    const bare: string[] = [];
    for (const [profileId, team] of this.before) {
      const label = this.deps.labelOf(profileId);
      try {
        await this.deps.runExclusive(profileId, async () => {
          // With the game waiting for a person, nothing is pressed.
          await assertValorReady(this.deps, profileId);
          await applyValorSetup(this.deps, profileId, setupToday(await freshValorSave(this.deps, profileId), team).setup);
          const gaps = fillGaps(await freshValorSave(this.deps, profileId));
          if (gaps) await applyValorSetup(this.deps, profileId, gaps);
        });
      } catch (error) {
        console.error('[valoridle] the team of before was not put back:', error instanceof Error ? error.message : error);
      }
      const save = await this.deps.read(profileId).catch(() => null);
      const count = save ? emptySlots(JSON.parse(save) as Record<string, unknown>).length : 0;
      if (count > 0) bare.push(L`Vagas de peça vazias em ${label}: ${count}.`);
    }
    this.before.clear();
    return bare;
  }

  /** The final team of each account, with what is already there. */
  private async dress(report: ValorTradeSource, onlyMain: boolean): Promise<void> {
    const wanted = report.accounts.filter(({ setup }) => setup);
    if (wanted.length === 0) throw new Error(L`Esta análise é de uma versão antiga e não guardou os times: analise de novo para eu montar.`);
    let missing = 0;
    for (const [i, { profileId, setup }] of wanted.entries()) {
      if (this.stopping) throw new Stopped();
      this.tell({ status: 'dressing', at: i + 1, total: wanted.length, a: profileId, b: '' });
      await this.deps.runExclusive(profileId, async () => {
        // The others only fill what the trades left empty: their own pieces were not traded this time.
        const today = setupToday(await freshValorSave(this.deps, profileId), setup!, report.moves.filter(({ from }) => from === profileId), onlyMain && i > 0);
        if (!onlyMain || i === 0) missing += today.missing;
        await applyValorSetup(this.deps, profileId, today.setup);
        // This is its team now: an error in the next account, or a missing piece, does not bring the old one back.
        this.before.delete(profileId);
      });
    }
    if (missing > 0) throw new Error(L`Montei os times com o que já chegou. Ainda faltam ${missing} peças ou heróis das trocas.`);
  }
}
