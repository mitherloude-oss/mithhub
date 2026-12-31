import type { ValorBaseSlot } from '../shared/valor-base.js';
import type { ValorCarryGive, ValorCarryHero, ValorCarryReport, ValorCarryTeam } from '../shared/valor-carry.js';
import type { ValorFixable, ValorFixedChoice } from '../shared/valor-fixed.js';
import type { ValorCarryHelp } from '../shared/valor-help.js';
import { h } from './eco-views.js';
import { compactNumber } from './format.js';
import { L } from './messages.js';
import { card, compare, group, howItWorks, notice, thing, tiles } from './panel-parts.js';
import { tradeCard, tradeLines, tradeRisk, type TradeControls } from './valor-org-view.js';

const short = (value: number): string => compactNumber(value, document.documentElement.lang || 'pt-BR');
const line = (label: Node | string, value: Node | string): HTMLElement => h('div', 'pn-line', typeof label === 'string' ? h('span', '', label) : label, typeof value === 'string' ? h('b', '', value) : value);
export const teamName = (team: ValorCarryTeam | 'dun'): string => ({ dun: L`Masmorras`, gbt: L`Boss da Guild`, twt: L`Torre`, atk: L`PvP ataque`, def: L`PvP defesa` })[team];
/** "Rey Mítico Nv 175" without the level, that is told apart. */
const bare = (label: string): string => label.replace(/ Nv \d+$/, '');

/** The heroes of the accounts below: how to name an account, and the trades that bring them. */
export interface CarryHelpControls {
  labelOf: (id: string) => string;
  trades: TradeControls;
  gone: readonly string[];
}

/** What to buy, adding up the ones of the same size. */
function shopping(gives: readonly ValorCarryGive[]): Array<{ percent: number; count: number; gold: number }> {
  const sizes = [...new Set(gives.filter(({ gold }) => gold > 0).map(({ percent }) => percent))].sort((a, b) => b - a);
  return sizes.map((percent) => {
    const rows = gives.filter((give) => give.percent === percent && give.gold > 0);
    return { percent, count: rows.length, gold: rows.reduce((sum, { gold }) => sum + gold, 0) };
  });
}

const numbered = (number: number, title: string): HTMLElement => h('span', '', h('i', 'pn-order', String(number)), title);

function heroLine(hero: ValorCarryHero, carries: boolean): HTMLElement {
  return line(thing(bare(hero.label)), h('b', carries ? 'sv-text--good' : '', hero.after > hero.level ? L`nível ${hero.level} → ${hero.after}` : L`nível ${hero.level}`));
}

/** The formation to copy, with who of the account takes each place and what is missing. */
export function carryBase(base: readonly ValorBaseSlot[]): HTMLElement {
  const or = (names: readonly string[]): string => (names.length > 1 ? L`${names.slice(0, -1).join(', ')} ou ${names[names.length - 1]}` : names[0]);
  const place = { carry: L`DPS`, support: L`Apoio`, fifth: L`5ª vaga` };
  const [carry] = base;
  const row = ({ place: at, wants, hero }: ValorBaseSlot): HTMLElement =>
    line(
      h('span', '', h('span', 'sv-dim', `${place[at]} · `), hero ? thing(bare(hero.label)) : or(wants)),
      h('b', hero?.inTeam ? 'sv-text--good' : 'sv-text--warn', !hero ? L`falta` : hero.inTeam ? L`no time` : L`parado, nível ${hero.level}`),
    );
  const alert = !carry.hero ? L`Esta conta não tem DPS Épico ou melhor. Procure ${or(carry.wants)}.` : !carry.hero.inTeam ? L`O time está sem DPS. ${bare(carry.hero.label)} está parado na conta e pode carregar.` : null;
  return card(
    L`Formação base do topo`,
    L`${base.filter(({ hero }) => hero?.inTeam).length} de ${base.length} no time`,
    h('div', 'pn-lines', ...base.map(row)),
    alert ? notice('warn', alert) : null,
    h('p', 'sv-dim', L`5ª vaga: o Koda passa mais chefe e a Isa rende mais XP. O tanque fica só enquanto o DPS não está uns 100 níveis acima do time.`),
  );
}

