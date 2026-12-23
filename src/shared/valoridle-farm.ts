/**
 * Automatic farm of ValorIdle, decided from the save alone: no clock, page or file in here.
 *
 * What the game does by itself (campPlan, 09m0_stcore.js): with "Avançar sozinho" on, a win moves the
 * team one stage up and a defeat takes it one stage down to win three times and then try the frontier
 * again, forever. With it off the team repeats the same stage, won or lost. So going forward is the
 * game's own switch; what the hub adds is going to the boss with a chest that gives the most experience
 * at the first defeat, instead of the stage before, and coming back for another try.
 */
import { L } from './messages';
import { parseValorSave, refineLevel } from './valoridle-actions';
import { VALOR_RULES as R } from './valoridle-rules-data';

const MIN = 60_000;
/** The first tries with the same team only wait a little; after this many, the team has to grow. */
export const FARM_QUICK_TRIES = 3;
/** The game finishes the fights it already prepared (up to 90 s) before a new stage starts. */
const CONFIRM_MS = 3 * MIN;
const COMMAND_TRIES = 3;
const REFUSED_PAUSE_MS = 15 * MIN;
/** The person chose another stage: theirs is respected this long. */
export const FARM_HANDS_OFF_MS = 10 * MIN;
/** Going forward without passing a stage nor losing at the frontier for this long is stuck too. */
const NO_PROGRESS_MS = 45 * MIN;
/** A stage is kept at least this long, unless it turned out wrong. */
const STAY_MS = 20 * MIN;
/** Another stage has to promise this much more to be worth the move. */
const BETTER = 1.1;
const MEASURE_FIGHTS = 3;
const MEASURE_RESET = 20;
const HARD_FIGHTS = 4;
const HARD_WINS = 0.6;
/** A measure is of the team of that time: past this difference of Power it no longer counts. */
const SAME_POWER = 0.15;
const HARD_RETRY = 1.1;
/** With the 15-minute wait of the golden chest, this long without one means the stage gives none. */
const DRY_PLAY_S = 60 * 60;
const DRY_WINS = 15;
const RETRY_WAIT_MS = 10 * MIN;
const RETRY_WAIT_MAX_MS = 3 * 60 * MIN;
/** The fights have luck in them: even with the same team the boss is tried again after this. */
const RETRY_ANYWAY_MS = 6 * 60 * MIN;
const RETRY_CHANGED_MS = 2 * MIN;
const BIG_JUMP = 1.1;
/** The boss chest drops only while the team's Power is at most this many times the recommended. */
export const BOSS_WORTHY = 2;
const LAST_STAGE = R.bossPower.length * 10 - 1;

/** `xpFrontMul`: whole within 30 stages of the frontier, down to 30% at 150. */
export function xpFrontShare(stage: number, frontier: number): number {
  const behind = Math.max(0, frontier - stage);
  return behind <= 30 ? 1 : Math.max(0.3, 1 - (0.7 * (behind - 30)) / 120);
}

export const isBossStage = (stage: number): boolean => stage % 10 === 9;
/** Recommended Power of a boss stage. */
export const bossPower = (stage: number): number => R.bossPower[Math.floor(stage / 10)] ?? Number.POSITIVE_INFINITY;
export const bossGivesChest = (stage: number, power: number): boolean => power <= BOSS_WORTHY * bossPower(stage);

export interface FarmRun {
  /** Seconds fighting there. */
  t: number;
  w: number;
  l: number;
  /** Power of the team at the end of the last fight there. */
  p: number;
  at: number;
}

export interface FarmRead {
  frontier: number;
  stage: number;
  advancing: boolean;
  /** Seconds the account has played; the chest waits are counted in it. */
  play: number;
  /** Average level of the team, rounded down. */
  level: number;
  /** 0 until the game notes the first fight. */
  power: number;
  /** Changes whenever heroes, pieces, refine, skills or pets of the team change. */
  setup: string;
  runs: Record<number, FarmRun>;
  /** Moves each time a golden or red chest drops. */
  chestMark: number;
  asleep: boolean;
  /** Chest bosses the simulator fought with a team of this Power. */
  simulated?: FarmHint | null;
}

export interface FarmHint {
  power: number;
  rows: ReadonlyArray<{ stage: number; seconds: number; wins: number }>;
}

