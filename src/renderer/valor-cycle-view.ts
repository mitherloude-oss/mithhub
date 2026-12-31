import type { ValorCycleBonus, ValorCycleOffers, ValorCycleOrder, ValorCyclePlan, ValorCycleReport, ValorCycleRound, ValorCycleStep } from '../shared/valor-cycle.js';
import type { ValorJobState } from '../shared/valoridle-jobs.js';
import type { ValorTradeRun } from '../shared/valor-trade.js';
import { h } from './eco-views.js';
import { compactNumber } from './format.js';
import { L } from './messages.js';
import { card, choices, compare, group, howItWorks, notice, progress, RARITIES, rarityChip, risk, thing, tiles } from './panel-parts.js';
import { teamName } from './valor-carry-view.js';
import { tradeCard, type TradeControls } from './valor-org-view.js';

const short = (value: number): string => compactNumber(value, document.documentElement.lang || 'pt-BR');
const line = (label: Node | string, value: Node | string): HTMLElement => h('div', 'pn-line', typeof label === 'string' ? h('span', '', label) : label, typeof value === 'string' ? h('b', '', value) : value);
const bare = (label: string): string => label.replace(/ Nv \d+$/, '');
const levelOf = (label: string): string => / Nv (\d+)$/.exec(label)?.[1] ?? '';
const percent = (value: number): string => `${Math.round(value * 100)}%`;
const signed = (value: number): string => `${value > 0 ? '+' : ''}${percent(value)}`;

/** The two ways to play an account; the choice is kept for each one. */
export function modeChoice(xp: boolean, pick: (xp: boolean) => void): HTMLElement {
  return choices([{ value: false, label: L`Análise padrão` }, { value: true, label: L`Foco no DPS e XP` }], xp, pick, L`Modo de análise`);
}

export interface CycleControls {
  labelOf: (id: string) => string;
  /** Null while the save is being read. */
  round: ValorCycleRound | null;
  offers: ValorCycleOffers | null;
  /** The hub is in the Market, for any account. */
  reading: boolean;
  job: ValorJobState | null;
  /** "Aplicar trocas no jogo" is on the screen for this answer. */
  applies: boolean;
  trading: ValorTradeRun | null;
  /** Accounts below that can lend heroes and pieces. */
  helped: boolean;
  accept: boolean;
  confirming: boolean;
  confirm: (on: boolean) => void;
  go: (order: ValorCycleOrder) => void;
  stop: () => void;
  look: (names: string[]) => void;
  open: (id: string) => void;
  /** What happened with a listing the person asked for. */
  seen: ReadonlyMap<string, string>;
  setAccept: (on: boolean) => void;
  trades: TradeControls;
}

function button(text: string, look: string, press: () => void, off = false): HTMLButtonElement {
  const one = h('button', `btn ${look} btn-sm`, text) as HTMLButtonElement;
  one.type = 'button';
  one.disabled = off;
  one.addEventListener('click', press);
  return one;
}

/** The numbers of the way to follow against spending nobody, at the same days. */
function verdict(report: ValorCycleReport): HTMLElement[] {
  const none = report.plans.find(({ id }) => id === 'nada')!;
  const other = [...report.plans].filter(({ id }) => id !== 'nada').sort((a, b) => (b.days[1]?.farm ?? 0) - (a.days[1]?.farm ?? 0))[0];
  const best = report.plans.find(({ id }) => id === report.best && id !== 'nada') ?? other;
  if (!best) {
    return [notice('plain', report.level >= report.stop ? L`${report.dps.name} já passou do nível ${report.stop}: daqui para a frente gastar apoio não compensa.` : L`Ninguém do time pode passar XP agora: estão fixos, com cadeado ou em expedição.`)];
  }
  const gain = (day: number): number => {
    const at = (plan: ValorCyclePlan): number => plan.days.find((one) => one.day === day)?.farm ?? 0;
    return at(none) > 0 ? at(best) / at(none) - 1 : 0;
  };
  const pays = report.best !== 'nada';
  const way = best.id === 'uma' ? L`uma rodada só` : L`rodadas até o nível ${report.stop}`;
  return [
    pays
      ? notice('good', L`Compensa: ${signed(gain(15))} de XP em 15 dias, com ${way}. Em 30 dias a diferença é de ${signed(gain(30))}: o ganho é chegar antes, não ficar maior no fim.`)
      : notice('warn', L`Não compensa gastar heróis agora: ${signed(gain(15))} de XP em 15 dias e ${signed(gain(30))} em 30, com ${way}.`),
    card(
      L`${report.dps.name}: sem gastar e com o ciclo`,
      L`nível ${report.level} hoje`,
      ...best.days.map((day, i) => {
        const plain = none.days[i];
        return tiles(compare(L`Nível em ${day.day} dias`, String(plain.level), String(day.level), day.level - plain.level), compare(L`XP lutada em ${day.day} dias`, short(plain.farm), short(day.farm), day.farm - plain.farm));
      }),
      h('div', 'pn-lines', line(L`Heróis gastos no total`, String(best.heroes)), line(L`Ouro em Transferências`, short(best.gold))),
      h('p', 'sv-dim', L`Estimativa, com o jogo aberto o dia todo. Diferença menor que 3% pode ser só sorte das lutas.`),
    ),
  ];
}

