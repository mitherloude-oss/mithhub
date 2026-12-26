import type { ValorAltScore } from '../shared/valor-alt';
import { ValorShare, type ValorOrgAccount, type ValorOrgReport, type ValorOrgSource, type ValorThrift } from '../shared/valor-org';
import { parseValorSetup, setupOfSave, type ValorSetup } from '../shared/valoridle-swaps';
import { EMPTY, type ValorLabRun } from './valor-full';

/** The main account chooses among everything; the others have a smaller bag and are measured with fewer fights. */
const MAIN_LIMIT = ['--lutas', '40000', '--minutos', '15'];
const NEXT_LIMIT = ['--lutas', '25000', '--minutos', '14'];

type Dict = Record<string, unknown>;
const dict = (value: unknown): Dict => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Dict) : {});
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const score = (value: unknown): ValorAltScore => ({ farm: num(dict(value).farm), boss: num(dict(value).chefe) });
/** With the levels and the refine of today when the tool tells them. */
const scores = (raw: Dict): ValorOrgAccount['score'] => {
  const today = dict(raw.agora);
  return { stage: num(raw.push), before: score(today.hoje ?? raw.hoje), after: score(today.depois ?? raw.depois), leveled: { before: score(raw.hoje), after: score(raw.depois) } };
};

/** What the search left out to spare trades. */
export function thriftOf(raw: unknown): ValorThrift | null {
  const { trocas, pecas } = dict(dict(raw).economia);
  return num(trocas) > 0 ? { trades: num(trocas), pieces: num(pecas) } : null;
}

/** Only the team of a save, as the search would answer it. */
function teamOf(save: string): ValorSetup | null {
  const all = setupOfSave(save);
  return all && { party: all.party, heroes: Object.fromEntries(all.party.filter(Boolean).map((id) => [id, all.heroes[String(id)] ?? {}])) };
}

/**
 * The best team of every account in one go, in their order: the first searches among everything the
 * accounts have, each next one among what is left. It only reads and fights: nothing is traded.
 */
export async function analyzeOrg(
  sources: readonly ValorOrgSource[],
  run: ValorLabRun,
  options: { heroes: boolean; memory: string; stopped: () => boolean; now?: () => number },
): Promise<ValorOrgReport> {
  const clock = options.now ?? Date.now;
  const began = clock();
  const what = options.heroes ? ['--itens', 'todos', '--herois', 'todos'] : ['--itens', 'todos', '--herois', 'nada', '--so', 'itens'];
  const share = new ValorShare(sources, options.heroes);
  const measured: Array<ValorOrgAccount['score']> = [];
  const thrift: Array<ValorThrift | null> = [];
  /** One account that cannot be fought does not throw away the answer of the others, unless the person stopped. */
  const attempt = async <T>(step: string, work: () => Promise<T>): Promise<T | null> => {
    try {
      return await work();
    } catch (error) {
      if (options.stopped()) throw error;
      console.error(`[valoridle] organize, ${step}:`, error instanceof Error ? error.message : error);
      return null;
    }
  };
  for (const at of sources.keys()) {
    const pool = share.pool(at);
    const lost = share.lost(at).length > 0;
    const text = await attempt(`account ${at + 1} not searched`, () =>
      run('triagem.js', [...what, '--trocas', 'trocas', ...(at === 0 ? [...MAIN_LIMIT, '--memoria', 'memoria'] : NEXT_LIMIT)], { save: pool, trocas: share.price(at), ...(at === 0 ? { memoria: options.memory } : {}) }),
    );
    const found = text === null ? null : parseValorSetup(text);
    // Without an answer the account keeps the team it has, with the places that emptied already filled.
    const team = found ?? teamOf(pool);
    if (!team || (at === 0 && !found)) throw new Error('no team in the result');
    share.settle(at, team);
    thrift.push(found && thriftOf(JSON.parse(text!)));
    if (found && !lost) {
      measured.push(scores(dict(JSON.parse(text!))));
      continue;
    }
    // Something of its team left: the search began from a weaker one, so today's team has to fight too.
    // A place that ended empty is said as empty: left out, the fights would put back the very piece that left.
    const times = JSON.stringify([{ ...team, heroes: Object.fromEntries(Object.entries(team.heroes).map(([id, hero]) => [id, { ...hero, eq: { ...EMPTY, ...hero.eq } }])) }]);
    const seen = await attempt(`account ${at + 1} not measured`, () => run('triagem.js', ['--itens', 'nada', '--herois', 'nada', '--times', 'times', '--sempre', '--rapido'], { save: share.today(at), times }));
    measured.push(seen === null ? null : scores(dict(JSON.parse(seen))));
  }
  const moves = share.moves(began);
  return { heroes: options.heroes, finishedAt: clock(), seconds: Math.round((clock() - began) / 1000), accounts: sources.map((_, at) => ({ ...share.account(at, moves, measured[at], began), thrift: thrift[at] })), moves };
}