/** What the screen shows about the farm of one account. */
export interface ValorFarmState {
  status: 'running' | 'waiting' | 'stopped';
  text: string;
  detail: string;
  /** The person moved the team: "continue now" ends the wait. */
  paused: boolean;
  /** Last changes, newest first. */
  log: Array<{ at: number; text: string }>;
}

const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {});

export function readFarm(saveText: string): FarmRead | null {
  const save = parseValorSave(saveText);
  if (!save) return null;
  const prog = dict(save.prog);
  const heroes = new Map((save.heroes as unknown[]).map(dict).map((hero) => [hero.id, hero]));
  const refined = new Map((save.items as unknown[]).map(dict).map((item) => [item.id, refineLevel(item)]));
  const team = (save.party as unknown[]).map((id) => heroes.get(id)).filter((hero): hero is Dict => Boolean(hero));
  if (team.length === 0 || !Number.isSafeInteger(prog.max) || !Number.isSafeInteger(prog.cur)) return null;
  const runs: Record<number, FarmRun> = {};
  let power = 0;
  let latest = 0;
  for (const [key, value] of Object.entries(dict(save.rend))) {
    const row = dict(value);
    const run = { t: num(row.t), w: num(row.w), l: num(row.l), p: num(row.p), at: num(row.at) };
    runs[Number(key)] = run;
    if (run.p > 0 && run.at >= latest) [power, latest] = [run.p, run.at];
  }
  const cooldowns = dict(save.cd);
  const worn = (hero: Dict): unknown[] => Object.entries(dict(hero.eq)).sort(([a], [b]) => a.localeCompare(b)).map(([, id]) => [id, refined.get(id) ?? 0]);
  return {
    frontier: prog.max as number,
    stage: prog.cur as number,
    advancing: prog.auto === true,
    play: num(save.play),
    level: Math.floor(team.reduce((sum, hero) => sum + num(hero.lv), 0) / team.length),
    power,
    setup: JSON.stringify(team.map((hero) => [hero.id, hero.ab ?? null, hero.pt ?? '', worn(hero)]).sort((a, b) => num(a[0]) - num(b[0]))),
    runs,
    chestMark: num(cooldowns.dourado) + num(cooldowns.vermelho),
    asleep: Boolean(save.sleep),
  };
}

interface Measure {
  seconds: number;
  wins: number;
  power: number;
}

interface Block {
  stage: number;
  level: number;
  power: number;
  setup: string;
  /** Times the hub already gave up on this boss with the same setup. */
  tries: number;
  at: number;
}

export interface FarmMemory {
  /** null: not decided yet, or the person moved the team. */
  phase: 'push' | 'farm' | null;
  /** Stage to farm while the frontier is closed. */
  stage: number | null;
  since: number;
  /** Change of stage asked of the game and not confirmed by the save yet. */
  command: { stage: number | null; from: number; at: number; tries: number } | null;
  pause: { until: number; why: 'person' | 'refused' } | null;
  block: Block | null;
  /** Counters of the save when the current phase or measure began. */
  base: { stage: number; t: number; w: number; l: number } | null;
  chest: { mark: number; play: number; wins: number } | null;
  measures: Record<number, Measure>;
  /** Boss stages the team keeps losing: Power it had then. */
  hard: Record<number, number>;
  /** Boss stages that stopped giving the chest. */
  dry: Record<number, true>;
}

export const newFarmMemory = (now: number): FarmMemory => ({ phase: null, stage: null, since: now, command: null, pause: null, block: null, base: null, chest: null, measures: {}, hard: {}, dry: {} });

/** Past this, where the team was is no longer trusted after a restart: the person may have moved it meanwhile. */
export const FARM_KEPT_PHASE_MS = 10 * MIN;

/** What goes to the disk: a pause or a change still waiting belongs to the hub that wrote it, never to the next one. */
export const farmMemoryToKeep = (memory: FarmMemory, now: number): { at: number; memory: FarmMemory } => ({ at: now, memory: { ...memory, pause: null, command: null } });

const isNum = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const numbers = <K extends string>(value: unknown, keys: readonly K[]): Record<K, number> | null => {
  const row = dict(value);
  return keys.every((key) => isNum(row[key])) ? (Object.fromEntries(keys.map((key) => [key, row[key]])) as Record<K, number>) : null;
};
const byStage = <T>(value: unknown, pick: (row: unknown) => T | null): Record<number, T> => {
  const out: Record<number, T> = {};
  for (const [key, row] of Object.entries(dict(value))) {
    const picked = pick(row);
    if (Number.isSafeInteger(Number(key)) && picked !== null) out[Number(key)] = picked;
  }
  return out;
};

