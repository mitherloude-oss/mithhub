import { fixedHeroes, type ValorFixedChoice } from '../shared/valor-fixed';
import { CYCLE_ITEM, cycleSwap, otherTeams, type ValorCycleOrder } from '../shared/valor-cycle';
import { markOf } from '../shared/valor-trade';
import { L } from '../shared/messages';
import {
  chestFull,
  chestPlan,
  extractPool,
  FUSE_OPEN_BELOW,
  fusePlan,
  fusePool,
  gamePool,
  heroesInUse,
  heroLabel,
  heroTotalXp,
  parseValorSave,
  refineLevel,
  refineRows,
  transferPlans,
  type ValorTransferPair,
  valorPlan,
  ownedOf,
  type ValorExtractTarget,
  type ValorFuseGoals,
  type ValorFuseKind,
  type ValorOpenOrder,
  type ValorOwnedId,
  valorRefineStep,
  type ValorPlan,
  type ValorPlanRequest,
  type ValorRefineTarget,
} from '../shared/valoridle-actions';
import { farmStageOf, readFarm } from '../shared/valoridle-farm';
import { valorRarityName } from '../shared/valoridle-export';
import { applyValorSetup, assertValorReady, freshValorSave } from './valor-apply';
import type { ValorEggs, ValorJobKind, ValorJobState, ValorPageState } from '../shared/valoridle-jobs';
import { setupOfSave, type ValorAction, type ValorSpend, type ValorSpent } from '../shared/valoridle-swaps';

export type RunExclusive = <T>(profileId: string, work: () => Promise<T>) => Promise<T>;

/** One thing at a time in each account; accounts never wait for each other. */
export function createExclusive(): RunExclusive {
  const tails = new Map<string, Promise<unknown>>();
  return (profileId, work) => {
    const run = (tails.get(profileId) ?? Promise.resolve()).then(work, work);
    const tail = run.catch(() => undefined);
    tails.set(profileId, tail);
    void tail.then(() => tails.get(profileId) === tail && tails.delete(profileId));
    return run;
  };
}

export interface ValorGameDeps {
  /** Save of the account open in the hub; null when it is closed or loading. */
  read: (profileId: string) => Promise<string | null>;
  press: (profileId: string, action: ValorAction) => Promise<void>;
  inspect: (profileId: string) => Promise<ValorPageState | null>;
  runExclusive: RunExclusive;
  onChange: () => void;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
  /** A hidden page may sleep and keep an old drawing: woken before its screen is read or pressed. */
  wake?: (profileId: string) => Promise<void>;
}

interface Deps extends ValorGameDeps {
  /** The only way to a click that spends: chosen, checked and pressed in one script. `go` is asked right before it leaves and throws to give up. */
  spend: (profileId: string, order: ValorSpend, go: () => void) => Promise<ValorSpent>;
  /** Items the last analysis puts on or refines. */
  keep: (profileId: string) => number[];
  /** Heroes the last analysis wants in the team. */
  keepHeroes: (profileId: string) => number[];
  /** Heroes the person fixed: never consumed, by a transfer or by combining. */
  fixed?: (profileId: string) => ValorFixedChoice | undefined;
  /** Pets the last analyses chose. */
  keepPets: (profileId: string) => string[];
  /** A look that lets a sleeping page sleep; `inspect` when not given. */
  glance?: ValorGameDeps['inspect'];
}

type Save = NonNullable<ReturnType<typeof parseValorSave>>;
type Item = Record<string, unknown>;

/** The server answers in a second, but the game itself retries for up to 45 s before giving up. */
const ANSWER_MS = 60_000;
/** The defense of the PvP is asked to the server. */
const FREE_MS = 20_000;
/** A transfer is only written with the game's own save, every 30 s. */
const TRANSFER_MS = 100_000;
const LOOK_MS = 2_000;
/** A click that changed nothing at all is tried again, this many times in total. */
const TRIES = 3;
/** The Forge did not show what was confirmed, so nothing was pressed: tried from the start this many times in a row. */
const OTHER_TRIES = 3;
/** The Forge is still working on another click: a minute. */
const BUSY_TRIES = 30;
/** The Forge ignores the button while its animation plays. */
const REFINE_REST_MS = 3_500;
const KEPT_LINES = 60;
/** "Combinar todos" of the game (VIP): how many groups of four go in one call to its server. */
const GROUPS_PER_CALL = 25;
/** From Lendário up the game takes ten groups per click. */
const GROUPS_TOP = 10;
const TOP_RARITY = 4;
/** Opening the pets of the Forge asks the server for them, and it takes no other order meanwhile. */
const PETS_LOAD_MS = 6_000;
const MAX_STEPS = 600;
/** One click opens up to 200 chests of each colour, in one call to the server per colour, and each may be asked again. */
const CHESTS_MS = 150_000;
const CHESTS_LOOK_MS = 1_000;
/** Clicks in a row that open nothing before giving up. */
const CHEST_MISSES = 2;
/** The pets come from the server, which the game asks again after 20 s when it fails. */
const EGGS_MS = 60_000;

class Stop extends Error {}

