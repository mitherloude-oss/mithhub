import type { ValorAltAccount, ValorAltGives, ValorAltMove, ValorAltPlan, ValorAltPlanKind, ValorAltReport, ValorAltUse } from '../shared/valor-alt.js';
import { h } from './eco-views.js';
import { compactNumber } from './format.js';
import { L } from './messages.js';
import { card, choices, compare, notice, RARITIES, rarityChip, risk, tiles } from './panel-parts.js';

/** The game takes up to 4 objects of each side in one trade. */
const TRADE_MAX = 4;
export const short = (value: number): string => compactNumber(value, document.documentElement.lang || 'pt-BR');
export const percent = (value: number): string => `${Math.round(value * 100)}%`;
export const points = (from: number, to: number): number => Math.round(to * 100) - Math.round(from * 100);

/** One account that may give, as the screen shows it before any analysis. */
export interface AltDonor {
  id: string;
  gives: ValorAltGives;
  on: boolean;
  /** How many things it has to give; null while it is not open in the hub. */
  stock: number | null;
}

/** Heroes first: they matter most if the person stops halfway. */
function trades(moves: readonly ValorAltMove[]): ValorAltMove[][] {
  const sorted = [...moves].sort((a, b) => Number(b.kind === 'hero') - Number(a.kind === 'hero') || b.r - a.r);
  return Array.from({ length: Math.ceil(sorted.length / TRADE_MAX) }, (_, i) => sorted.slice(i * TRADE_MAX, (i + 1) * TRADE_MAX));
}

const useName = (use: ValorAltUse): string => ({ team: L`no time`, pvp: L`no PvP`, guild: L`no Boss da Guild`, tower: L`na Torre`, preset: L`em equipe salva`, expedition: L`em expedição` })[use];

/** Every team it is in. A saved team is only told when it is the only one: nearly every hero is in one. */
export const placesOf = (uses: readonly ValorAltUse[]): string => {
  const live = uses.filter((use) => use !== 'preset');
  return (live.length > 0 ? live : uses).map(useName).join(', ');
};

/** One thing that leaves an account; in yellow, where it has to leave first. `way` is told when it passes through a third account. */
export function moveLine({ kind, id, name, r, level, refine, wornBy, uses }: ValorAltMove, way = ''): HTMLElement {
  const detail = kind === 'hero' ? L`nível ${level}` : refine > 0 ? `+${refine}` : '';
  const first = wornBy ? L`com ${wornBy}` : placesOf(uses);
  return h(
    'div',
    'pn-line',
    h('span', 'pn-thing', h('b', '', name), ' ', rarityChip(r, RARITIES[r] ?? String(r)), h('small', '', ` #${id}${detail ? ` · ${detail}` : ''}`)),
    way ? h('span', 'sv-dim', way) : first ? h('span', 'sv-text--warn', first) : h('span', 'sv-dim', L`livre`),
  );
}


/** The two answers of the ALT analysis, and what leaves each account in the trades of the game. */
export class ValorAltView {
  plan: ValorAltPlanKind = 'items';

  constructor(
    private readonly refresh: () => void,
    private readonly labelOf: (id: string) => string,
    private readonly setDonor: (id: string, on: boolean) => void,
  ) {}

  /** Who gives in this round: one switch for each account, with what its place lets it give. */
  donors(rows: readonly AltDonor[], everyone = false): HTMLElement {
    return h(
      'div',
      'pn-field',
      h('span', 'pn-label', everyone ? L`Contas que entram na divisão` : L`Contas que vão doar`),
      ...rows.map(({ id, gives, on, stock }) => {
        const box = h('input', 'switch') as HTMLInputElement;
        box.type = 'checkbox';
        box.setAttribute('role', 'switch');
        box.checked = on;
        box.addEventListener('change', () => this.setDonor(id, box.checked));
        const rule = everyone ? L`doa e recebe` : gives === 'all' ? L`cede tudo, até o que está em uso` : L`cede só o que está parado`;
        const detail = !on ? L`fora desta rodada` : stock === null ? L`não está aberta no hub` : `${rule} · ${stock === 1 ? L`1 disponível` : L`${stock} disponíveis`}`;
        return h('label', `pn-donor${on ? '' : ' is-off'}`, h('span', '', h('b', '', this.labelOf(id)), h('small', on && stock === null ? 'sv-text--warn' : '', detail)), box);
      }),
    );
  }

