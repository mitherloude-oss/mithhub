import type { ValorOrgAccount, ValorOrgFeed, ValorOrgHero, ValorOrgMove, ValorOrgReport } from '../shared/valor-org.js';
import { h } from './eco-views.js';
import { L } from './messages.js';
import { card, compare, group, howItWorks, notice, progress, RARITIES, rarityChip, risk, tiles } from './panel-parts.js';
import type { ValorTradeRun, ValorTradeStep } from '../shared/valor-trade.js';
import { moveLine, percent, placesOf, points, short, TRADE_MAX } from './valor-alt-view.js';

/** A hero this far below the level of the team is told as one to level up. */
const LOW_LEVEL = 10;

const keyOf = ({ from, kind, id }: ValorOrgMove): string => `${from} ${kind}:${id}`;

/** Heroes first, then the rarest: what matters most if the person stops halfway. */
const byWeight = (a: ValorOrgMove, b: ValorOrgMove): number => Number(b.kind === 'hero') - Number(a.kind === 'hero') || b.r - a.r;

interface Pair {
  a: string;
  b: string;
  trades: Array<{ a: ValorOrgMove[]; b: ValorOrgMove[] }>;
}

/** The game takes up to 4 objects of each side, so one trade can carry both ways. */
function pairs(order: readonly string[], moves: readonly ValorOrgMove[]): Pair[] {
  return order.flatMap((a, i) =>
    order.slice(i + 1).flatMap((b) => {
      const go = moves.filter(({ from, to }) => from === a && to === b).sort(byWeight);
      const back = moves.filter(({ from, to }) => from === b && to === a).sort(byWeight);
      const count = Math.ceil(Math.max(go.length, back.length) / TRADE_MAX);
      return count === 0 ? [] : [{ a, b, trades: Array.from({ length: count }, (_, at) => ({ a: go.slice(at * TRADE_MAX, (at + 1) * TRADE_MAX), b: back.slice(at * TRADE_MAX, (at + 1) * TRADE_MAX) })) }];
    }),
  );
}

/** What the person can ask of the trades, and how the round goes. */
export interface TradeControls {
  run: ValorTradeRun | null;
  start: (step: ValorTradeStep) => void;
  stop: () => void;
}

const isGoing = (run: ValorTradeRun | null): boolean => run !== null && run.status !== 'done' && run.status !== 'stopped';

const STEP_NAMES: Partial<Record<ValorTradeStep, () => string>> = {
  main: () => L`Só a conta principal`,
  team: () => L`Times de todas as contas`,
  spareTop: () => L`Sobras Míticas ou melhores`,
  spare: () => L`Todas as sobras`,
};

/** The trades each choice would make, and what each account pays. The same grouping of `tradeBatches`. */
function choices(report: ValorOrgReport, team: readonly Pair[], spare: readonly Pair[]): Array<{ step: ValorTradeStep; count: number; cost: Array<readonly [string, number]> }> {
  const main = report.accounts[0]?.profileId;
  const all = (list: readonly Pair[]) => list.flatMap((pair) => pair.trades.map((trade) => ({ a: pair.a, b: pair.b, aGives: trade.a, bGives: trade.b })));
  const order = report.accounts.map(({ profileId }) => profileId);
  const top = all(pairs(order, all(spare).flatMap(({ aGives, bGives }) => [...aGives, ...bGives]).filter(({ r }) => r >= 5)));
  const rows = (step: ValorTradeStep, list: ReturnType<typeof all>) => ({
    step,
    count: list.length,
    cost: report.accounts.map(({ profileId }) => [profileId, list.filter(({ a, b }) => a === profileId || b === profileId).length] as const).filter(([, diamonds]) => diamonds > 0),
  });
  const made = [rows('main', all(team).filter(({ a, bGives }) => a === main && bGives.length > 0)), rows('team', all(team)), rows('spareTop', top), rows('spare', all(spare))];
  return made.filter(({ step, count }, i) => count > 0 && !((step === 'main' || step === 'spareTop') && count === made[i + 1].count));
}

