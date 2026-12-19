import { valorStageName } from './valoridle-export';

/** Read-only overview of a ValorIdle save: counters only, never the account id. */
export interface ValorIdleSummary {
  /** When the game last saved; stops moving when the game is stuck or logged out. */
  savedAt: number | null;
  frontier: number;
  /** The game's "Avançar sozinho": each win moves the team to the next stage. */
  advancing: boolean;
  stage: number;
  partyLevel: number;
  /** Total experience of the strongest hero: only goes up, so days can be compared. */
  totalXp: number;
  xpPerMinute: number;
  goldPerMinute: number;
  gold: number;
  fragments: number;
  items: number;
  itemCap: number;
  heroes: number;
  heroCap: number;
  newItems: number;
  newHeroes: number;
  chests: Record<ValorChest, number>;
  /** When the game lets each chest drop again, if the account keeps playing. */
  chestReadyAt: Record<ValorChest, number>;
  /** Chests won in dungeons, kept apart by the game. */
  dungeonChests: number;
  /** Fights left on the day the game noted; guild boss is null without a guild. */
  daily: { day: string; arena: number; guildBoss: number | null };
  /** Seconds with the game fighting, by the game's day. */
  played: Record<string, number>;
  /** Average time of a fight in the last stages played. */
  secondsPerStage: number | null;
  vipEnd: number | null;
  /** When each boost ends; null when it is off or was never used. */
  boosts: { xp: number | null; gold: number | null };
  /** Dungeon runs already done, and the game's day they belong to. */
  dungeons: { day: string; done: number };
  king: { kind: 'rei' | 'rainha'; level: number } | null;
  pets: number;
  /** Experience of the season pass. */
  passXp: number;
  /** Yield the game itself measured in each stage, best experience first. */
  stages: ValorStageYield[];
}

export interface ValorStageYield {
  stage: number;
  name: string;
  xpPerMinute: number;
  goldPerMinute: number;
  minutes: number;
  /** Average time of one run of the stage. */
  seconds: number;
  /** Share of the fights won, 0 to 1. */
  wins: number;
}

/** Dungeon runs the game gives per day. */
export const VALOR_DUNGEONS_PER_DAY = 2;

/** The game's day turns at midnight in Brasília, wherever the player is. */
export function valorDay(now: number): string {
  return new Date(now - 3 * 3_600_000).toISOString().slice(0, 10);
}

/** Runs done today: yesterday's count is worth nothing. */
export function valorDungeonsToday(dungeons: ValorIdleSummary['dungeons'], now: number): number {
  return dungeons.day === valorDay(now) ? Math.min(dungeons.done, VALOR_DUNGEONS_PER_DAY) : 0;
}

export const VALOR_CHESTS = ['branco', 'azul', 'dourado', 'vermelho'] as const;
export type ValorChest = (typeof VALOR_CHESTS)[number];

export interface ValorAnalysisScore {
  farm: number;
  boss: number;
  nextBoss: number;
}

export interface ValorAnalysisResult {
  finishedAt: number;
  seconds: number;
  bossStage: number;
  nextBossStage: number;
  before: ValorAnalysisScore;
  after: ValorAnalysisScore;
  /** Ready-to-follow steps in Portuguese, exactly as the analysis tool writes them. */
  steps: string[];
  rejected: string[];
  /** Both teams with the levels of today, when the new one has a hero still behind; else null. */
  duels: ValorDuel[];
  today: { before: ValorAnalysisScore; after: ValorAnalysisScore; behind: string[] } | null;
}

/** A hero that comes in against the one that leaves. */
export interface ValorDuel {
  enters: string;
  leaves: string;
  enterLevel: number;
  leaveLevel: number;
  /** How much better at the same level: XP and bosses together, 0.1 = 10%. */
  better: number;
  /** Level from which it already beats the other as it is today; null when it needs more than that level. */
  winsFrom: number | null;
}

/** What the analysis looks at: the new things, the whole bag, the Market on the screen or the stages. */
export const VALOR_ANALYSES = ['new', 'all', 'market', 'stages'] as const;
export type ValorAnalysisKind = (typeof VALOR_ANALYSES)[number];

export interface ValorStageResult {
  stage: number;
  name: string;
  xpPerMinute: number;
  wins: number;
}

export interface ValorSwapState {
  status: 'idle' | 'running' | 'done' | 'partial' | 'undone';
  /** Changes the game has not confirmed yet. */
  left: number;
  total: number;
  canUndo: boolean;
}