  /** `closed` are accounts of the game that were not open in the hub and so were left out. */
  render(report: ValorAltReport, main: string, closed: readonly string[], changed: readonly string[], team: (plan: ValorAltPlan) => Array<HTMLElement | null>): Array<HTMLElement | null> {
    const plan = report.plans[this.plan];
    const giving = plan.accounts.filter(({ moves }) => moves.length > 0);
    const count = giving.reduce((total, { moves }) => total + moves.length, 0);
    const noVip = [...(report.mainVip ? [] : [main]), ...giving.filter(({ vip }) => !vip).map(({ profileId }) => profileId)];
    // The gain decides, so it comes before the list; the changes of the team, one by one, come last.
    const shown = team(plan);
    const at = shown.findIndex((el) => el?.classList.contains('pn-title'));
    const [gain, changes] = at < 0 ? [shown, []] : [shown.slice(0, at), shown.slice(at)];
    return [
      choices(
        [
          { value: 'items' as const, label: L`Só itens` },
          { value: 'full' as const, label: L`Itens e heróis` },
        ],
        this.plan,
        (plan) => {
          this.plan = plan;
          this.refresh();
        },
        L`O que pode vir das outras contas`,
      ),
      h('p', 'sv-dim', this.plan === 'items' ? L`Fica com os heróis de hoje: o ganho não depende de subir nível.` : L`Pode trocar heróis do time. Um herói que chega em nível baixo precisa subir antes de render.`),
      changed.length > 0 ? notice('warn', L`Desatualizada: mudou depois da análise em ${changed.map(this.labelOf).join(', ')}. Faça de novo antes de transferir.`) : null,
      closed.length > 0 ? notice('warn', L`Não entraram nesta análise: ${closed.map(this.labelOf).join(', ')}.`) : null,
      report.ownChanges > 0 ? notice('warn', L`${this.labelOf(main)} ainda tem mudanças a fazer só com o que já é dela (${report.ownChanges}). Use "Analisar conta" nela primeiro: o ganho abaixo já conta com isso feito.`) : null,
      noVip.length > 0 && count > 0 ? notice('warn', L`O jogo só deixa trocar entre contas com VIP. Sem VIP agora: ${noVip.map(this.labelOf).join(', ')}.`) : null,
      count === 0 ? notice('good', L`Nada das outras contas melhora o time de ${this.labelOf(main)}: não transfira nada.`) : null,
      ...(count > 0 ? gain : []),
      ...(count > 0 ? [h('h3', 'pn-title', L`O que transferir para ${this.labelOf(main)}`, h('span', 'pn-count', String(count))), giving.some(({ moves }) => moves.some(({ uses, wornBy }) => uses.length > 0 || wornBy)) ? h('p', 'sv-dim', L`O que está em amarelo precisa sair do herói ou da equipe antes de transferir.`) : null, ...giving.map((account) => this.account(account))] : []),
      ...(count > 0
        ? [
            risk(L`Transferir não tem desfazer: para voltar, só com outra troca.`, L`Nada é transferido por aqui: a troca é você quem faz, em Amigos, no jogo. Os termos do ValorIdle proíbem usar várias contas para ganhar vantagem e só citam negócio entre contas da mesma casa no Mercado. Na dúvida, pergunte ao suporte do jogo antes.`),
            h('p', 'sv-dim', L`Cada troca leva até 4 peças de cada lado e custa 1 diamante de cada conta.`),
            h('h3', 'pn-title', L`Depois de transferir, em ${this.labelOf(main)}`),
            ...changes,
          ]
        : []),
    ];
  }

  private account({ profileId, moves, loss, offered, held, spared, reserved }: ValorAltAccount): HTMLElement {
    const groups = trades(moves);
    const used = moves.filter(({ uses }) => uses.length > 0);
    return card(
      this.labelOf(profileId),
      groups.length === 1 ? L`1 troca` : L`${groups.length} trocas`,
      ...groups.map((group, i) => h('div', 'pn-lines', h('span', 'pn-label', L`Troca ${i + 1}`), ...group.map((move) => moveLine(move)))),
      loss
        ? tiles(compare(L`XP/min dela`, short(loss.before.farm), short(loss.after.farm), loss.after.farm - loss.before.farm), compare(L`Chefe ${loss.stage}`, percent(loss.before.boss), percent(loss.after.boss), points(loss.before.boss, loss.after.boss)))
        : used.length === 0
          ? notice('good', L`Nada disso está em uso: esta conta não perde força.`)
          : notice('warn', L`Parte disso está em uso, e não consegui medir quanto esta conta perde.`),
      h('p', 'sv-dim', L`Testados desta conta: ${offered}. O jogo não deixa trocar ${held}: têm Selo de Valor, estão bloqueados ou sem certificado.`),
      spared > 0 ? h('p', 'sv-dim', L`Protegidos por estarem em uso: ${spared}.`) : null,
      reserved > 0 ? h('p', 'sv-dim', L`Guardados para uma conta de prioridade maior: ${reserved}.`) : null,
    );
  }
}