/** The round of trades: the hub places the things, the person confirms in the game. */
function tradeCard({ run, start, stop }: TradeControls, heroes: boolean, left: ReadonlyArray<{ step: ValorTradeStep; count: number; cost: ReadonlyArray<readonly [string, number]> }>, labelOf: (id: string) => string): HTMLElement {
  const button = (text: string, look: string, press: () => void): HTMLElement => {
    const one = h('button', `btn ${look} btn-sm`, text) as HTMLButtonElement;
    one.type = 'button';
    one.addEventListener('click', () => {
      one.disabled = true;
      press();
    });
    return one;
  };
  if (run && isGoing(run)) {
    const [a, b] = [labelOf(run.a), labelOf(run.b)];
    return card(
      L`Montar as trocas`,
      run.at > 0 ? `${run.at}/${run.total}` : null,
      run.status === 'confirm'
        ? notice('warn', h('b', '', L`Sua vez: confira e clique em "Confirmar troca" em ${a} e em ${b}.`), ' ', L`Depois eu monto a próxima sozinho.`)
        : h('p', '', run.status === 'dressing' ? L`Montando o time de ${a}…` : run.a ? L`Colocando as peças na troca de ${a} com ${b}…` : L`Preparando…`),
      progress(Math.max(0, run.at - 1), run.total),
      h('div', 'vt-buttons', button(L`Parar`, 'btn-secondary', stop)),
    );
  }
  const last = run !== null && run.heroes === heroes ? run : null;
  return card(
    L`Montar as trocas`,
    null,
    last?.error ? notice('warn', last.error) : last?.status === 'done' ? notice('good', last.step === 'spare' || last.step === 'spareTop' ? L`Pronto: as sobras foram enviadas.` : L`Pronto: os times estão montados.`) : last?.status === 'stopped' ? notice('warn', L`Parei onde você pediu. Dá para continuar daqui.`) : null,
    h('p', 'sv-dim', L`Eu solto as peças, abro a troca e coloco tudo. Você só confere e confirma nas duas contas, no jogo. No fim, equipo os times.`),
    left.length > 0 ? h('p', 'sv-dim', L`Cada troca leva até 4 peças de cada lado e custa 1 diamante de cada conta.`) : null,
    ...left.map(({ step, count, cost }, i) =>
      h(
        'div',
        'vt-buttons',
        button(`${STEP_NAMES[step]?.() ?? ''}: ${count === 1 ? L`1 troca` : L`${count} trocas`}`, i === 0 ? 'btn-primary' : 'btn-secondary', () => start(step)),
        h('small', 'sv-dim', `💎 ${cost.map(([id, diamonds]) => `${labelOf(id)}: ${diamonds}`).join(' · ')}`),
      ),
    ),
    h('div', 'vt-buttons', button(last || left.some(({ step }) => step === 'team') ? L`Equipar com o que já chegou` : L`Equipar os times`, 'btn-secondary', () => start('apply'))),
  );
}

const countOf = (list: readonly Pair[]): number => list.reduce((sum, { trades }) => sum + trades.length, 0);

