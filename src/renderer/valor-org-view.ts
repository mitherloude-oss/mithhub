import type { ValorOrgAccount, ValorOrgFeed, ValorOrgHero, ValorOrgMove, ValorOrgReport } from '../shared/valor-org.js';
import { h } from './eco-views.js';
import { L } from './messages.js';
import { card, choices, compare, group, howItWorks, notice, progress, RARITIES, rarityChip, risk, tiles } from './panel-parts.js';
import type { ValorTradeChoice, ValorTradePlanKind, ValorTradeRef, ValorTradeRun, ValorTradeStep } from '../shared/valor-trade.js';
import { moveLine, percent, placesOf, points, short } from './valor-alt-view.js';

/** A hero this far below the level of the team is told as one to level up. */
const LOW_LEVEL = 10;

const keyOf = ({ from, kind, id }: ValorOrgMove): string => `${from} ${kind}:${id}`;

/** What the person can ask of the trades, and how the round goes. */
export interface TradeControls {
  /** The plan these trades are of, and its first account: the round of another one is not told here as its own. */
  plan: ValorTradePlanKind;
  main: string;
  run: ValorTradeRun | null;
  /** Each thing that can be asked, already planned with the fewest diamonds; and the one on the screen. */
  choices: readonly ValorTradeChoice[];
  step: ValorTradeStep | null;
  /** The person let the hub confirm the trades between their accounts. */
  accept: boolean;
  pick: (step: ValorTradeStep) => void;
  start: (step: ValorTradeStep) => void;
  stop: () => void;
}

const isGoing = (run: ValorTradeRun | null): boolean => run !== null && run.status !== 'done' && run.status !== 'stopped';

/** `teams`: there is still something to trade for a team, so the leftovers go along with it. */
function stepName(step: ValorTradeStep, teams: boolean): string {
  if (step === 'main') return L`Conta principal`;
  if (step === 'team') return L`Todos os times`;
  if (step === 'spareTop') return teams ? L`Times + sobras Míticas` : L`Sobras Míticas ou melhores`;
  return teams ? L`Times + todas as sobras` : L`Todas as sobras`;
}

/** The one the person picked, while it still has something to trade. */
const chosenOf = ({ choices: all, step }: TradeControls): ValorTradeChoice | null => all.find((one) => one.step === step) ?? all[0] ?? null;

/** Who presses the last button, said wherever a trade starts. */
const whoConfirms = (accept: boolean): string => (accept ? L`O hub também confirma nas duas contas, porque você ligou isso em "Passar XP", "Ciclo de apoios".` : L`Você só confere e confirma nas duas contas, no jogo.`);

/** The terms, for the trades between accounts. */
export const tradeRisk = (title: string, accept: boolean): HTMLElement => risk(title, `${accept ? L`O app coloca tudo na troca e confirma por você.` : L`O app só coloca: quem confirma cada troca é você, no jogo.`} ${L`Os termos do ValorIdle proíbem robôs e várias contas para ganhar vantagem, e a punição pode chegar ao fechamento da conta. Na dúvida, pergunte ao suporte do jogo antes.`}`);