function stepLines(step: ValorCycleStep, labelOf: (id: string) => string): HTMLElement[] {
  const why = { mate: L`falta quem entre no lugar`, teams: L`é o único de outra equipe`, item: L`falta a Transferência` };
  return [
    line(h('span', '', h('span', 'sv-dim', L`Passa XP · `), thing(bare(step.fromLabel))), L`nível ${levelOf(step.fromLabel)}`),
    line(
      h('span', '', h('span', 'sv-dim', L`Entra no lugar · `), step.mate ? thing(bare(step.mate.label)) : step.name),
      step.blocked ? h('b', 'sv-text--warn', why[step.blocked]) : step.mate?.from ? L`vem de ${labelOf(step.mate.from)}` : L`nível ${levelOf(step.mate?.label ?? '')}`,
    ),
  ];
}

function jobCard(job: ValorJobState, stop: () => void): HTMLElement {
  const running = job.status === 'running' || job.status === 'waiting';
  return card(
    L`Rodada em andamento`,
    job.status === 'done' ? L`Pronto` : job.status === 'stopped' ? L`Parou` : job.status === 'waiting' ? L`Na fila` : L`${job.done} de ${job.total}`,
    running ? progress(job.done, job.total) : null,
    job.status === 'running' ? notice('warn', L`Não mexa nesta conta agora.`) : null,
    job.status === 'stopped' && job.error ? notice('warn', job.error) : null,
    ...job.lines.slice(-6).map((text) => h('p', 'sv-dim', text)),
    running ? h('div', 'vt-buttons', button(L`Parar`, 'btn-secondary', stop)) : null,
  );
}

/** Today's round: who gives, who comes in, what is missing, and the one button that does it all. */
function roundCards(report: ValorCycleReport, controls: CycleControls): Array<HTMLElement | null> {
  const { round, labelOf, job, trading } = controls;
  if (!round) return [card(L`Rodada de hoje`, null, h('p', 'sv-dim', L`Lendo a conta…`))];
  if (round.changed) return [notice('warn', L`${report.dps.name} não está mais no time do mapa: este plano é de outro time. Analise de novo antes de gastar alguém.`)];
  if (round.full) return [notice('good', L`A rodada de hoje já foi feita. Volte amanhã: gastar mais no mesmo dia enfraquece o time.`)];
  if (round.over) return [notice('good', L`${report.dps.name} chegou ao nível ${report.stop}: pare o ciclo aqui. Deixe no time os seus melhores apoios e não gaste mais ninguém.`)];
  if (round.steps.length === 0) return [notice('plain', L`Nada para passar hoje: os apoios do time ainda têm pouca XP. Volte amanhã.`)];
  const ready = round.steps.filter(({ blocked }) => blocked === null);
  const lacking = round.steps.filter(({ blocked }) => blocked === 'item').length;
  const busy = job?.status === 'running' || job?.status === 'waiting' || (trading !== null && trading.status !== 'done' && trading.status !== 'stopped');
  const order: ValorCycleOrder = {
    dpsId: round.dpsId,
    steps: ready.map(({ fromHeroId, fromLabel, leave, mate }) => ({ fromHeroId, fromLabel, leave, mateId: mate!.id, mateLabel: mate!.label, mateMark: mate!.mark, mateFrom: mate!.from })),
  };
  const far = ready.filter(({ mate }) => mate?.from).length;
  const last = ready.at(-1);
  return [
    card(
      L`Rodada de hoje`,
      last ? L`nível ${round.level} → ${last.levelAfter}` : null,
      ...round.steps.map((step) => h('div', 'pn-lines', ...stepLines(step, labelOf))),
      round.steps.some(({ blocked }) => blocked === 'teams') ? notice('warn', L`O jogo não deixa a defesa do PvP nem as Masmorras vazias. Coloque mais um herói lá e volte.`) : null,
      lacking > 0
        ? round.shop > 0
          ? notice('warn', L`Compre ${Math.min(lacking, round.shop)}× Transferência de EXP 30% na Loja do jogo, por ${short(round.gold)} de ouro cada. O hub não compra.`)
          : notice('plain', L`A Loja já vendeu as Transferências de 30% de hoje. Ela volta a vender à meia-noite de Brasília.`)
        : null,
      ...(ready.length === 0 || busy
        ? []
        : controls.confirming
          ? [
              h('p', '', L`Com um clique o hub faz tudo, nesta ordem:`),
              far > 0 ? h('p', '', controls.accept ? L`Traz ${far} das suas outras contas e confirma a troca. Custa 1 diamante de cada conta por troca.` : L`Traz ${far} das suas outras contas. Você confirma a troca no jogo. Custa 1 diamante de cada conta por troca.`) : null,
              ...ready.map((step) => h('p', '', L`Põe ${bare(step.mate!.label)} no lugar de ${bare(step.fromLabel)}, com as mesmas peças, pet e habilidades, e passa a XP para ${report.dps.name}.`)),
              ...ready.filter(({ leave }) => leave.length > 0).map(({ fromLabel, leave }) => notice('warn', L`${bare(fromLabel)} sai também de: ${leave.map(teamName).join(', ')}. Depois coloque outro herói lá.`)),
              notice('bad', L`Não tem volta: o jogo apaga ${ready.map(({ fromLabel }) => fromLabel).join(L` e `)}.`),
              risk(L`Por sua conta e risco: os termos do ValorIdle proíbem robôs, e a conta pode ser bloqueada.`, L`O hub vai apertar os botões do jogo por você, só para o que está nesta lista. Se algo estiver diferente na hora, ele para sem gastar.`),
              h('div', 'vt-buttons', button(L`Aceito o risco, fazer a rodada`, 'btn-primary', () => {
                controls.confirm(false);
                controls.go(order);
              }), button(L`Cancelar`, 'btn-secondary', () => controls.confirm(false))),
            ]
          : [h('div', 'vt-buttons', button(ready.length === 1 ? L`Fazer a rodada (1 herói)` : L`Fazer a rodada (${ready.length} heróis)`, 'btn-primary', () => controls.confirm(true)))]),
      h('p', 'sv-dim', L`Quer guardar alguém? Marque em "Heróis fixos", aqui embaixo.`),
    ),
  ];
}