/** Every account organized in one go: how each one ends, the trades that take it there and what is left over. */
export function orgView(report: ValorOrgReport, gone: readonly string[], closed: readonly string[], labelOf: (id: string) => string, trades: TradeControls): Array<HTMLElement | null> {
  // The other answer may have asked for other things: only what this one moves counts.
  const asked = new Set(report.moves.map(keyOf));
  const done = new Set(gone.filter((key) => asked.has(key)));
  const main = report.accounts[0].profileId;
  const order = report.accounts.map(({ profileId }) => profileId);
  const left = report.moves.filter((move) => !done.has(keyOf(move)));
  const team = pairs(order, left.filter(({ spare }) => !spare));
  const spare = pairs(order, left.filter((move) => move.spare));
  const noVip = report.accounts.filter(({ vip }) => !vip).map(({ profileId }) => labelOf(profileId));
  const total = report.moves.length;
  const refined = left.filter((move) => move.spare && move.kind === 'item' && move.refine > 0).length;
  const inUse = left.some(({ uses, wornBy }) => uses.length > 0 || wornBy);
  return [
    closed.length > 0 ? notice('warn', L`Não entraram nesta análise: ${closed.map(labelOf).join(', ')}.`) : null,
    noVip.length > 0 && total > 0 ? notice('warn', L`O jogo só deixa trocar entre contas com VIP. Sem VIP agora: ${noVip.join(', ')}.`) : null,
    total === 0 ? notice('good', L`As contas já estão bem divididas: não há nada para trocar.`) : null,
    total > 0 ? tradeCard(trades, report.heroes, choices(report, team, spare), labelOf) : null,
    total > 0 ? balance(report) : null,
    h('h3', 'pn-title', L`Como cada conta fica`),
    ...report.accounts.map((account, at) => accountCard(account, at, report.moves, labelOf)),
    ...(total === 0
      ? []
      : [
          h('h3', 'pn-title', L`Trocas para montar os times`, h('span', 'pn-count', String(countOf(team)))),
          done.size > 0 ? card(L`Já saíram da conta de origem`, `${done.size}/${total}`, progress(done.size, total)) : null,
          inUse ? h('p', 'sv-dim', L`O que está em amarelo precisa sair do herói ou da equipe antes de transferir.`) : null,
          ...(team.length === 0 ? [notice('good', L`Nenhuma troca pendente para os times.`)] : team.map((pair) => pairCard(pair, labelOf))),
          ...(spare.length === 0
            ? []
            : [
                h('h3', 'pn-title', L`Sobras para ${labelOf(main)}`, h('span', 'pn-count', String(left.filter((move) => move.spare).length))),
                h('p', 'sv-dim', L`Lendário ou melhor que nenhum time usa. Junte tudo em uma conta para combinar: a garantia conta só os erros daquela conta. Antes, veja no Mercado se algo vale mais vendido.`),
                refined > 0 ? notice('warn', L`${refined} dessas sobras são itens refinados: o "Combinar todos" do jogo pula os refinados.`) : null,
                ...spare.map((pair) => pairCard(pair, labelOf)),
              ]),
          risk(L`Transferir não tem desfazer: para voltar, só com outra troca.`, L`O app só coloca as peças: quem confirma cada troca é você, no jogo. Os termos do ValorIdle proíbem robôs e várias contas para ganhar vantagem, e a punição pode chegar ao fechamento da conta. Na dúvida, pergunte ao suporte do jogo antes.`),
        ]),
    howItWorks(
      L`A primeira conta monta o melhor time com tudo que existe em todas. A segunda monta com o que sobrou, e assim por diante, na ordem dos perfis.`,
      L`O que tem Selo de Valor, está bloqueado ou sem certificado não muda de conta: só disputa vaga no time da própria conta.`,
      L`O que uma conta usa só no PvP, na Torre ou em expedição não conta como sobra.`,
      L`O ganho de cada conta inclui o que ela já podia melhorar sozinha.`,
    ),
  ];
}

/** The accounts added up: strengthening one is no use if the others lose more than it gains. */
function balance({ accounts, heroes }: ValorOrgReport): HTMLElement | null {
  const scores = accounts.flatMap(({ score }) => (score ? [score] : []));
  if (scores.length < accounts.length) return null;
  const sum = (pick: (score: (typeof scores)[number]) => number): number => scores.reduce((all, score) => all + pick(score), 0);
  const [before, after] = [sum((score) => score.before.farm), sum((score) => score.after.farm)];
  const [leveledBefore, leveledAfter] = [sum((score) => score.leveled.before.farm), sum((score) => score.leveled.after.farm)];
  const main = scores[0];
  return card(
    L`Vale a pena?`,
    heroes ? L`Itens e heróis` : L`Só itens`,
    tiles(compare(L`XP/min somado, hoje`, short(before), short(after), after - before), heroes ? compare(L`Somado, com todos upados`, short(leveledBefore), short(leveledAfter), leveledAfter - leveledBefore) : null),
    main.after.farm < main.before.farm
      ? notice('warn', L`Hoje a conta principal perde XP com esta divisão. Só vale se você for subir o nível de quem chega.`)
      : after < before
        ? notice('warn', L`A conta principal ganha, mas as outras perdem mais do que ela ganha.`)
        : main.after.farm > main.before.farm
          ? notice('good', L`A conta principal ganha e, somando todas, o XP não cai.`)
          : null,
  );
}