export interface ValorAnalysisState {
  running: boolean;
  startedAt: number | null;
  error: string | null;
  kind: ValorAnalysisKind;
  /** Account of the analysis running or shown. */
  profileId: string | null;
  result: ValorAnalysisResult | null;
  stages: { now: ValorStageResult; best: ValorStageResult[] } | null;
  swaps: ValorSwapState;
}

export interface ValorIdleSnapshot {
  profiles: Record<string, ValorIdleSummary>;
  analysis: ValorAnalysisState;
}

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {};
const num = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number.NaN;
  return Number.isFinite(n) ? n : 0;
};
const time = (value: unknown): number | null => (num(value) > 0 ? num(value) : null);

/** How many of the last stages tell the pace of today. */
const RECENT_STAGES = 10;

/** Returns null for anything that is not a complete save, so nothing is shown or stored from it. */
export function summarizeValorSave(text: string): ValorIdleSummary | null {
  let save: Dict;
  try {
    save = dict(JSON.parse(text));
  } catch {
    return null;
  }
  if (!Array.isArray(save.heroes) || !Array.isArray(save.items) || !Array.isArray(save.party)) return null;
  const heroes = save.heroes.map(dict);
  const items = save.items.map(dict);
  const party = new Set<unknown>(save.party);
  const prog = dict(save.prog);
  const stats = dict(save.stats);
  const chests = dict(save.chests);
  const boosts = dict(save.bst);
  const dungeons = dict(save.dung);
  const king = dict(save.rei);
  const cooldowns = dict(save.cd);
  const savedAt = num(save.savedAt);
  const guild = dict(save.guild);
  const dailyDay = dict(save.daily).day;
  const runs = Object.entries(dict(save.rend))
    .map(([stage, value]) => ({ stage: Number(stage), row: dict(value) }))
    .filter(({ stage, row }) => Number.isSafeInteger(stage) && stage >= 0 && num(row.t) > 0)
    .map(({ stage, row }) => ({ stage, row, fights: num(row.w) + num(row.l) }));
  const recent = runs.filter(({ fights }) => fights > 0).sort((a, b) => num(b.row.at) - num(a.row.at)).slice(0, RECENT_STAGES);
  const recentFights = recent.reduce((sum, { fights }) => sum + fights, 0);
  return {
    savedAt: time(save.savedAt),
    frontier: num(prog.max),
    advancing: prog.auto === true,
    stage: num(prog.cur),
    partyLevel: Math.max(0, ...heroes.filter((hero) => party.has(hero.id)).map((hero) => num(hero.lv))),
    totalXp: Math.max(0, ...heroes.map((hero) => num(hero.txp))),
    xpPerMinute: Math.round(num(stats.xpRate) * 60),
    goldPerMinute: Math.round(num(stats.goldRate) * 60),
    gold: num(save.gold),
    fragments: num(save.frag),
    items: items.length,
    itemCap: num(save.invCap),
    heroes: heroes.length,
    heroCap: num(save.heroCap),
    newItems: items.filter((item) => item.nw === true).length,
    newHeroes: heroes.filter((hero) => hero.nw === true).length,
    chests: Object.fromEntries(VALOR_CHESTS.map((id) => [id, num(chests[id])])) as Record<ValorChest, number>,
    // The wait counts time played, not the clock: while the account plays, both walk together.
    chestReadyAt: Object.fromEntries(VALOR_CHESTS.map((id) => [id, savedAt + Math.max(0, num(cooldowns[id]) - num(save.play)) * 1000])) as Record<ValorChest, number>,
    dungeonChests: Array.isArray(save.dchests) ? save.dchests.length : 0,
    daily: {
      day: typeof dailyDay === 'string' ? dailyDay : '',
      arena: num(dict(save.arena).left),
      guildBoss: typeof guild.name === 'string' && guild.name !== '' && guild.boss ? num(dict(guild.boss).left) : null,
    },
    played: Object.fromEntries(Object.entries(dict(dict(save.ptime).d)).filter(([, day]) => Array.isArray(day)).map(([day, parts]) => [day, num((parts as unknown[])[0])])),
    secondsPerStage: recentFights > 0 ? recent.reduce((sum, { row }) => sum + num(row.t), 0) / recentFights : null,
    vipEnd: time(save.vipEnd),
    boosts: { xp: time(boosts.xp), gold: time(boosts.gold) },
    // A day noted without a count is one run: the game reads it the same way.
    dungeons: { day: typeof dungeons.day === 'string' ? dungeons.day : '', done: dungeons.day ? num(dungeons.n) || 1 : 0 },
    king: num(king.lv) > 0 ? { kind: king.g === 'rainha' ? 'rainha' : 'rei', level: num(king.lv) } : null,
    pets: Object.keys(dict(save.pets)).length,
    passXp: num(dict(save.bp).xp),
    stages: runs
      // The game itself ignores anything under 30 seconds; a whole fight shorter than that still says something.
      .filter(({ row, fights }) => num(row.t) >= 30 || (num(row.t) >= 15 && fights > 0))
      .map(({ stage, row, fights }) => ({
        stage,
        name: valorStageName(stage),
        xpPerMinute: Math.round((num(row.x) / num(row.t)) * 60),
        goldPerMinute: Math.round((num(row.g) / num(row.t)) * 60),
        minutes: Math.round(num(row.t) / 60),
        seconds: Math.round(num(row.t) / Math.max(1, fights)),
        wins: fights > 0 ? num(row.w) / fights : 1,
      }))
      .sort((a, b) => b.xpPerMinute - a.xpPerMinute)
      .slice(0, 8),
  };
}