/**
 * The memory a past run of the hub kept, as `farmMemoryToKeep` wrote it; null when it is not one. Measures,
 * hard and dry bosses and the block come back (each still judged by the Power of today). Where the team
 * was comes back only if it was written in the last minutes.
 */
export function restoreFarmMemory(raw: unknown, now: number): FarmMemory | null {
  const kept = dict(raw);
  const saved = dict(kept.memory);
  if (!isNum(kept.at) || !('measures' in saved)) return null;
  const blockRow = dict(saved.block);
  const blockNums = numbers(saved.block, ['stage', 'level', 'power', 'tries', 'at'] as const);
  const memory: FarmMemory = {
    ...newFarmMemory(now),
    phase: saved.phase === 'push' || saved.phase === 'farm' ? saved.phase : null,
    stage: isNum(saved.stage) ? saved.stage : null,
    since: isNum(saved.since) ? saved.since : now,
    block: blockNums && typeof blockRow.setup === 'string' ? { ...blockNums, setup: blockRow.setup } : null,
    base: numbers(saved.base, ['stage', 't', 'w', 'l'] as const),
    chest: numbers(saved.chest, ['mark', 'play', 'wins'] as const),
    measures: byStage(saved.measures, (row) => numbers(row, ['seconds', 'wins', 'power'] as const)),
    hard: byStage(saved.hard, (row) => (isNum(row) ? row : null)),
    dry: byStage(saved.dry, (row) => (row === true ? (true as const) : null)),
  };
  if (memory.phase === 'farm' && memory.stage === null) memory.phase = null;
  if (now - kept.at > FARM_KEPT_PHASE_MS || now < kept.at) Object.assign(memory, { phase: null, stage: null, base: null, chest: null, since: now });
  return memory;
}

export interface FarmDecision {
  /** What to press: nothing, "go to stage X and stay", or "go to the frontier and advance alone". */
  action: { kind: 'stay' } | { kind: 'stage'; stage: number } | { kind: 'advance' };
  memory: FarmMemory;
  /** One line about now. */
  text: string;
  /** What it is waiting for, when there is something. */
  detail: string;
  /** Set when something changed, for the short history. */
  event: string | null;
}

const NO_RUN: FarmRun = { t: 0, w: 0, l: 0, p: 0, at: 0 };
const fightsOf = (run: FarmRun): number => run.w + run.l;
export const samePower = (a: number, b: number): boolean => a > 0 && b > 0 && Math.abs(a / b - 1) <= SAME_POWER;

/** What is known of a stage with a team like today's: the hub's own measure, the simulator's, then the game's. */
function measured(read: FarmRead, memory: FarmMemory, stage: number): Measure | null {
  const own = memory.measures[stage];
  if (own && samePower(own.power, read.power)) return own;
  const fought = read.simulated && samePower(read.simulated.power, read.power) ? read.simulated.rows.find((row) => row.stage === stage) : undefined;
  if (fought && fought.seconds > 0) return { seconds: fought.seconds, wins: fought.wins, power: read.power };
  const run = read.runs[stage];
  return run && fightsOf(run) >= 2 && samePower(run.p, read.power) ? { seconds: run.t / fightsOf(run), wins: run.w / fightsOf(run), power: run.p } : null;
}

/** Seconds that do not depend on strength: walking between waves. */
const WALK_S = 12;
/** Seconds of killing when the recommended Power equals the team's; simulated teams gave 60 to 90. */
const KILL_S = 75;

/**
 * Experience per minute a boss stage should give, for comparing stages only (boosts left out, they
 * are the same everywhere). Time measured there wins; without it, time grows with the recommended
 * Power, at the pace of the nearest stage already measured.
 */
