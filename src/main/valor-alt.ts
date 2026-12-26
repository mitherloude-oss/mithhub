import { altAccount, altHurts, altKey, altMainVip, altMoves, altTeam, poolAltSave, saveWithoutMoves, type ValorAltAccount, type ValorAltPlan, type ValorAltPlanKind, type ValorAltReport, type ValorAltScore, type ValorAltSource } from '../shared/valor-alt';
import { parseValorAnalysis } from '../shared/valoridle';
import { parseValorSetup, saveWithSetup } from '../shared/valoridle-swaps';
import { tradePrice } from '../shared/valor-org';
import { EMPTY, type ValorLabRun } from './valor-full';

/** The bag is three times bigger than one account: more fights, still under the 25 minutes of a lab. */
const PLAN_ARGS: Record<ValorAltPlanKind, string[]> = {
  items: ['--itens', 'todos', '--herois', 'nada', '--so', 'itens', '--lutas', '25000', '--minutos', '14'],
  full: ['--itens', 'todos', '--herois', 'todos', '--lutas', '40000', '--minutos', '15'],
};
/** Only to know what the account that gives is left with: heroes are searched only when one of them left. */
const LOSS_ARGS = { items: ['--itens', 'todos', '--herois', 'nada', '--so', 'itens'], full: ['--itens', 'todos', '--herois', 'todos'] } as const;
const LOSS_LIMIT = ['--lutas', '8000', '--minutos', '5', '--rapido'];

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {});
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const score = (value: unknown): ValorAltScore => ({ farm: num(dict(value).farm), boss: num(dict(value).chefe) });

/** About 5 times what one analysis fights; past it, only the newest ones stay, or the file would grow forever. */
const MEMORY_FIGHTS = 80_000;

/**
 * Fights of two searches in one memory. The same setup against the same stage and seed always ends the same way,
 * but only the search knows whether the first memory still holds: when its probes failed there, it is not kept.
 */
export function joinMemories(first: string, second: unknown): string {
  if (typeof second !== 'string') return first;
  try {
    const [a, b] = [dict(JSON.parse(first || '{}')), dict(JSON.parse(second))];
    // Of another level they say nothing about each other.
    if (a.v !== b.v || a.niv !== b.niv || b.herdou !== true) return second;
    const lutas = { ...dict(a.lutas), ...dict(b.lutas) };
    return Object.keys(lutas).length > MEMORY_FIGHTS ? second : JSON.stringify({ ...b, lutas });
  } catch {
    return second;
  }
}

/**
 * What the other accounts could give to the main one. First the best team it makes alone, so that what it
 * could already do is never counted as a gain of the trades; then the same search with everything of the
 * others in the bag, without and with their heroes; last, what each one that gives something in use is
 * left with. It only reads and fights: nothing is traded.
 */
export async function analyzeAlt(
  mainSave: string,
  sources: readonly ValorAltSource[],
  run: ValorLabRun,
  options: { memory: string; stopped: () => boolean; now?: () => number },
): Promise<{ report: ValorAltReport; memory: string | null }> {
  const clock = options.now ?? Date.now;
  const now = clock();
  const own = await run('triagem.js', ['--itens', 'todos', '--herois', 'todos', '--memoria', 'memoria'], { save: mainSave, memoria: options.memory });
  const alone = dict(JSON.parse(own));
  const ownTeam = parseValorSetup(own);
  const pool = poolAltSave((ownTeam && saveWithSetup(mainSave, ownTeam)) ?? mainSave, sources);

  // The searches start from the same team and repeat many fights: each one takes what the ones before it already fought.
  let fought = joinMemories('', alone.memoria);
  const losses = new Map<string, Promise<ValorAltAccount['loss']>>();

  /** Both teams in the same fights, with the levels and the refine of today when the tool tells them. */
  const lossOf = async (from: string, account: ValorAltAccount): Promise<ValorAltAccount['loss']> => {
    const left = saveWithoutMoves(from, account.moves);
    const best = parseValorSetup(await run('triagem.js', [...LOSS_ARGS[account.moves.some(({ kind }) => kind === 'hero') ? 'full' : 'items'], ...LOSS_LIMIT], { save: left }));
    if (!best) return null;
    // A place that ended empty is said as empty: left out, the fights would put back the very piece that was given.
    for (const hero of Object.values(best.heroes)) hero.eq = { ...EMPTY, ...hero.eq };
    const seen = dict(JSON.parse(await run('triagem.js', ['--itens', 'nada', '--herois', 'nada', '--times', 'times', '--sempre', '--rapido'], { save: from, times: JSON.stringify([best]) })));
    const today = dict(seen.agora);
    return { stage: num(seen.push), before: score(today.hoje ?? seen.hoje), after: score(today.depois ?? seen.depois) };
  };
  const plan = async (kind: ValorAltPlanKind): Promise<ValorAltPlan> => {
    const began = clock();
    const text = await run('triagem.js', [...PLAN_ARGS[kind], '--trocas', 'trocas', '--memoria', 'memoria'], { save: pool, trocas: tradePrice(), memoria: fought });
    fought = joinMemories(fought, dict(JSON.parse(text)).memoria);
    const team = parseValorSetup(text);
    const result = parseValorAnalysis(text, clock(), Math.round((clock() - began) / 1000), pool);
    if (!team || !result) throw new Error('no team in the result');
    const accounts = altMoves(team, sources).map((moves, at) => altAccount(sources[at], moves, now));
    for (const [at, account] of accounts.entries()) {
      if (!altHurts(sources[at].save, account.moves)) continue;
      try {
        // Both plans often take the same things from an account: one measure serves the two.
        const key = `${account.profileId} ${account.moves.map((move) => altKey(move.kind, move.id)).sort().join()}`;
        if (!losses.has(key)) losses.set(key, lossOf(sources[at].save, account));
        account.loss = await losses.get(key)!;
      } catch (error) {
        // The answer for the main account stands; the screen says this one was not measured.
        if (options.stopped()) throw error;
        console.error('[valoridle] alt loss not measured:', error instanceof Error ? error.message : error);
      }
    }
    return { result, accounts };
  };
  const plans = { items: await plan('items'), full: await plan('full') };
  return {
    report: { plans, mainVip: altMainVip(mainSave, now), mainTeam: altTeam(mainSave), ownChanges: Array.isArray(alone.passos) ? alone.passos.length : 0 },
    memory: typeof alone.memoria === 'string' ? alone.memoria : null,
  };
}