function score(value: unknown): ValorAnalysisScore {
  const raw = dict(value);
  return { farm: num(raw.farm), boss: num(raw.chefe), nextBoss: num(raw.chefe2) };
}

/** Reads the file written by the stage tool (`fases.js`). */
export function parseValorStages(text: string): ValorAnalysisState['stages'] {
  let raw: Dict;
  try {
    raw = dict(JSON.parse(text));
  } catch {
    return null;
  }
  if (!raw.atual || !Array.isArray(raw.fases)) return null;
  const row = (value: unknown): ValorStageResult => {
    const { fase, xp, vit } = dict(value);
    return { stage: num(fase), name: valorStageName(num(fase)), xpPerMinute: num(xp), wins: num(vit) };
  };
  return { now: row(raw.atual), best: raw.fases.slice(0, 8).map(row) };
}

/** Reads the file written by the analysis tool (`triagem.js`). */
export function parseValorAnalysis(text: string, finishedAt: number, seconds: number): ValorAnalysisResult | null {
  let raw: Dict;
  try {
    raw = dict(JSON.parse(text));
  } catch {
    return null;
  }
  if (!raw.hoje || !raw.depois || !Array.isArray(raw.passos)) return null;
  const lines = (value: unknown): string[] =>
    Array.isArray(value) ? value.filter((line): line is string => typeof line === 'string').slice(0, 60) : [];
  return {
    finishedAt,
    seconds,
    bossStage: num(raw.push),
    nextBossStage: num(raw.push2),
    before: score(raw.hoje),
    after: score(raw.depois),
    steps: lines(raw.passos),
    rejected: lines(raw.fora),
    duels: (Array.isArray(raw.duelos) ? raw.duelos.map(dict) : []).slice(0, 5).map((duel) => ({
      enters: String(duel.entra ?? ''),
      leaves: String(duel.sai ?? ''),
      enterLevel: num(duel.nivelEntra),
      leaveLevel: num(duel.nivelSai),
      better: num(duel.melhor),
      winsFrom: typeof duel.aPartir === 'number' ? duel.aPartir : null,
    })),
    today: raw.agora ? { before: score(dict(raw.agora).hoje), after: score(dict(raw.agora).depois), behind: lines(dict(raw.agora).baixos) } : null,
  };
}

export const VALOR_SITE = 'https://valoridle.com.br/';
const MAX_GAME_FILES = 200;

/** Reads, from the game's own page, which build is on air and the scripts it is made of. */
export function parseValorBuild(html: string): { build: string; urls: string[] } | null {
  const build = /SITE_BUILD = "([0-9a-f]{6,40})"/.exec(html)?.[1];
  const start = html.indexOf('var M = [');
  const end = html.indexOf('}]', start);
  if (!build || start < 0 || end < 0) return null;
  try {
    const list: unknown = JSON.parse(html.slice(start + 8, end + 2));
    if (!Array.isArray(list)) return null;
    const urls = list.filter((file: { l?: unknown }) => !file.l).map((file: { u?: unknown }) => new URL(String(file.u), VALOR_SITE));
    if (urls.length === 0 || urls.length > MAX_GAME_FILES || urls.some((url) => url.origin !== new URL(VALOR_SITE).origin)) return null;
    return { build, urls: urls.map(String) };
  } catch {
    return null;
  }
}