/** Who stays: a hero with the box on never turns into EXP. The seal is lost with the hero, so those start on. */
export function fixedCard(heroes: readonly ValorFixable[], choice: ValorFixedChoice, change: (choice: ValorFixedChoice) => void): HTMLElement {
  const on = ({ id, seal }: ValorFixable): boolean => choice.on.includes(id) || (seal && !choice.off.includes(id));
  const row = (hero: ValorFixable): HTMLElement => {
    const box = h('input', '') as HTMLInputElement;
    box.type = 'checkbox';
    box.checked = on(hero);
    box.addEventListener('change', () => {
      const without = (ids: readonly number[]): number[] => ids.filter((id) => id !== hero.id);
      change(box.checked ? { on: [...without(choice.on), hero.id], off: without(choice.off) } : { on: without(choice.on), off: hero.seal ? [...without(choice.off), hero.id] : without(choice.off) });
    });
    const level = / Nv (\d+)$/.exec(hero.label)?.[1] ?? '';
    return h('label', 'pn-line pn-tick', h('span', '', box, ' ', thing(bare(hero.label)), hero.seal ? h('small', 'pn-tick-note sv-dim', L`Selo de Valor`) : null), h('span', 'sv-dim', L`nível ${level}`));
  };
  const [team, others] = [heroes.filter(({ inTeam }) => inTeam), heroes.filter(({ inTeam }) => !inTeam)];
  const count = heroes.filter(on).length;
  return card(
    L`Heróis fixos`,
    count === 1 ? L`1 marcado` : L`${count} marcados`,
    h('p', 'sv-dim', L`Quem está marcado nunca vira XP nem entra no Combinar. Quem tem Selo de Valor já vem marcado, porque o selo some junto com o herói.`),
    h('div', 'pn-lines', ...team.map(row)),
    others.length > 0 ? group(L`Fora do time`, others.map(row)) : null,
    choice.on.length + choice.off.length > 0 ? h('p', 'sv-dim', L`Mudou aqui? Monte o plano de novo.`) : null,
  );
}

/** Why the top of the server plays this way, measured in the game's own code. */
export function carryWhy(): HTMLElement | null {
  return howItWorks(
    L`O inimigo bate em quem está na frente. Um tanque muitos níveis abaixo do DPS morre num golpe só, então quem segura a luta é o próprio DPS.`,
    L`O bônus que o apoio dá quase não muda com o nível dele. O dano e a vida do DPS, sim: crescem uns 2,5% por nível.`,
    L`Todo herói do time ganha a XP inteira de cada luta. A Transferência passa parte dela para um só, e por isso o DPS do topo está tão acima do resto.`,
    L`A curandeira do topo entra pelo bônus de dano, não pela cura. E o tanque só sobra quando o DPS passa uns 100 níveis do time: antes disso ele ainda ajuda.`,
    L`No Top 40 da Fronteira, em 27/12, 37 times tinham um DPS só e 24 jogavam sem tanque.`,
  );
}

/** What sending costs to each account, and whether it pays when all are added up. */
function helpCost({ alone, accounts }: ValorCarryHelp, week: number, labelOf: (id: string) => string): HTMLElement[] {
  const measured = accounts.flatMap(({ loss }) => (loss ? [loss] : []));
  const lost = measured.reduce((sum, { same, week: after }) => sum + same.xp - after.xp, 0);
  const net = week - (alone?.xp ?? 0) - lost;
  return [
    ...accounts.map(({ profileId, loss }) =>
      card(
        L`O que muda em ${labelOf(profileId)}`,
        L`manda XP`,
        loss ? tiles(compare(L`XP/min hoje`, short(loss.today.xp), short(loss.after.xp), loss.after.xp - loss.today.xp), compare(L`XP/min em 7 dias`, short(loss.same.xp), short(loss.week.xp), loss.week.xp - loss.same.xp)) : notice('warn', L`Não consegui medir o antes e depois desta conta.`),
        loss ? h('p', 'sv-dim', L`Sem os heróis que saem e já com o melhor time que sobra.`) : null,
      ),
    ),
    !alone || measured.length < accounts.length || measured.length === 0
      ? notice('plain', L`A soma das contas não aparece porque faltou medir uma delas.`)
      : net >= 0
        ? notice('good', L`Somando as contas, em 7 dias são ${short(net)}/min a mais do que sem a ajuda.`)
        : notice('warn', L`Somando as contas, em 7 dias são ${short(-net)}/min a menos: esta fica mais forte, mas quem manda perde mais.`),
  ];
}

/** Who could not come, and why. Closed, unless nobody came: then it is the answer. */
function heldBack(held: ValorCarryHelp['held'], labelOf: (id: string) => string): HTMLElement | null {
  const why = { seal: L`Selo de Valor`, fixed: L`marcado como fixo`, lock: L`está com cadeado`, only: L`não tem outro igual lá` };
  return group(L`Quem não pode sair das outras contas`, [
    ...held.map((one) => line(h('span', '', h('span', 'sv-dim', `${labelOf(one.profileId)} · `), thing(bare(one.label))), why[one.why])),
    held.some((one) => one.why === 'lock') ? h('p', 'sv-dim', L`Quem está com cadeado pode entrar no plano: tire o cadeado no jogo e monte de novo.`) : null,
  ]);
}