/** Who can be bought to take the places left: the hub shows the listing, the person buys. */
function marketCard({ least }: ValorCycleReport, { round, offers, reading, look, open, seen }: CycleControls): HTMLElement | null {
  const names = [...new Set((round?.steps ?? []).filter(({ blocked }) => blocked === 'mate').map(({ name }) => name))];
  if (names.length === 0) return null;
  const rows = (offers?.rows ?? []).filter(({ name }) => names.includes(name));
  return card(
    L`Quem comprar no Mercado`,
    names.join(', '),
    h('p', 'sv-dim', L`Serve do Épico para cima com potencial ${least} ou mais, mesmo nível 1. Com menos potencial, o ciclo rende menos do que esta tela diz.`),
    ...rows.map((row) =>
      h(
        'div',
        'pn-lines',
        line(h('span', '', h('b', '', bare(row.name)), ' ', rarityChip(row.r, RARITIES[row.r] ?? '')), h('b', '', row.cur === 'dia' ? `💎 ${short(row.price)}` : L`${short(row.price)} de ouro`)),
        line(h('span', 'sv-dim', `${row.info} · ${L`potencial ${row.pot}`}`), button(L`Abrir anúncio`, 'btn-secondary', () => open(row.id), reading)),
        seen.get(row.id) ? h('p', 'sv-dim', seen.get(row.id)!) : null,
      ),
    ),
    offers && rows.length === 0 ? notice('plain', L`Nenhum anúncio desses heróis entre os mais novos. Tente mais tarde.`) : null,
    h('div', 'vt-buttons', button(reading ? L`Lendo o Mercado…` : rows.length > 0 ? L`Procurar de novo` : L`Procurar o mais barato`, rows.length > 0 ? 'btn-secondary' : 'btn-primary', () => look(names), reading)),
    h('p', 'sv-dim', L`O hub abre o anúncio e para aí: quem compra é você.`),
  );
}