export function farmValue(read: FarmRead, memory: FarmMemory, stage: number): number {
  const known = measured(read, memory, stage);
  let seconds = known?.seconds ?? 0;
  if (!known) {
    const power = Math.max(1, read.power);
    let pace = KILL_S;
    let distance = Number.POSITIVE_INFINITY;
    for (const key of [...Object.keys(memory.measures), ...Object.keys(read.runs)]) {
      const other = Number(key);
      const row = isBossStage(other) ? measured(read, memory, other) : null;
      if (!row || Math.abs(other - stage) >= distance) continue;
      distance = Math.abs(other - stage);
      pace = Math.max(20, ((row.seconds - WALK_S) * power) / bossPower(other));
    }
    seconds = WALK_S + (pace * bossPower(stage)) / power;
  }
  // Each win is worth the same 80-odd monsters; only the stage changes how much each one gives.
  const experience = 2 * (1 + 0.06 * stage) * 83 * xpFrontShare(stage, read.frontier);
  return (experience * (known?.wins ?? 1) * 60) / Math.max(5, seconds);
}

/**
 * Where to stay: among the beaten bosses whose chest still drops, the one with most experience. Null when
 * there is none: no other stage is worth staying in, so the game just keeps advancing by itself.
 */
export function chooseFarmStage(read: FarmRead, memory: FarmMemory): number | null {
  const bosses: number[] = [];
  for (let stage = 9; stage < read.frontier; stage += 10) bosses.push(stage);
  if (read.frontier >= LAST_STAGE && (read.runs[LAST_STAGE]?.w ?? 0) > 0) bosses.push(LAST_STAGE);
  const beatable = bosses.filter((stage) => !(memory.hard[stage] > 0 && read.power < memory.hard[stage] * HARD_RETRY));
  // With a simulation of today's team, a stage nobody measured is only a guess, and the guess counts every fight as
  // won: it sent MITH_3 (19/12) to bosses it loses. Then only stages measured or simulated, and won often enough.
  const simulatedNow = !!read.simulated && samePower(read.simulated.power, read.power);
  const known = (stage: number): boolean => {
    if (!simulatedNow) return true;
    const row = measured(read, memory, stage);
    return row !== null && row.wins >= HARD_WINS;
  };
  const giving = beatable.filter((stage) => bossGivesChest(stage, read.power) && !memory.dry[stage] && known(stage));
  return giving.reduce<number | null>((best, stage) => (best === null || farmValue(read, memory, stage) > farmValue(read, memory, best) ? stage : best), null);
}

/** The same choice for a save, without what the farm learned by itself. */
export function farmStageOf(saveText: string): number | null {
  const read = readFarm(saveText);
  return read && chooseFarmStage(read, newFarmMemory(0));
}

/** Failures past the quick tries: only these make the farm ask for a stronger team. */
const failures = (block: Block): number => Math.max(1, block.tries - FARM_QUICK_TRIES + 1);
const retryLevel = (block: Block): number => block.level + Math.min(failures(block), 5);
const retryPower = (block: Block): number => Math.ceil(block.power * (1 + 0.03 * Math.min(failures(block), 4)));
const retryWait = (block: Block): number => (block.tries < FARM_QUICK_TRIES ? RETRY_WAIT_MS * block.tries : Math.min(RETRY_WAIT_MAX_MS, RETRY_WAIT_MS * 2 ** (failures(block) - 1)));

/** Is the team different enough from the one that got stuck? The wait doubles with each failure. */
export function canRetry(read: FarmRead, block: Block, now: number): 'setup' | 'stronger' | 'anyway' | null {
  if (block.stage >= LAST_STAGE && (read.runs[LAST_STAGE]?.w ?? 0) > 0) return null;
  const waited = now - block.at;
  if (read.setup !== block.setup && waited >= RETRY_CHANGED_MS) return 'setup';
  if (block.power > 0 && read.power >= block.power * BIG_JUMP && waited >= RETRY_CHANGED_MS) return 'stronger';
  if (waited >= retryWait(block) && block.tries < FARM_QUICK_TRIES) return 'anyway';
  if (waited >= retryWait(block) && (read.level >= retryLevel(block) || (block.power > 0 && read.power >= retryPower(block)))) return 'stronger';
  return waited >= RETRY_ANYWAY_MS ? 'anyway' : null;
}

const stageText = (stage: number): string => (isBossStage(stage) ? L`chefe ${stage}` : L`fase ${stage}`);
const farmText = (stage: number): string => L`Farmando fase ${stage} (chefe, baú dourado)`;
function waitText(block: Block | null): string {
  if (!block) return '';
  if (block.tries < FARM_QUICK_TRIES) return L`Perdeu do ${stageText(block.stage)} (${block.tries} de ${FARM_QUICK_TRIES}). Farma aqui e tenta de novo em ${Math.round(retryWait(block) / MIN)} min.`;
  return block.power > 0
    ? L`Travado no ${stageText(block.stage)}: tenta de novo no nível médio ${retryLevel(block)}, com Poder ${retryPower(block)} ou se o time mudar.`
    : L`Travado no ${stageText(block.stage)}: tenta de novo no nível médio ${retryLevel(block)} ou se o time mudar.`;
}