function accountCard({ profileId, team, score, level, bag, held, feeds }: ValorOrgAccount, at: number, moves: readonly ValorOrgMove[], labelOf: (id: string) => string): HTMLElement {
  const low = team.filter((hero) => hero.fresh && level - hero.level >= LOW_LEVEL);
  const receives = moves.filter(({ to }) => to === profileId).length;
  const sends = moves.filter(({ from }) => from === profileId).length;
  const full = (bag.itemsMax > 0 && bag.items > bag.itemsMax) || (bag.heroesMax > 0 && bag.heroes > bag.heroesMax);
  const both = ({ before, after }: { before: { farm: number; boss: number }; after: { farm: number; boss: number } }, stage: number): HTMLElement =>
    tiles(compare(L`XP/min`, short(before.farm), short(after.farm), after.farm - before.farm), compare(L`Chefe ${stage}`, percent(before.boss), percent(after.boss), points(before.boss, after.boss)));
  return card(
    labelOf(profileId),
    L`${at + 1}ª a escolher`,
    score && low.length > 0 ? h('span', 'pn-label', L`Com os níveis de hoje`) : null,
    score
      ? both(score, score.stage)
      : notice('warn', L`Não consegui medir o antes e depois desta conta.`),
    h('p', 'sv-dim', L`Recebe ${receives} e envia ${sends}. Ficam presos nela ${held}, por Selo de Valor, bloqueio ou falta de certificado.`),
    low.length > 0 ? notice('warn', L`Precisa subir de nível para render tudo: ${low.map((hero) => `${hero.name} (${hero.level})`).join(', ')}. O time de hoje está no ${level}.`) : null,
    ...feeds.map((feed) => feedNote(feed, labelOf)),
    score && low.length > 0 ? h('span', 'pn-label', L`Com todos no mesmo nível`) : null,
    score && low.length > 0 ? both(score.leveled, score.stage) : null,
    full ? notice('warn', L`Não cabe tudo: ficaria com ${bag.items} de ${bag.itemsMax} itens e ${bag.heroes} de ${bag.heroesMax} heróis. Abra espaço antes.`) : null,
    group(L`Time final`, team.map((hero) => heroLines(hero, labelOf))),
  );
}

/** Who to spend for the EXP: the best transfer the account has, or what each one would give. */
function feedNote({ toName, level, from, id, name, r, donorLevel, uses = [], options }: ValorOrgFeed, labelOf: (id: string) => string): HTMLElement {
  const owned = options.filter((option) => option.owned > 0);
  const shown = owned.length > 0 ? owned : options;
  // The map team is the one being changed; from the others the person has to take it by hand.
  const others = uses.filter((use) => use !== 'team' && use !== 'preset');
  return h(
    'div',
    'pn-lines',
    h('div', 'pn-line', h('span', 'pn-thing', h('small', '', L`Dar EXP a ${toName}: `), h('b', '', name), ' ', rarityChip(r, RARITIES[r] ?? String(r)), h('small', '', ` #${id} · ${L`nível ${donorLevel}`}`)), h('span', from ? 'sv-text--warn' : 'sv-dim', from ? L`vem de ${labelOf(from)}` : L`já está`)),
    h('p', 'sv-dim', `${toName}: ${shown.map((option) => L`${level} → ${option.level} com ${option.percent}%`).join(' · ')}. ${owned.length > 0 ? L`Esta conta já tem essa transferência.` : L`Esta conta não tem transferência de EXP: precisa comprar na Loja.`} ${L`${name} é apagado ao dar a EXP.`}`),
    others.length > 0 ? h('p', 'sv-text--warn', L`${name} também está ${placesOf(others)}: sem esse herói, a equipe de lá fica incompleta.`) : null,
  );
}

function heroLines({ name, r, level, id, from, fresh, abilities, pieces }: ValorOrgHero, labelOf: (id: string) => string): HTMLElement {
  const origin = (account: string, isNew: boolean): HTMLElement => (account ? h('span', 'sv-text--warn', L`vem de ${labelOf(account)}`) : h('span', 'sv-dim', isNew ? L`muda dentro da conta` : L`já está`));
  return h(
    'div',
    'pn-lines',
    h('div', 'pn-line', h('span', 'pn-thing', h('b', '', name), ' ', rarityChip(r, RARITIES[r] ?? String(r)), h('small', '', ` #${id} · ${L`nível ${level}`}${abilities.length > 0 ? ` · ${abilities.join(' + ')}` : ''}`)), origin(from, fresh)),
    ...pieces.map((piece) => h('div', 'pn-line', h('span', 'pn-thing', h('small', '', `${piece.slot}: `), piece.name, ' ', rarityChip(piece.r, RARITIES[piece.r] ?? String(piece.r)), h('small', '', ` #${piece.id}`)), origin(piece.from, piece.fresh))),
  );
}

function pairCard({ a, b, trades }: Pair, labelOf: (id: string) => string): HTMLElement {
  const side = (id: string, moves: readonly ValorOrgMove[]): Array<HTMLElement | null> => (moves.length === 0 ? [] : [h('span', 'pn-label', L`${labelOf(id)} envia`), ...moves.map(moveLine)]);
  return card(
    `${labelOf(a)} ⇄ ${labelOf(b)}`,
    trades.length === 1 ? L`1 troca` : L`${trades.length} trocas`,
    ...trades.map((trade, i) => h('div', 'pn-lines', trades.length > 1 ? h('b', '', L`Troca ${i + 1}`) : null, ...side(a, trade.a), ...side(b, trade.b))),
  );
}