/** The EXP bonus of the team, how far it is from the limit and the way to get there. */
function bonusCard(bonus: ValorCycleBonus, applies: boolean): HTMLElement {
  const { limit, now, who, pet, change, outside } = bonus;
  const full = now >= limit - 0.005;
  const boss = (value: number): string => (value > 0 ? String(value) : L`nenhum`);
  return card(
    L`Bônus de XP das peças e do pet`,
    `${percent(now)} + ${percent(pet)}`,
    h('div', 'pn-lines', line(who ? L`Peças de ${who}` : L`Nenhuma peça de XP no time`, `${percent(now)} / ${percent(limit)}`), line(L`Pet de XP`, pet > 0 ? percent(pet) : L`nenhum`)),
    ...(change
      ? [
          notice('good', L`Só com o que a conta já tem: ${signed(change.gain)} de XP por minuto. As peças de XP vão para ${change.to}.`),
          h('div', '', ...change.lines.map((text) => h('p', '', text))),
          tiles(compare(L`Último chefe que vence`, boss(change.boss[0]), boss(change.boss[1]), change.boss[1] - change.boss[0])),
          h('p', 'sv-dim', applies ? L`Use o botão "Aplicar trocas no jogo", embaixo. Faça isto antes da rodada.` : L`Analise de novo para poder aplicar no jogo.`),
        ]
      : []),
    outside ? notice('plain', L`Com peças paradas nas outras contas, ${outside.to} chega a ${percent(outside.total)}: ${outside.pieces.join(', ')}.`) : null,
    full
      ? notice('good', L`As peças já estão no teto: mais peça de XP não muda nada.`)
      : !change && !outside
        ? notice('plain', L`Faltam ${percent(limit - now)} para o teto. Vale procurar no Mercado uma peça com "EXP" para o mesmo herói: só conta o herói que tem mais.`)
        : null,
    pet === 0 && !change?.pet ? h('p', 'sv-dim', L`Um pet com bônus de XP soma por fora do teto. Só o maior conta.`) : null,
  );
}

function acceptCard(on: boolean, set: (on: boolean) => void): HTMLElement {
  const box = h('input', '') as HTMLInputElement;
  box.type = 'checkbox';
  box.checked = on;
  box.addEventListener('change', () => set(box.checked));
  return card(
    L`Trocas entre as minhas contas`,
    on ? L`confirmadas pelo hub` : L`você confirma`,
    h('label', 'pn-line pn-tick', h('span', '', box, ' ', L`Confirmar as trocas entre as minhas contas`), h('span', '', '')),
    risk(L`Deixar o hub confirmar é por sua conta e risco.`, L`Com isto ligado, depois da sua aprovação o hub também aperta "Confirmar troca" nas duas contas. Só aperta se os dois lados estiverem exatamente como você aprovou. Os termos do ValorIdle proíbem robôs e várias contas para fortalecer uma, e as contas podem ser bloqueadas.`),
  );
}

export function cycleView(report: ValorCycleReport, controls: CycleControls): Array<HTMLElement | null> {
  const { job, trading, trades, labelOf } = controls;
  const pays = report.best !== 'nada';
  const once = report.best === 'uma' && report.spent.total >= (report.plans.find(({ id }) => id === 'uma')?.heroes ?? 1);
  const possible = report.plans.length > 1 || report.spent.total > 0;
  const round = [...roundCards(report, controls), marketCard(report, controls)];
  const mine = trading !== null && trading.plan === 'cycle' && trading.main === trades.main;
  const moving = mine && !report.pieces && (trading.status === 'placing' || trading.status === 'confirm' || trading.status === 'dressing');
  return [
    ...verdict(report),
    job ? jobCard(job, controls.stop) : null,
    mine && !report.pieces && trading.error ? notice('warn', trading.error) : null,
    moving
      ? card(
          L`Rodada em andamento`,
          trading.at > 0 ? `${trading.at}/${trading.total}` : null,
          trading.status === 'confirm'
            ? notice('warn', h('b', '', L`Sua vez: confira e clique em "Confirmar troca" em ${labelOf(trading.a)} e em ${labelOf(trading.b)}.`))
            : h('p', '', trading.a ? L`Colocando as peças na troca de ${labelOf(trading.a)} com ${labelOf(trading.b)}…` : L`Preparando…`),
          h('div', 'vt-buttons', button(L`Parar`, 'btn-secondary', controls.stop)),
        )
      : null,
    ...(!possible ? [] : once ? [notice('good', L`A rodada deste plano já foi feita. Analise de novo daqui a alguns dias.`)] : pays ? round : [group(L`Fazer uma rodada mesmo assim`, round.filter((one) => one !== null), controls.confirming)]),
    report.bonus ? bonusCard(report.bonus, controls.applies) : null,
    ...(report.pieces ? [tradeCard(trades, report.pieces.moves, labelOf)] : []),
    controls.helped ? acceptCard(controls.accept, controls.setAccept) : null,
    howItWorks(
      L`Todo herói do time ganha a XP inteira de cada luta. O apoio treinado passa 30% da XP dele para o DPS e some. Um igual, nível 1, entra no lugar com as mesmas peças e sobe rápido, porque luta no mesmo time.`,
      L`O bônus que o apoio dá quase não muda com o nível dele. Por isso trocar custa pouco no começo.`,
      L`Perto do nível ${report.stop} cada nível do DPS fica caro, e o apoio treinado já faz boa parte do dano. A partir daí o ciclo perde, e o hub manda parar.`,
      L`São no máximo 2 por dia, com Transferência de 30%, que se compra com ouro. As de 50% e 80% custam diamante e ficam de fora.`,
      L`Enquanto o ciclo continua, entra a cópia mais fraca que você tem. Na última rodada entra a melhor, porque ela fica.`,
    ),
  ];
}