interface FusePart {
  kind: ValorFuseKind;
  /** The rarity it stops at. */
  to: number;
  keep: ReadonlySet<ValorOwnedId>;
  /** What the person confirmed, and what comes out of it. */
  allowed: Set<ValorOwnedId>;
}

const itemOf = (save: Save, id: number): Item | undefined => (save.items as Item[]).find((item) => item.id === id);
/** What the Forge wrote of the last 80 combinations: the only sure way to tell its items from a drop. */
const forgeLog = (save: Save, kind: ValorFuseKind): Item[] => (Array.isArray(save.fgLog) ? (save.fgLog as Item[]).filter((row) => row?.k === 'fu' && row.kind === kind) : []);
/** The Forge writes no log for pets: what is new, unless an egg hatched meanwhile and it is not clear which is which. */
function madePets(before: Save, after: Save, rarity: number, done: number): Array<{ id: ValorOwnedId; up: boolean }> {
  const had = new Set(ownedOf(before, 'pet').map((one) => one.id));
  const made = ownedOf(after, 'pet').filter((one) => !had.has(one.id) && (one.rarity === rarity || one.rarity === rarity + 1));
  return made.length === done ? made.map((one) => ({ id: one.id, up: one.rarity > rarity })) : [];
}
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** Forge and EXP transfer, pressed in the game after the person confirmed them, one job per account. */
export class ValorActions {
  private readonly jobs = new Map<string, ValorJobState>();
  private readonly stopping = new Set<string>();
  private readonly wait: (ms: number) => Promise<void>;
  private disposed = false;