/** The round of trades: the hub places the things, the person confirms in the game. */
export function tradeCard(controls: TradeControls, moves: readonly ValorOrgMove[], labelOf: (id: string) => string): HTMLElement {
  const { plan, main, run, start, stop, pick, accept } = controls;
  const experience = plan === 'xp';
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
  const last = run !== null && run.plan === plan && run.main === main ? run : null;
  const chosen = chosenOf(controls);
  const teams = controls.choices.some(({ trades }) => trades.some(({ aGives, bGives }) => [...aGives, ...bGives].some(({ move }) => !moves[move].spare)));
  return card(
    L`Montar as trocas`,
    null,
    last?.error ? notice('warn', last.error) : last?.status === 'done' ? notice('good', last.step === 'apply' ? L`Pronto: os times estão montados.` : L`Pronto: as trocas foram feitas.`) : last?.status === 'stopped' ? notice('warn', L`Parei onde você pediu. Dá para continuar daqui.`) : null,
    h('p', 'sv-dim', [plan === 'cycle' ? L`Eu abro a troca e coloco as peças.` : experience ? L`Eu tiro os heróis do time, abro a troca e coloco todos.` : L`Eu solto as peças, abro a troca e coloco tudo.`, whoConfirms(accept), plan === 'cycle' ? L`Quando chegarem, monte o plano de novo para vestir.` : experience ? L`No fim, monto o time de quem mandou.` : L`No fim, equipo os times.`].join(' ')),
    controls.choices.length > 1 && chosen ? choices(controls.choices.map(({ step }) => ({ value: step, label: stepName(step, teams) })), chosen.step, pick, L`O que trocar`) : null,
    chosen ? costOf(chosen, labelOf) : null,
    h(
      'div',
      'vt-buttons',
      chosen ? button(chosen.trades.length === 1 ? L`Montar 1 troca` : L`Montar ${chosen.trades.length} trocas`, 'btn-primary', () => start(chosen.step)) : null,
      plan === 'cycle' ? null : button(experience ? L`Montar o time de quem mandou` : last || chosen ? L`Equipar com o que já chegou` : L`Equipar os times`, 'btn-secondary', () => start('apply')),
    ),
  );
}

/** What the trades cost to each account, and what was spared. */
function costOf({ trades, cost, saved, rides }: ValorTradeChoice, labelOf: (id: string) => string): HTMLElement {
  const spent = cost.reduce((sum, [, diamonds]) => sum + diamonds, 0);
  return h(
    'div',
    'pn-lines',
    h('div', 'pn-line', h('b', '', trades.length === 1 ? L`1 troca` : L`${trades.length} trocas`), h('b', '', `💎 ${spent}`)),
    ...cost.map(([id, diamonds]) => h('div', 'pn-line', h('span', '', labelOf(id)), h('span', 'sv-dim', `💎 ${diamonds}`))),
    saved > 0 ? notice('good', L`Já economiza ${2 * saved} diamantes: peças passam por outra conta para encher as trocas.`) : null,
    rides > 0 ? h('p', 'sv-dim', rides === 1 ? L`1 sobra vai no espaço vazio de uma troca, sem custo.` : L`${rides} sobras vão no espaço vazio das trocas, sem custo.`) : null,
    h('p', 'sv-dim', L`Cada troca leva até 4 peças de cada lado e custa 1 diamante de cada conta.`),
  );
}