export function decideFarm(read: FarmRead, before: FarmMemory, now: number): FarmDecision {
  const memory: FarmMemory = { ...before, measures: { ...before.measures }, hard: { ...before.hard }, dry: { ...before.dry } };
  const stay = (text: string, detail = '', event: string | null = null): FarmDecision => ({ action: { kind: 'stay' }, memory, text, detail, event });
  const previous = memory.block;
  const counters = (stage: number): NonNullable<FarmMemory['base']> => {
    const { t, w, l } = read.runs[stage] ?? NO_RUN;
    return { stage, t, w, l };
  };
  const push = (event: string): FarmDecision => {
    Object.assign(memory, { phase: 'push', stage: null, since: now, base: counters(read.frontier), chest: null, command: read.advancing ? null : { stage: null, from: read.stage, at: now, tries: 1 } });
    return { action: { kind: read.advancing ? 'stay' : 'advance' }, memory, text: L`Tentando o ${stageText(read.frontier)}`, detail: '', event };
  };
  const farm = (stage: number | null, event: string): FarmDecision => {
    if (stage === null) {
      const decision = push(event);
      // Said once for each boss, not at every round of defeats.
      if (previous?.stage === read.frontier) decision.event = null;
      return { ...decision, detail: L`Nenhum chefe com baú serve para o time de hoje: o jogo segue avançando sozinho.` };
    }
    const there = !read.advancing && read.stage === stage;
    Object.assign(memory, { phase: 'farm', stage, since: now, base: counters(stage), chest: null, command: there ? null : { stage, from: read.stage, at: now, tries: 1 } });
    return { action: there ? { kind: 'stay' } : { kind: 'stage', stage }, memory, text: farmText(stage), detail: waitText(memory.block), event };
  };

  if (read.asleep) return stay(L`O jogo está no modo soneca: espero ele acordar.`);
  if (memory.pause && now < memory.pause.until) {
    return stay(memory.pause.why === 'person' ? L`Parado: você trocou a fase no jogo. Volto sozinho em alguns minutos.` : L`O jogo não aceitou a troca de fase. Tento de novo em alguns minutos.`);
  }
  memory.pause = null;

  const person = (): FarmDecision => {
    Object.assign(memory, { phase: null, stage: null, command: null, pause: { until: now + FARM_HANDS_OFF_MS, why: 'person' } });
    const text = L`Parado: você trocou a fase no jogo. Volto sozinho em alguns minutos.`;
    return stay(text, '', text);
  };
  if (memory.command) {
    const { stage, from, at, tries } = memory.command;
    const done = stage === null ? read.advancing : !read.advancing && read.stage === stage;
    // Neither where the team was nor where it was sent: somebody else chose.
    if (!done && !read.advancing && read.stage !== from) return person();
    if (!done && now - at < CONFIRM_MS) return stay(stage === null ? L`Tentando o ${stageText(read.frontier)}` : L`Indo para a fase ${stage}`, L`Esperando o jogo confirmar a troca de fase.`);
    if (!done && tries < COMMAND_TRIES) {
      memory.command = { stage, from, at: now, tries: tries + 1 };
      return { action: stage === null ? { kind: 'advance' } : { kind: 'stage', stage }, memory, text: L`Pedindo a troca de fase outra vez.`, detail: '', event: null };
    }
    memory.command = null;
    if (!done) {
      Object.assign(memory, { phase: null, stage: null, pause: { until: now + REFUSED_PAUSE_MS, why: 'refused' } });
      const text = L`O jogo não aceitou a troca de fase. Tento de novo em alguns minutos.`;
      return stay(text, '', text);
    }
    // Only what happens from here on was with the team in the new place.
    if (stage !== null) Object.assign(memory, { since: now, base: counters(stage) });
  } else if (memory.phase !== null && (memory.phase === 'push' ? !read.advancing : read.advancing || read.stage !== memory.stage)) {
    return person();
  }

  if (memory.block && read.frontier > memory.block.stage) memory.block = null;

  if (memory.phase === null) {
    const front = read.runs[read.frontier] ?? NO_RUN;
    // The save already shows this very team stuck there: no need to lose three more times.
    if (!memory.block && front.l > 0 && front.w === 0 && read.power > 0 && Math.abs(front.p / read.power - 1) <= 0.03) {
      memory.block = { stage: read.frontier, level: read.level, power: read.power, setup: read.setup, tries: Math.min(front.l, FARM_QUICK_TRIES), at: front.at > 0 ? Math.min(now, front.at) : now };
    }
    if (memory.block && !canRetry(read, memory.block, now)) {
      const stage = chooseFarmStage(read, memory);
      if (stage !== null) return farm(stage, farmText(stage));
    }
    return push(L`Começou a avançar a partir da fase ${read.frontier}`);
  }

  if (memory.phase === 'push') {
    const from = memory.base ?? counters(read.frontier);
    if (from.stage !== read.frontier) {
      // Never fought before: every defeat noted there is from this visit.
      Object.assign(memory, { base: { stage: read.frontier, t: 0, w: 0, l: 0 }, since: now });
      const boss = Math.floor(read.frontier / 10) * 10 - 1;
      return stay(L`Avançando: ${stageText(read.frontier)}`, '', read.frontier > from.stage && boss >= from.stage ? L`Venceu o chefe ${boss}` : null);
    }
    const run = counters(read.frontier);
    // The game keeps the numbers of 40 stages: one it forgot starts again from zero.
    if (run.l < from.l) memory.base = { ...run, w: 0, l: 0 };
    const losses = run.l - (memory.base?.l ?? 0);
    const finished = read.frontier >= LAST_STAGE && run.w > 0;
    if (losses === 0 && !finished && now - memory.since < NO_PROGRESS_MS) {
      const text = isBossStage(read.frontier) ? L`Tentando o ${stageText(read.frontier)}` : L`Avançando: ${stageText(read.frontier)}`;
      return stay(text);
    }
    const again = previous?.stage === read.frontier && previous.setup === read.setup;
    memory.block = { stage: read.frontier, level: read.level, power: read.power, setup: read.setup, tries: again ? previous.tries + 1 : 1, at: now };
    return farm(chooseFarmStage(read, memory), finished ? L`Chegou ao fim do mapa` : losses > 0 ? L`Perdeu do ${stageText(read.frontier)}` : L`Travou no ${stageText(read.frontier)}`);
  }

  const stage = memory.stage ?? read.stage;
  const reason = memory.block ? canRetry(read, memory.block, now) : 'anyway';
  if (reason) {
    const target = stageText(read.frontier);
    return push(reason === 'setup' ? L`O time mudou: tenta o ${target} de novo` : reason === 'stronger' ? L`O time ficou mais forte: tenta o ${target} de novo` : L`Tenta o ${target} de novo`);
  }
  const run = counters(stage);
  if (!memory.base || memory.base.stage !== stage || run.t < memory.base.t) memory.base = run;
  const won = run.w - memory.base.w;
  const total = won + run.l - memory.base.l;
  if (total >= MEASURE_FIGHTS && read.power > 0) memory.measures[stage] = { seconds: (run.t - memory.base.t) / total, wins: won / total, power: read.power };
  if (!memory.chest || memory.chest.mark !== read.chestMark || run.w < memory.chest.wins) memory.chest = { mark: read.chestMark, play: read.play, wins: run.w };

  if (total >= HARD_FIGHTS && won / total < HARD_WINS) {
    memory.hard[stage] = read.power;
    return farm(chooseFarmStage(read, memory), L`A fase ${stage} ainda é difícil para o time: trocou`);
  }
  if (read.play - memory.chest.play >= DRY_PLAY_S && run.w - memory.chest.wins >= DRY_WINS) {
    memory.dry[stage] = true;
    return farm(chooseFarmStage(read, memory), L`A fase ${stage} parou de dar baú: trocou`);
  }
  const next = chooseFarmStage(read, memory);
  if (!bossGivesChest(stage, read.power)) return farm(next, L`O time ficou forte demais para o baú da fase ${stage}: trocou`);
  if (next !== null && next !== stage && now - memory.since >= STAY_MS && farmValue(read, memory, next) > farmValue(read, memory, stage) * BETTER) return farm(next, L`A fase ${next} rende mais: trocou`);
  if (total >= MEASURE_RESET) memory.base = run;
  return stay(farmText(stage), waitText(memory.block));
}