  constructor(private readonly deps: Deps) {
    this.wait = deps.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  get snapshot(): Record<string, ValorJobState> {
    return Object.fromEntries([...this.jobs].map(([id, job]) => [id, { ...job, lines: [...job.lines] }]));
  }

  busy(profileId: string): boolean {
    const status = this.jobs.get(profileId)?.status;
    return status === 'waiting' || status === 'running';
  }

  async plan(profileId: string, request: ValorPlanRequest): Promise<ValorPlan> {
    const save = await this.deps.read(profileId);
    const page = save ? await (this.deps.glance ?? this.deps.inspect)(profileId).catch(() => null) : null;
    const plan = save ? valorPlan(save, request, new Set(this.deps.keep(profileId)), new Set(this.deps.keepHeroes(profileId)), farmStageOf(save), new Set(this.deps.keepPets(profileId)), page?.eggsLeft, fixedHeroes(parseValorSave(save) ?? {}, this.deps.fixed?.(profileId))) : null;
    if (!plan) throw new Error(L`Não achei o save: abra o ValorIdle no hub e entre na conta.`);
    return plan;
  }

  /** Why the last job of the account did not finish; null when it did. */
  errorOf(profileId: string): string | null {
    const job = this.jobs.get(profileId);
    return job && job.status !== 'done' ? (job.error ?? '') : null;
  }

  stop(profileId: string): void {
    if (this.busy(profileId)) this.stopping.add(profileId);
  }

  dispose(): void {
    this.disposed = true;
  }

  /** Refines each piece up to its level and no further, inside the cost that was on screen. */
  refine(profileId: string, targets: ValorRefineTarget[], limit: { fragments: number; gold: number }): Promise<void> {
    return this.job(profileId, 'refine', async (job) => {
      const rows = refineRows(await this.save(profileId), targets);
      job.total = rows.reduce((sum, row) => sum + row.to - row.level, 0);
      if (rows.length === 0) throw new Stop(L`Nada para refinar: as peças já estão no nível pedido ou saíram da conta.`);
      const spent = { fragments: 0, gold: 0 };
      let missed = 0;
      for (const row of rows) {
        let level = row.level;
        for (let tries = 0; level < row.to && tries < MAX_STEPS; tries += 1) {
          this.check(profileId);
          const save = await this.save(profileId);
          const item = itemOf(save, row.itemId);
          if (!item || refineLevel(item) !== level) throw new Stop(L`${row.name} mudou no meio do caminho: parei sem mexer mais.`);
          const step = valorRefineStep(row.rarity, level);
          if (num(save.frag) < step.fragments) throw new Stop(L`Faltam fragmentos para levar ${row.name} ao +${level + 1}.`);
          if (num(save.gold) < step.gold) throw new Stop(L`Falta ouro para levar ${row.name} ao +${level + 1}.`);
          if (spent.fragments + step.fragments > limit.fragments || spent.gold + step.gold > limit.gold) throw new Stop(L`Parei no limite de gasto que você confirmou.`);
          // What was spent on the piece tells that the game answered, won or lost.
          const before = num(item.rfF);
          let after: Item | null = null;
          let answer: ValorSpent = 'done';
          for (let press = 0; press < TRIES && !after; press += 1) {
            await this.ready(profileId);
            answer = await this.deps.spend(profileId, { kind: 'refine', id: row.itemId, level }, () => this.check(profileId));
            // Busy after a click of ours: the Forge is still working on that one.
            if (answer !== 'done' && !(answer === 'busy' && press > 0)) break;
            after = await this.until(profileId, ANSWER_MS, (now) => {
              const piece = itemOf(now, row.itemId);
              return piece && (num(piece.rfF) > before || refineLevel(piece) !== level) ? piece : null;
            });
          }
          if (!after && answer !== 'done') {
            missed = await this.again(answer, missed);
            continue;
          }
          missed = 0;
          if (!after) throw new Stop(L`O jogo não confirmou o refino de ${row.name}. Confira na Forja antes de tentar de novo.`);
          spent.fragments += step.fragments;
          spent.gold += step.gold;
          const reached = refineLevel(after);
          if (reached !== level + 1 && reached !== Math.max(0, level - 1)) throw new Stop(L`${row.name} mudou no meio do caminho: parei sem mexer mais.`);
          this.line(job, reached > level ? L`${row.name}: agora +${reached}` : L`${row.name}: falhou e voltou para +${reached}`);
          job.done = Math.max(0, job.done + reached - level);
          level = reached;
          this.deps.onChange();
          await this.wait(REFINE_REST_MS);
        }
      }
    });
  }

  /**
   * Destroys refined pieces nobody uses, one by one, for half of what was spent on each. Only the ones of the
   * confirmation, and each only while it is still idle and at the level it had there.
   */
  extract(profileId: string, confirmed: readonly ValorExtractTarget[]): Promise<void> {
    return this.job(profileId, 'extract', async (job) => {
      const levels = new Map(confirmed.map(({ itemId, level }) => [itemId, level]));
      const idle = (save: Save) => extractPool(save, new Set(this.deps.keep(profileId))).filter((row) => levels.get(row.itemId) === row.level);
      const rows = idle(await this.save(profileId));
      if (rows.length === 0) throw new Stop(L`Nada para extrair: as peças estão em uso ou saíram da conta.`);
      job.total = rows.length;
      let missed = 0;
      for (const { itemId, name } of rows) {
        for (;;) {
          this.check(profileId);
          const row = idle(await this.save(profileId)).find((one) => one.itemId === itemId);
          if (!row) {
            this.line(job, L`${name}: em uso ou mudou, ficou de fora`);
            break;
          }
          const answer = await this.deps.spend(profileId, { kind: 'extract', id: itemId, level: row.level, fragments: row.fragments }, () => this.check(profileId));
          missed = answer === 'done' ? 0 : await this.again(answer, missed);
          if (answer !== 'done') continue;
          if (!(await this.until(profileId, ANSWER_MS, (now) => (itemOf(now, itemId) ? null : now)))) throw new Stop(L`O jogo não confirmou a extração de ${name}. Confira na Forja antes de tentar de novo.`);
          this.line(job, L`${name} +${row.level}: voltaram ${row.fragments} fragmentos`);
          break;
        }
        job.done += 1;
        this.deps.onChange();
        await this.wait(REFINE_REST_MS);
      }
    });
  }

  /**
   * Combines 4 by 4, lowest rarity first, until what is left is of the chosen rarity. Only the items the
   * person saw in the confirmation go in, and what comes out of them; below Épico, also what drops meanwhile.
   * With VIP the game's own "Combinar todos" does a whole rarity at once, whenever it would take nothing
   * that has to stay.
   */
  fuse(profileId: string, goals: ValorFuseGoals, confirmed: readonly number[], heroes: readonly number[] = [], pets: readonly string[] = []): Promise<void> {
    return this.job(profileId, 'fuse', async (job) => {
      const parts = [this.part(profileId, 'item', goals, confirmed), this.part(profileId, 'hero', goals, heroes), this.part(profileId, 'pet', goals, pets)].filter(({ allowed }) => allowed.size > 0);
      const first = await this.save(profileId);
      job.total = parts.reduce((sum, { kind, to, keep, allowed }) => sum + fusePlan(first, to, keep, allowed, kind).fusions, 0);
      if (job.total === 0) throw new Stop(L`Não há 4 livres da mesma raridade para combinar.`);
      await this.combine(profileId, job, parts, (done) => (job.done = Math.min(job.total, job.done + done)));
      job.done = job.total;
    });
  }

  /** Opens eggs, chests or both. What stops one does not stop the other: why comes at the end. */
  open(profileId: string, order: ValorOpenOrder): Promise<void> {
    return this.job(profileId, 'chests', async (job) => {
      const steps = [...(order.open === 'chests' ? [] : [this.eggs]), ...(order.open === 'eggs' ? [] : [this.chests])];
      const reasons: string[] = [];
      for (const step of steps) {
        try {
          await step.call(this, profileId, job, order);
        } catch (error) {
          if (!(error instanceof Stop)) throw error;
          this.check(profileId);
          reasons.push(error.message);
        }
      }
      if (reasons.length > 0) throw new Stop(reasons.join(' '));
    });
  }

  /**
   * Opens every chest with the game's own button (VIP) and combines what comes out, up to the chosen rarity.
   * The game stops opening when the bag is full: combining makes room and it opens again, until no chest is left,
   * nothing else can be combined to make room, or the server of the game gives no more for now.
   */
  private async chests(profileId: string, job: ValorJobState, { open, goals, combine, items, heroes }: ValorOpenOrder): Promise<void> {
    const parts = [this.part(profileId, 'item', goals, items), this.part(profileId, 'hero', goals, heroes)].filter(({ kind }) => combine === 'both' || kind === combine);
    const first = chestPlan(await this.save(profileId), (this.deps.now ?? Date.now)());
    if (first.total === 0 && open === 'all') return;
    if (first.total === 0) throw new Stop(L`Não há baús para abrir.`);
    if (!first.vip) throw new Stop(L`Abrir todos os baús de uma vez é vantagem do VIP no jogo, e esta conta está sem.`);
    job.total = job.done + first.total;
    for (let misses = 0, said = ''; ; ) {
      await this.combine(profileId, job, parts, () => undefined);
      const save = await this.save(profileId);
      // The account keeps fighting: chests that dropped meanwhile are opened too.
      const left = chestPlan(save).total;
      job.total = job.done + left;
      this.deps.onChange();
      if (left === 0) return;
      const full = chestFull(save);
      if (full === 'item') throw new Stop(L`Mochila cheia e nada mais para combinar: ${left} baús continuam guardados. Venda itens ou aumente o espaço no jogo.`);
      if (full === 'hero') throw new Stop(L`Sem vagas de herói e nada mais para combinar: ${left} baús continuam guardados. Venda heróis, aumente as vagas no jogo ou combine os heróis também.`);
      if (misses >= CHEST_MISSES) throw new Stop(L`O jogo não abriu mais baús agora: ${left} continuam guardados. ${said}`.trim());
      said = await this.openChests(profileId);
      const after = await this.save(profileId);
      for (const part of parts) this.allowNew(part, save, after);
      const now = chestPlan(after).total;
      const opened = Math.max(0, left - now);
      misses = opened > 0 ? 0 : misses + 1;
      job.done += opened;
      if (opened > 0) this.line(job, L`Abriu ${opened} baús, faltam ${now}`);
      this.deps.onChange();
    }
  }

  /**
   * Opens the eggs, puts the stored rare ones to hatch, and combines the pets up to their rarity. The pets are
   * only combined when the eggs are over or there is no room left for another one: more of them, fewer left over.
   */
  private async eggs(profileId: string, job: ValorJobState, { open, goals, pets }: ValorOpenOrder): Promise<void> {
    const part = this.part(profileId, 'pet', goals, pets);
    const later = open === 'all' ? chestPlan(await this.save(profileId)).total : 0;
    let made = 0;
    for (let misses = 0, combined = false; ; ) {
      const eggs = await this.eggsNow(profileId);
      const left = eggs.common + eggs.ready;
      job.total = job.done + left + later;
      this.deps.onChange();
      const what = eggs.ready > 0 && eggs.room > 0 ? 'ready' : eggs.waiting > 0 ? 'waiting' : eggs.common > 0 && eggs.room > 0 ? 'common' : null;
      if (what === null) {
        if (left > 0 && combined) throw new Stop(L`Sem espaço para mais pets e nada mais para combinar: ${left} ovos continuam guardados. Escolha uma raridade maior ou solte pets no jogo.`);
        const free = fusePlan(await this.save(profileId), part.to, part.keep, part.allowed, 'pet').fusions > 0;
        if (free) await this.combine(profileId, job, [part], () => undefined);
        if (left === 0 && open === 'eggs' && made === 0 && !free) throw new Stop(L`Não há ovos para abrir.`);
        if (left === 0) return;
        combined = true;
        continue;
      }
      if (misses >= CHEST_MISSES) throw new Stop(L`O jogo não abriu mais ovos agora: ${left} continuam guardados.`);
      const before = await this.save(profileId);
      const answer = await this.deps.spend(profileId, { kind: 'eggs', what }, () => this.check(profileId));
      if (answer === 'late') throw new Stop(L`O jogo parou de responder: recarregue a conta e tente de novo.`);
      const now = await this.eggsNow(profileId);
      const done = Math.min(what === 'common' ? Number.POSITIVE_INFINITY : 1, eggs[what] - now[what]);
      misses = answer === 'done' && done > 0 ? 0 : misses + 1;
      if (misses > 0) continue;
      made += done;
      if (what === 'waiting') {
        this.line(job, L`Ovo raro foi para a incubadora`);
        continue;
      }
      combined = false;
      this.allowNew(part, before, await this.save(profileId));
      await this.closePetStage(profileId);
      job.done += done;
      this.line(job, L`Ovos abertos: ${done}, faltam ${now.common + now.ready}`);
    }
  }

  /** The Pets tab of the game, open and with nothing on the way to its server. */
  private async eggsNow(profileId: string): Promise<ValorEggs> {
    await this.deps.press(profileId, { act: 'tab', tab: 'pets' });
    for (let spent = 0; spent < EGGS_MS; spent += LOOK_MS) {
      const { eggs } = await this.ready(profileId);
      if (eggs && !eggs.busy) return eggs;
      await this.wait(LOOK_MS);
    }
    throw new Stop(L`O jogo não mostrou os pets desta conta: nenhum ovo foi aberto. Abra a aba Pets e tente de novo.`);
  }

  /** What was not there before came out of what was just opened: it may be combined. */
  private allowNew({ kind, allowed }: FusePart, before: Save, after: Save): void {
    const had = new Set(ownedOf(before, kind).map(({ id }) => id));
    for (const { id } of ownedOf(after, kind)) if (!had.has(id)) allowed.add(id);
  }

  /** One click of the game's "Abrir todos os baús", until it shows what came out. Returns what it said about the ones left. */
  private async openChests(profileId: string): Promise<string> {
    let answer: ValorSpent = 'other';
    for (let tries = 0; answer === 'other' && tries < OTHER_TRIES; tries += 1) {
      if (tries > 0) await this.wait(LOOK_MS);
      await this.ready(profileId);
      answer = await this.deps.spend(profileId, { kind: 'chests' }, () => this.check(profileId));
    }
    if (answer === 'late') throw new Stop(L`O jogo parou de responder: recarregue a conta e tente de novo.`);
    if (answer === 'other') throw new Stop(L`O jogo não mostrou o botão "Abrir todos os baús": nada foi aberto.`);
    if (answer !== 'done') return '';
    let said: string | null = null;
    for (let spent = 0; said === null && spent < CHESTS_MS; spent += CHESTS_LOOK_MS) {
      await this.wait(CHESTS_LOOK_MS);
      this.check(profileId);
      said = (await this.ready(profileId)).chests ?? null;
    }
    await this.deps.press(profileId, { act: 'closeModal' });
    return said ?? '';
  }

  private part(profileId: string, kind: ValorFuseKind, goals: ValorFuseGoals, allowed: readonly ValorOwnedId[]): FusePart {
    const keep: ValorOwnedId[] = kind === 'item' ? this.deps.keep(profileId) : kind === 'hero' ? [...this.deps.keepHeroes(profileId), ...(this.deps.fixed?.(profileId)?.on ?? [])] : this.deps.keepPets(profileId);
    return { kind, to: kind === 'pet' ? goals.pets : goals.gear, keep: new Set(keep), allowed: new Set(allowed) };
  }

  /** Everything free and allowed, lowest rarity first, until what is left is of the chosen one. `onDone` hears of each group of four. */
  private async combine(profileId: string, job: ValorJobState, parts: readonly FusePart[], onDone: (groups: number) => void): Promise<void> {
    await this.deps.press(profileId, { act: 'tab', tab: 'forja' });
    await this.deps.press(profileId, { act: 'fgTab', v: 'combinar' });
    for (const { kind, to, keep, allowed } of parts) {
      const poolOf = (save: Save, rarity: number): ValorOwnedId[] => fusePool(save, rarity, keep, kind).flatMap(({ id }) => (allowed.has(id) ? [id] : []));
      await this.deps.press(profileId, { act: 'fgKind', v: kind });
      if (kind === 'pet') await this.wait(PETS_LOAD_MS);
      let missed = 0;
      for (let rarity = 0; rarity < to; rarity += 1) {
        for (let guard = 0; guard < MAX_STEPS; guard += 1) {
          this.check(profileId);
          const save = await this.save(profileId);
          const everything = gamePool(save, rarity, kind);
          const free = new Set(rarity < FUSE_OPEN_BELOW ? fusePool(save, rarity, keep, kind).map(({ id }) => id) : poolOf(save, rarity));
          if (everything.length >= 4 && num(save.vipEnd) > (this.deps.now ?? Date.now)() && everything.every((id) => free.has(id))) {
            const answer = await this.deps.spend(profileId, { kind: 'fuse', what: kind, rarity, ids: everything, all: true }, () => this.check(profileId));
            missed = answer === 'done' ? 0 : await this.again(answer, missed);
            if (answer === 'done') for (const id of await this.fuseAll(profileId, job, save, rarity, everything, kind, onDone)) allowed.add(id);
            continue;
          }
          const four = poolOf(save, rarity).slice(0, 4);
          if (four.length < 4) break;
          const answer = await this.deps.spend(profileId, { kind: 'fuse', what: kind, rarity, ids: four, all: false }, () => this.check(profileId));
          missed = answer === 'done' ? 0 : await this.again(answer, missed);
          if (answer !== 'done') continue;
          const had = new Set(ownedOf(save, kind).map((one) => one.id));
          const after = await this.until(profileId, ANSWER_MS, (now) => (four.every((id) => !ownedOf(now, kind).some((one) => one.id === id)) ? now : null));
          if (!after) throw new Stop(L`O jogo não confirmou a combinação. Confira na Forja antes de tentar de novo.`);
          // Nothing else of the Forge's two possible rarities is new in these seconds.
          const made = ownedOf(after, kind).filter((one) => !had.has(one.id) && (one.rarity === rarity || one.rarity === rarity + 1));
          if (made.length === 1) allowed.add(made[0].id);
          if (kind === 'pet') await this.closePetStage(profileId);
          onDone(1);
          for (const one of made.filter((each) => each.rarity > rarity)) this.line(job, L`Subiu: ${one.name} (${valorRarityName(one.rarity)})`);
          this.deps.onChange();
        }
      }
    }
  }

  /** After one click of the game's "Combinar todos": returns what came out of it. */
  private async fuseAll(profileId: string, job: ValorJobState, save: Save, rarity: number, pool: readonly ValorOwnedId[], kind: ValorFuseKind, onDone: (groups: number) => void): Promise<ValorOwnedId[]> {
    const groups = Math.min(Math.floor(pool.length / 4), rarity >= TOP_RARITY ? GROUPS_TOP : kind === 'pet' ? GROUPS_PER_CALL : Number.POSITIVE_INFINITY);
    const logged = new Set(forgeLog(save, kind).map((row) => num(row.id)));
    const gone = (now: Save): number => {
      const left = new Set(ownedOf(now, kind).map((one) => one.id));
      return pool.filter((id) => !left.has(id)).length;
    };
    // The game may take only part of them: the next round goes on from there.
    const limit = ANSWER_MS * Math.ceil(groups / GROUPS_PER_CALL);
    const after = (await this.until(profileId, limit, (now) => (gone(now) >= groups * 4 ? now : null))) ?? (await this.save(profileId));
    const done = Math.floor(gone(after) / 4);
    if (done === 0) throw new Stop(L`O jogo não confirmou a combinação. Confira na Forja antes de tentar de novo.`);
    await this.deps.press(profileId, { act: 'fgAllSkip' });
    const made = kind === 'pet' ? madePets(save, after, rarity, done) : forgeLog(after, kind).filter((row) => num(row.r) === rarity && !logged.has(num(row.id))).map((row) => ({ id: num(row.id), up: Boolean(row.up) }));
    const up = made.filter((row) => row.up).length;
    onDone(done);
    this.line(job, L`${valorRarityName(rarity)}: combinou ${done} de uma vez · viraram ${valorRarityName(rarity + 1)}: ${up}`);
    this.deps.onChange();
    return made.map((row) => row.id);
  }

  /** The animation of a pet stays on the screen until two touches: one shows the pet, the other leaves. */
  private async closePetStage(profileId: string): Promise<void> {
    await this.deps.press(profileId, { act: 'petStage' });
    await this.wait(1_000);
    await this.deps.press(profileId, { act: 'petStage' });
  }

  /** Consumes exactly the hero whose name the person confirmed. */
  transfer(profileId: string, pair: ValorTransferPair & { fromLabel: string }): Promise<void> {
    return this.job(profileId, 'transfer', async (job) => {
      job.total = 1;
      await this.pass(job, profileId, pair, new Set(this.deps.keepHeroes(profileId)));
      job.done = 1;
    });
  }

  /**
   * One round of the cycle, approved whole by the person: each support leaves the place to the equal one, that gets its
   * pieces, pet and abilities, and only then gives its EXP. It stops at the first thing out of place, and until the
   * transfer is pressed the team goes back to how it was. Answers how many were spent.
   */
  async cycle(profileId: string, order: ValorCycleOrder): Promise<number> {
    let done = 0;
    await this.job(profileId, 'cycle', async (job) => {
      job.total = order.steps.length;
      for (const step of order.steps) {
        this.check(profileId);
        const save = await this.save(profileId);
        const heroes = save.heroes as Item[];
        // One that came by trade has a new number here.
        const mate = step.mateId ? heroes.find((one) => one.id === step.mateId) : heroes.find((one) => step.mateMark !== '' && markOf(one) === step.mateMark);
        const from = heroes.find((one) => one.id === step.fromHeroId);
        const named = (hero: Item | undefined, label: string): boolean => hero !== undefined && heroLabel(hero).replace(/\d+$/, '') === label.replace(/\d+$/, '');
        if (!named(from, step.fromLabel) || !mate || (step.mateId > 0 && !named(mate, step.mateLabel))) throw new Stop(L`A conta mudou desde a confirmação. Parei antes de mexer em ${step.fromLabel}.`);
        if (num((save.cons as Item | undefined)?.[CYCLE_ITEM]) < 1) throw new Stop(L`Falta a Transferência de EXP de 30%: compre na Loja do jogo, com ouro, e continue.`);
        if (fixedHeroes(save, this.deps.fixed?.(profileId)).has(step.fromHeroId)) throw new Stop(transferBlocked('fixed', step.fromLabel));
        if (from!.lk) throw new Stop(transferBlocked('locked', step.fromLabel));
        const { leave, stuck } = otherTeams(save, step.fromHeroId);
        // Into a team since the confirmation, or on an expedition: the person did not see it there.
        if (stuck || from!.ex || leave.some((team) => !step.leave.includes(team))) throw new Stop(transferBlocked('in-use', step.fromLabel));
        const party = Array.isArray(save.party) ? (save.party as number[]) : [];
        // The EXP is for the one who fights; and the new one takes a place in ITS team.
        if (!party.includes(order.dpsId)) throw new Stop(L`O time mudou desde a análise: analise de novo. Nada foi gasto.`);
        const setup = cycleSwap(save, step.fromHeroId, num(mate.id));
        if (!setup) throw new Stop(L`A conta mudou desde a confirmação. Parei antes de mexer em ${step.fromLabel}.`);
        let [sent, freed] = [false, false];
        try {
          await applyValorSetup({ ...this.deps, wait: (ms) => this.wait(ms) }, profileId, setup);
          this.line(job, L`${heroLabel(mate)} entrou no lugar de ${step.fromLabel}, com as peças e o pet.`);
          this.check(profileId);
          if (leave.length > 0) {
            // The game's own "Tirar de todas as equipes": it is already out of the map team, so no place there gets empty.
            freed = true;
            await this.deps.press(profileId, { act: 'heroFree', id: step.fromHeroId });
            const out = await this.until(profileId, FREE_MS, (now) => (heroesInUse(now).has(step.fromHeroId) ? null : now));
            if (!out) throw new Stop(L`${step.fromLabel} está em outra equipe e o jogo não o tirou de lá. Ninguém foi consumido.`);
            this.check(profileId);
          }
          await this.pass(job, profileId, { fromHeroId: step.fromHeroId, toHeroId: order.dpsId, percent: 30, fromLabel: step.fromLabel }, new Set(), (pressed) => (sent = pressed));
        } catch (error) {
          // Already pressed: that hero may be gone, and the new one is dressed in its place.
          if (sent) throw error;
          throw new Stop([error instanceof Error ? error.message : String(error), await this.undo(profileId, save, step.fromHeroId, num(mate.id), step.fromLabel, freed)].join(' '));
        }
        job.done += 1;
        done += 1;
        this.deps.onChange();
      }
    });
    return done;
  }

  /** The two heroes of a step as they were before it, heard even after "Parar". Answers what to tell the person. */
  private async undo(profileId: string, save: Save, fromId: number, mateId: number, label: string, freed: boolean): Promise<string> {
    const all = setupOfSave(JSON.stringify(save));
    try {
      if (all) await applyValorSetup(this.deps, profileId, { party: all.party, heroes: { [fromId]: all.heroes[fromId], [mateId]: all.heroes[mateId] } }, { strict: true });
      return freed ? L`O time do mapa voltou a ser como era. Confira o PvP, a Torre e o Boss da Guild.` : L`O time voltou a ser como era.`;
    } catch {
      return L`${label} pode ter ficado fora do time ou sem as peças: confira no jogo.`;
    }
  }

  /** One transfer, from the check to the save that shows it. */
  private async pass(job: ValorJobState, profileId: string, pair: ValorTransferPair & { fromLabel: string }, wanted: ReadonlySet<number>, onSent?: (pressed: boolean) => void): Promise<void> {
    const save = await this.save(profileId);
    const [plan] = transferPlans(save, [pair], wanted, fixedHeroes(save, this.deps.fixed?.(profileId)));
    if (plan.blocked) throw new Stop(transferBlocked(plan.blocked, plan.fromLabel));
    // The level may have gone up since the confirmation; the hero must be the same one.
    if (plan.fromLabel.replace(/\d+$/, '') !== pair.fromLabel.replace(/\d+$/, '')) throw new Stop(L`O herói mudou desde a confirmação: nada foi consumido.`);
    // One that came in a trade has a new number here: the plan found it by the mark.
    const hero = (from: Save, id: number): Item | undefined => (from.heroes as Item[]).find((one) => one.id === id);
    const had = num((save.cons as Item)[plan.kind]);
    const gained = heroTotalXp(hero(save, plan.toHeroId) ?? {}) + plan.experience * 0.98;
    const answer = await this.deps.spend(profileId, { kind: 'transfer', from: plan.fromHeroId, to: plan.toHeroId, item: plan.kind }, () => {
      this.check(profileId);
      onSent?.(true);
    });
    if (answer !== 'done') onSent?.(false);
    if (answer !== 'done') throw new Stop(L`O jogo não estava pronto: nada foi consumido. Tente de novo.`);
    const ok = (now: Save): boolean => !hero(now, plan.fromHeroId) && num((now.cons as Item)[plan.kind]) < had && heroTotalXp(hero(now, plan.toHeroId) ?? {}) >= gained;
    const after = await this.until(profileId, TRANSFER_MS, (now) => (ok(now) ? now : null));
    if (!after) throw new Stop(L`O jogo não confirmou a transferência. Confira os heróis no jogo antes de tentar de novo.`);
    this.line(job, L`${plan.fromLabel} foi consumido. ${plan.toLabel.replace(/ Nv \d+$/, '')} foi do nível ${plan.levelNow} para o ${num(hero(after, plan.toHeroId)?.lv)}.`);
  }

  private async job(profileId: string, kind: ValorJobKind, work: (job: ValorJobState) => Promise<void>): Promise<void> {
    if (this.busy(profileId)) throw new Error(L`Esta conta já está com uma ação em andamento.`);
    const job: ValorJobState = { kind, status: 'waiting', done: 0, total: 0, lines: [], error: null };
    this.jobs.set(profileId, job);
    this.stopping.delete(profileId);
    this.deps.onChange();
    const turn = this.deps.runExclusive(profileId, async () => {
      let tab = '';
      try {
        tab = (await this.ready(profileId)).tab;
        job.status = 'running';
        this.deps.onChange();
        await work(job);
        job.status = 'done';
      } catch (error) {
        job.status = 'stopped';
        job.error = error instanceof Error ? error.message : String(error);
        if (!(error instanceof Stop)) console.error('[valoridle] job stopped:', job.error);
      } finally {
        this.stopping.delete(profileId);
        if (tab && job.status !== 'waiting') await this.deps.press(profileId, { act: 'tab', tab }).catch(() => undefined);
        if (!this.disposed) this.deps.onChange();
      }
    });
    // The lock may refuse instead of queueing: the account says so and stays free.
    await turn.catch((error: unknown) => {
      Object.assign(job, { status: 'stopped', error: error instanceof Error ? error.message : String(error) });
      this.deps.onChange();
    });
  }

  private check(profileId: string): void {
    if (this.disposed || this.stopping.has(profileId)) throw new Stop(L`Parado por você.`);
  }

  /** Nothing was pressed: a moment later the save is read again and it is tried from the start, a few times. */
  private async again(answer: ValorSpent, missed: number): Promise<number> {
    if (answer === 'late') throw new Stop(L`O jogo parou de responder: recarregue a conta e tente de novo.`);
    if (missed + 1 >= (answer === 'busy' ? BUSY_TRIES : OTHER_TRIES)) throw new Stop(L`A Forja não mostrou o que você confirmou: parei sem gastar mais nada. Não mexa na Forja desta conta enquanto o hub trabalha.`);
    await this.wait(LOOK_MS);
    return missed + 1;
  }

  /** Awake, and nobody asked for by the game. "Parar" is heard while it waits for a fight to end, and after. */
  private async ready(profileId: string): Promise<ValorPageState> {
    await this.deps.wake?.(profileId).catch(() => undefined);
    const page = await assertValorReady(this.deps, profileId, () => this.check(profileId));
    this.check(profileId);
    return page;
  }

  private async save(profileId: string): Promise<Save> {
    await this.ready(profileId);
    const save = parseValorSave(await freshValorSave(this.deps, profileId));
    if (!save) throw new Stop(L`Não achei o save: abra o ValorIdle no hub e entre na conta.`);
    return save;
  }

  private async until<T>(profileId: string, limit: number, look: (save: Save) => T | null): Promise<T | null> {
    for (let spent = 0; spent < limit; spent += LOOK_MS) {
      await this.wait(LOOK_MS);
      this.check(profileId);
      // Nothing is pressed, not even for a fresh save, while the game asks for a person.
      await this.ready(profileId);
      const save = parseValorSave(await freshValorSave(this.deps, profileId));
      const found = save && look(save);
      if (found) return found;
    }
    return null;
  }

  private line(job: ValorJobState, text: string): void {
    job.lines = [...job.lines, text].slice(-KEPT_LINES);
  }
}

function transferBlocked(reason: NonNullable<ReturnType<typeof transferPlans>[number]['blocked']>, name: string): string {
  switch (reason) {
    case 'locked':
      return L`${name} está com cadeado no jogo: nada foi consumido.`;
    case 'in-use':
      return L`${name} ainda está em uma equipe (mapa, PvP, Torre, guild ou expedição). Tire antes de transferir.`;
    case 'equipped':
      return L`${name} está com itens equipados. Tire os itens antes de transferir.`;
    case 'wanted':
      return L`${name} está no time que a análise recomendou: nada foi consumido.`;
    case 'fixed':
      return L`${name} está marcado como fixo: nada foi consumido.`;
    case 'no-item':
      return L`A conta não tem Transferência de EXP. O hub não compra.`;
    case 'divine':
      return L`O jogo não deixa consumir heróis Celestiais e Divinos.`;
    default:
      return L`Um dos heróis não está mais na conta: nada foi consumido.`;
  }
}

/** A new team fights once before the game tells its Power; a boss stage takes up to 2 minutes. */
const FIRST_FIGHT_MS = 5 * 60_000;
const FIRST_FIGHT_LOOK_MS = 5_000;

/**
 * "Aplicar tudo e farmar": swaps, then refine, then the best boss with a chest. Each step starts only after
 * the game confirmed the one before; the first that fails ends it, and says why.
 */
export async function applyRefineAndFarm(
  steps: {
    apply: () => Promise<{ status: string; error: string | null }>;
    refine: (() => Promise<string | null>) | null;
    read: () => Promise<string | null>;
    goTo: (stage: number) => Promise<void>;
    wait?: (ms: number) => Promise<void>;
  },
): Promise<void> {
  const wait = steps.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const save = async (): Promise<string> => (await steps.read()) ?? '';
  const applied = await steps.apply();
  if (applied.status !== 'done') throw new Error(applied.error ?? L`As trocas não terminaram: parei antes do refino.`);
  const failed = steps.refine ? await steps.refine() : null;
  if (failed !== null) throw new Error(L`Trocas feitas. O refino parou e não mudei de fase: ${failed}`);
  const stage = farmStageOf(await save());
  if (stage === null) return;
  await steps.goTo(stage);
  // The team is stronger now: after one fight the game knows how much, and the chest of this boss may be over.
  const before = readFarm(await save())?.runs[stage]?.at ?? 0;
  for (let spent = 0; spent < FIRST_FIGHT_MS; spent += FIRST_FIGHT_LOOK_MS) {
    await wait(FIRST_FIGHT_LOOK_MS);
    const text = await save();
    const now = readFarm(text);
    if (!now || now.stage !== stage || now.advancing) return;
    if ((now.runs[stage]?.at ?? 0) <= before) continue;
    const better = farmStageOf(text);
    if (better !== null && better !== stage) await steps.goTo(better);
    return;
  }
}
