import { L } from './messages';
import type { PokeIdleProfileSummary } from './pokeidle';
import type { ValorAnalysisKind, ValorAnalysisState, ValorIdleSummary } from './valoridle';

/** Good things worth a notification. Each one can be turned off; all start on. */
/** Time with no analysis running before the round counts as finished. */
export const ROUND_CALM_MS = 30_000;

export const GOOD_NEWS = ['shiny', 'analysis', 'sale', 'boss'] as const;
export type GoodNewsKind = (typeof GOOD_NEWS)[number];
export type GoodNewsConfig = Partial<Record<GoodNewsKind, boolean>>;

export interface GoodNews {
  kind: GoodNewsKind;
  gameId: string;
  profileId: string;
  message: string;
}

export interface GoodNewsInput {
  pokeidle: Record<string, PokeIdleProfileSummary>;
  valoridle: Record<string, ValorIdleSummary>;
  analyses: Record<string, Pick<ValorAnalysisState, 'timing' | 'error' | 'kind' | 'status'>>;
}

/** What was seen in the last check, to tell what is new. */
export interface GoodNewsMemory {
  shinies: Record<string, number>;
  finished: Record<string, number>;
  toCollect: Record<string, number>;
  stuck: Record<string, number>;
  /** Accounts done while others still ran: told together when the last one ends. */
  done?: Array<{ profileId: string; kind: ValorAnalysisKind; from: number; to: number }>;
}

export const goodNewsOn = (config: GoodNewsConfig | undefined, kind: GoodNewsKind): boolean => config?.[kind] !== false;

function analysisName(kind: ValorAnalysisKind): string {
  switch (kind) {
    case 'new':
      return L`A análise da conta terminou`;
    case 'heroes':
      return L`A análise dos heróis terminou`;
    case 'items':
      return L`A análise dos itens terminou`;
    case 'pets':
      return L`A análise dos pets terminou`;
    case 'itemsPets':
      return L`A análise dos itens e pets terminou`;
    case 'refine':
      return L`A análise de refino terminou`;
    case 'carry':
    case 'carryAll':
      return L`O plano de passar XP está pronto`;
    case 'cycle':
      return L`O plano do ciclo de apoios está pronto`;
    case 'stages':
      return L`A simulação das fases terminou`;
    case 'market':
      return L`A análise do Mercado terminou`;
    default:
      return L`Os preços dos seus heróis e itens estão prontos`;
  }
}

const minutes = (ms: number): string => {
  const s = Math.max(1, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
};

/** Compares with the last check. The first check only remembers, so nothing old is announced when the app opens. */
export function goodNews(before: GoodNewsMemory | null, input: GoodNewsInput): { news: GoodNews[]; memory: GoodNewsMemory } {
  const memory: GoodNewsMemory = { shinies: {}, finished: {}, toCollect: {}, stuck: {} };
  const news: GoodNews[] = [];
  const add = (kind: GoodNewsKind, gameId: string, profileId: string, message: string): void => {
    if (before) news.push({ kind, gameId, profileId, message });
  };
  for (const [profileId, account] of Object.entries(input.pokeidle)) {
    // Not read yet (the hub just opened, the page was made again): the last number stays.
    const caught = account.session?.shiniesCaught ?? before?.shinies[profileId];
    if (caught === undefined) continue;
    memory.shinies[profileId] = caught;
    const was = before?.shinies[profileId];
    // A new session starts from zero: that is not a capture.
    if (was !== undefined && caught > was) add('shiny', 'pokeidle', profileId, caught - was > 1 ? L`${caught - was} shinies capturados! ${caught} nesta sessão.` : L`Shiny capturado! ${caught} nesta sessão.`);
  }
  // One notification when the whole round ends, not one per account.
  const done = [...(before?.done ?? [])];
  for (const [profileId, analysis] of Object.entries(input.analyses)) {
    let last = 0;
    let lastKind: ValorAnalysisKind | null = null;
    for (const [kind, time] of Object.entries(analysis.timing)) {
      if (time?.finishedAt && time.finishedAt > last) [last, lastKind] = [time.finishedAt, kind as ValorAnalysisKind];
    }
    memory.finished[profileId] = last;
    const time = lastKind && analysis.timing[lastKind];
    // An analysis that failed already shows its error on the screen.
    if (before && time && lastKind && last > (before.finished[profileId] ?? 0) && !(analysis.kind === lastKind && analysis.error)) {
      done.push({ profileId, kind: lastKind, from: time.queuedAt, to: last });
    }
  }
  const running = Object.values(input.analyses).some((analysis) => analysis.status !== 'idle');
  // Accounts run one after another (pets on every account): wait for 30 s of calm before calling the round done.
  const calm = done.length > 0 && Date.now() - Math.max(...done.map((one) => one.to)) >= ROUND_CALM_MS;
  if (done.length > 0 && !running && calm) {
    const spent = Math.max(...done.map((one) => one.to)) - Math.min(...done.map((one) => one.from));
    const last = done[done.length - 1];
    add('analysis', 'valoridle', last.profileId, done.length > 1 ? L`Análises prontas em ${done.length} contas, em ${minutes(spent)}.` : L`${analysisName(last.kind)} em ${minutes(spent)}.`);
  } else if (done.length > 0) memory.done = done;
  for (const [profileId, save] of Object.entries(input.valoridle)) {
    const collect = save.toCollect ?? before?.toCollect[profileId];
    if (collect !== undefined) memory.toCollect[profileId] = collect;
    if (collect !== undefined && collect > (before?.toCollect[profileId] ?? collect)) add('sale', 'valoridle', profileId, L`Novidade no Mercado: ${collect} para receber (venda feita ou lance coberto).`);
    const stuck = before?.stuck[profileId];
    if (save.stuck) memory.stuck[profileId] = save.stuck.stage;
    else if (stuck !== undefined && save.frontier <= stuck) memory.stuck[profileId] = stuck;
    if (stuck !== undefined && save.frontier > stuck) add('boss', 'valoridle', profileId, L`Passou do chefe ${stuck}! Agora está na fase ${save.frontier}.`);
  }
  return { news, memory };
}