/** Every account organized in one go: how each one ends, the trades that take it there and what is left over. */
export function orgView(report: ValorOrgReport, gone: readonly string[], closed: readonly string[], labelOf: (id: string) => string, trades: TradeControls): Array<HTMLElement | null> {
  // The other answer may have asked for other things: only what this one moves counts.
  const asked = new Set(report.moves.map(keyOf));
  const done = new Set(gone.filter((key) => asked.has(key)));
  const main = report.accounts[0].profileId;
  const chosen = chosenOf(trades);
  const left = (chosen?.trades ?? []).flatMap(({ aGives, bGives }) => [...aGives, ...bGives]).filter(({ then }) => !then).map(({ move }) => report.moves[move]);
  const isSpare = ({ aGives, bGives }: ValorTradeChoice['trades'][number]): boolean => [...aGives, ...bGives].every(({ move }) => report.moves[move].spare);
  const steps = (chosen?.trades ?? []).map((trade, i) => ({ spare: isSpare(trade), card: tradeLines(trade, i + 1, report.moves, labelOf) }));
  const [forTeams, onlySpare] = [steps.filter(({ spare }) => !spare), steps.filter(({ spare }) => spare)];
  const noVip = report.accounts.filter(({ vip }) => !vip).map(({ profileId }) => labelOf(profileId));
  const total = report.moves.length;
  const refined = left.filter((move) => move.spare && move.kind === 'item' && move.refine > 0).length;
  const inUse = left.some(({ uses, wornBy }) => uses.length > 0 || wornBy);
  return [
    closed.length > 0 ? notice('warn', L`Não entraram nesta análise: ${closed.map(labelOf).join(', ')}.`) : null,
    noVip.length > 0 && total > 0 ? notice('warn', L`O jogo só deixa trocar entre contas com VIP. Sem VIP agora: ${noVip.join(', ')}.`) : null,
    total === 0 ? notice('good', L`As contas já estão bem divididas: não há nada para trocar.`) : null,
    total > 0 ? tradeCard(trades, report.moves, labelOf) : null,
    total > 0 ? balance(report) : null,
    h('h3', 'pn-title', L`Como cada conta fica`),
    ...report.accounts.map((account, at) => accountCard(account, at, report.moves, labelOf)),
    ...(total === 0
      ? []
      : [
          h('h3', 'pn-title', L`Trocas, na ordem de fazer`, h('span', 'pn-count', String(steps.length))),
          done.size > 0 ? card(L`Já saíram da conta de origem`, `${done.size}/${total}`, progress(done.size, total)) : null,
          inUse ? h('p', 'sv-dim', L`O que está em amarelo precisa sair do herói ou da equipe antes de transferir.`) : null,
          steps.length === 0 ? notice('good', L`Nenhuma troca pendente.`) : null,
          ...forTeams.map(({ card: one }) => one),
          ...(left.some(({ spare }) => spare)
            ? [
                group(L`Trocas só com sobras`, onlySpare.map(({ card: one }) => one)),
                h('p', 'sv-dim', L`Sobra é Lendário ou melhor que nenhum time usa. Junte tudo em ${labelOf(main)} para combinar: a garantia conta só os erros daquela conta. Antes, veja no Mercado se algo vale mais vendido.`),
                refined > 0 ? notice('warn', L`${refined} dessas sobras são itens refinados: o "Combinar todos" do jogo pula os refinados.`) : null,
              ]
            : []),
          tradeRisk(L`Transferir não tem desfazer: para voltar, só com outra troca.`, trades.accept),
        ]),
    howItWorks(
      L`A primeira conta monta o melhor time com tudo que existe em todas. A segunda monta com o que sobrou, e assim por diante, na ordem dos perfis.`,
      L`O que tem Selo de Valor, está bloqueado ou sem certificado não muda de conta: só disputa vaga no time da própria conta.`,
      L`O que uma conta usa só no PvP, na Torre ou em expedição não conta como sobra.`,
      L`O ganho de cada conta inclui o que ela já podia melhorar sozinha.`,
      L`Para gastar menos diamantes, a peça que rende pouco fica de fora quando abriria uma troca só para ela, e uma peça pode passar por outra conta até chegar. Siga a ordem da lista.`,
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

function accountCard({ profileId, team, score, level, bag, held, feeds, thrift }: ValorOrgAccount, at: number, moves: readonly ValorOrgMove[], labelOf: (id: string) => string): HTMLElement {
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
    thrift ? h('p', 'sv-dim', thrift.trades === 1 ? L`Poupou 1 troca: ${thrift.pieces} peças das outras contas rendiam pouco para o que custam.` : L`Poupou ${thrift.trades} trocas: ${thrift.pieces} peças das outras contas rendiam pouco para o que custam.`) : null,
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
  // With none in the bag, only the ones that gold buys.
  const shown = owned.length > 0 ? owned : options.filter(({ percent }) => percent <= 30);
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

/** One trade: what each side gives, and what only passes through on its way to a third account. */
export function tradeLines({ a, b, aGives, bGives }: ValorTradeChoice['trades'][number], at: number, moves: readonly ValorOrgMove[], labelOf: (id: string) => string): HTMLElement {
  const line = ({ move, then, origin }: ValorTradeRef): HTMLElement => moveLine(moves[move], then ? L`depois segue para ${labelOf(then)}` : origin ? L`veio de ${labelOf(origin)}` : '');
  const side = (id: string, list: readonly ValorTradeRef[]): Array<HTMLElement | null> => (list.length === 0 ? [] : [h('span', 'pn-label', L`${labelOf(id)} envia`), ...list.map(line)]);
  return card(`${labelOf(a)} ⇄ ${labelOf(b)}`, L`Troca ${at}`, h('div', 'pn-lines', ...side(a, aGives), ...side(b, bGives)));
}