/** The plan, step by step. The changes of the team and the transfers themselves are drawn by who has the buttons. */
export function carryView(report: ValorCarryReport, changes: number, stage: HTMLElement | null, controls: CarryHelpControls | null = null): Array<HTMLElement | null> {
  const { plan, today, same, other, pays } = report;
  const help = controls && report.help ? report.help : null;
  const labelOf = (id: string): string => controls?.labelOf(id) ?? id;
  const { carrier, gives } = plan;
  const out: Array<HTMLElement | null> = [];
  const boss = (value: number): string => (value > 0 ? String(value) : L`nenhum`);
  if (!pays) out.push(notice('warn', L`Hoje não compensa: em 7 dias o time atual rende quase o mesmo. Não gaste heróis por este plano.`));
  out.push(
    card(
      L`Quem carrega`,
      L`nível ${carrier.level} → ${carrier.after}`,
      h('p', '', thing(bare(carrier.label))),
      tiles(compare(L`XP/min em 1 dia`, short(today.xp), short(plan.day.xp), plan.day.xp - today.xp), compare(L`Último chefe que vence`, boss(today.boss), boss(plan.day.boss), plan.day.boss - today.boss)),
      h('div', 'pn-lines', line(L`Em 7 dias, seguindo o plano`, L`nível ${carrier.week} · ${short(plan.week.xp)}/min`), help?.alone ? line(L`Em 7 dias, só com a XP desta conta`, L`${short(help.alone.xp)}/min`) : null, line(L`Em 7 dias, com o time de hoje`, L`${short(same.xp)}/min`)),
      h('p', 'sv-dim', L`Com o nível e o refino de verdade de cada um. Os 7 dias são uma estimativa, com o jogo aberto o dia todo.`),
    ),
  );
  let step = 0;
  const leaving = (rows: ReadonlyArray<Pick<ValorCarryGive, 'fromLabel' | 'from' | 'leave'>>): HTMLElement =>
    card(
      numbered((step += 1), L`Tire das outras equipes`),
      null,
      h('div', 'pn-lines', ...rows.map(({ fromLabel, from, leave }) => line(h('span', '', from ? h('span', 'sv-dim', `${labelOf(from)} · `) : null, thing(bare(fromLabel))), leave.map(teamName).join(', ')))),
      h('p', 'sv-dim', L`No jogo, abra o herói e use "Tirar de todas as equipes". Depois coloque outro no lugar.`),
    );
  const busy = gives.filter(({ leave }) => leave.length > 0);
  // The game trades only who is in no team: those first, then the trades, and only then what is of this account.
  const [whole, guest] = help ? [plan.whole, plan.guest] : [];
  const travels = whole && !controls?.gone.includes(whole.key) ? [{ fromLabel: carrier.label, from: whole.from, leave: whole.leave }, { fromLabel: whole.back, from: '', leave: whole.backLeave }].filter(({ leave }) => leave.length > 0) : [];
  const far = [...travels, ...busy.filter(({ from, key }) => from && !controls?.gone.includes(key))];
  if (help && far.length > 0) out.push(leaving(far));
  if (help && controls && help.trades.moves.length > 0) {
    const [chosen] = controls.trades.choices;
    const noVip = [...(help.mainVip ? [] : [controls.trades.main]), ...help.accounts.filter(({ vip }) => !vip).map(({ profileId }) => profileId)];
    out.push(
      card(
        numbered((step += 1), L`Traga os heróis`),
        null,
        h('div', 'pn-lines', whole ? line(h('span', '', h('span', 'sv-dim', `${labelOf(whole.from)} · `), thing(bare(carrier.label))), controls.gone.includes(whole.key) ? h('b', 'sv-text--good', L`já saiu de lá`) : whole.back ? L`vem inteiro, volta ${bare(whole.back)}` : L`vem inteiro`) : null, guest ? line(h('span', '', h('span', 'sv-dim', `${labelOf(guest.from)} · `), thing(bare(guest.label))), controls.gone.includes(guest.key) ? h('b', 'sv-text--good', L`já saiu de lá`) : L`entra no lugar do tanque`) : null, ...gives.filter(({ from }) => from).map((give) => line(h('span', '', h('span', 'sv-dim', `${labelOf(give.from)} · `), thing(bare(give.fromLabel))), controls.gone.includes(give.key) ? h('b', 'sv-text--good', L`já saiu de lá`) : give.back ? L`volta ${bare(give.back)}` : L`fica outro igual lá`))),
        noVip.length > 0 ? notice('warn', L`O jogo só deixa trocar entre contas com VIP. Sem VIP agora: ${noVip.map(labelOf).join(', ')}.`) : null,
      ),
      tradeCard(controls.trades, help.trades.moves, labelOf),
    );
    if (chosen) out.push(group(L`O que vai em cada troca`, chosen.trades.map((trade, i) => tradeLines(trade, i + 1, help.trades.moves, labelOf))));
  }
  const buy = shopping(gives.filter(({ day }) => !day));
  const later = shopping(gives.filter(({ day }) => day));
  if (buy.length + later.length > 0) {
    out.push(
      card(
        numbered((step += 1), L`Compre na Loja, com ouro`),
        short([...buy, ...later].reduce((sum, { gold }) => sum + gold, 0)),
        h('div', 'pn-lines', ...buy.map(({ percent, count, gold }) => line(L`${count}× Transferência de EXP ${percent}%`, short(gold))), ...later.map(({ percent, count, gold }) => line(L`Amanhã: ${count}× Transferência de EXP ${percent}%`, short(gold)))),
        h('p', 'sv-dim', L`O hub não compra. A Loja tem limite por dia.`),
      ),
    );
  }
  out.push(
    card(
      numbered((step += 1), changes > 0 ? L`Troque o time` : L`O time fica como está`),
      changes > 0 ? L`${changes} mudanças` : null,
      h('div', 'pn-lines', ...plan.team.map((hero) => heroLine(hero, hero.id === carrier.id))),
      changes > 0 && gives.some(({ inTeam }) => inTeam) ? notice('warn', L`Troque antes de passar a XP: o jogo não deixa usar quem está no time.`) : null,
    ),
  );
  const near = busy.filter(({ from }) => !from);
  if (near.length > 0) out.push(leaving(near));
  const slower = plan.now.ahead.frontier > 0 && plan.day.ahead.xp < plan.day.xp * 0.97;
  out.push(
    card(
      numbered((step += 1), L`Farme na fase ${plan.day.stage}`),
      L`${short(plan.day.xp)}/min`,
      slower ? notice('warn', L`Não passe chefe agora: a XP das fases de trás cai quando a fronteira anda. Passando até a ${plan.day.ahead.frontier}, ficaria em ${short(plan.day.ahead.xp)}/min.`) : null,
      stage,
    ),
  );
  if (gives.length > 0) out.push(card(numbered(step + 1, L`Passe a XP`), gives.length === 1 ? L`1 herói` : L`${gives.length} heróis`, h('div', 'pn-lines', ...gives.map((give) => line(h('span', '', give.from ? h('span', 'sv-dim', `${labelOf(give.from)} · `) : null, thing(bare(give.fromLabel))), `${give.percent}% · ${short(give.experience)}${give.day ? ` · ${L`amanhã`}` : ''}`))), h('p', 'sv-dim', L`Os botões estão no fim desta tela. Quem passa a XP some da conta; fica sempre outro igual a ele.`)));
  else out.push(notice('plain', L`Ninguém sobrando para passar XP hoje. O plano muda só o time.`));
  if (help && help.accounts.length > 0) out.push(...helpCost(help, plan.week.xp, labelOf));
  else if (help) out.push(notice('plain', L`Nenhum herói das outras contas entrou: o plano usa só a XP desta conta.`));
  if (help && help.held.length > 0) out.push(heldBack(help.held, labelOf));
  if (help && help.trades.moves.length > 0) out.push(tradeRisk(L`Usar várias contas para fortalecer uma é por sua conta e risco.`, controls?.trades.accept === true));
  if (other) {
    const team = other.gives.some(({ inTeam }) => inTeam);
    out.push(
      group(other.week.xp > plan.week.xp ? (other.week.boss < plan.week.boss ? L`A outra opção: mais XP, mas passa menos chefe` : L`A outra opção: um pouco mais de XP, gastando mais heróis`) : L`A outra opção, que rende menos`, [
        h('p', '', team ? L`Passar também a XP de quem está no time:` : L`Passar só a XP de quem está parado:`),
        ...other.gives.map((give) => line(thing(bare(give.fromLabel)), `${give.percent}%`)),
        line(L`${other.carrier.name} em 7 dias`, L`nível ${other.carrier.week} · ${short(other.week.xp)}/min`),
        line(L`Último chefe que vence em 7 dias`, `${boss(other.week.boss)} (${L`no plano: ${boss(plan.week.boss)}`})`),
      ]),
    );
  }
  out.push(carryWhy());
  return out;
}
