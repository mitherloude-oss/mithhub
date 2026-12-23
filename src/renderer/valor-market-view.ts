import type { IdleViewerApi } from '../shared/ipc.js';
import type { ProfileId, ViewerStateSnapshot } from '../shared/types.js';
import type { ValorMarketFilters } from '../shared/valor-market.js';
import type { ValorAnalysisResult, ValorBuy } from '../shared/valoridle.js';
import type { ValorPrice, ValorWorth, ValorWorthRow } from '../shared/valor-worth.js';
import { h } from './eco-views.js';
import { compactNumber } from './format.js';
import { L } from './messages.js';
import { card, choices, notice, readStep, risk, thing } from './panel-parts.js';
import { patch } from './simple-view.js';

const ORDER = ['same', 'near', 'kind'];
const DEFAULTS: ValorMarketFilters = { kind: 'both', rarities: [3, 4, 5, 6], pot: 0, cur: '', maxGold: 0, maxDia: 0, auctions: false, slot: '', sort: 'new' };

const money = (value: number, cur: 'dia' | 'gold'): string => {
  const text = value >= 100_000 ? compactNumber(value, document.documentElement.lang || 'pt-BR') : value.toLocaleString(document.documentElement.lang || 'pt-BR');
  return cur === 'dia' ? (value === 1 ? L`1 diamante` : L`${text} diamantes`) : L`${text} de ouro`;
};

/** What the purchases of one currency cost together and how much the account is missing; null balance is unknown. */
export function marketBill(buys: ReadonlyArray<Pick<ValorBuy, 'cur' | 'price'>>, cur: 'dia' | 'gold', balance: number | null): { total: number; missing: number | null } {
  const total = buys.filter((buy) => buy.cur === cur).reduce((sum, buy) => sum + buy.price, 0);
  return { total, missing: balance === null ? null : Math.max(0, total - balance) };
}

/** ValorIdle's Market tool: what to look for, and each suggestion with its price and the way to the listing. */
export class ValorMarketView {
  readonly root = h('div', 'vt-result');
  private state: ViewerStateSnapshot | null = null;
  private moreOpen = false;
  /** Looking for something to buy, or at what the account has. */
  mode: 'market' | 'worth' = 'market';
  /** By account and listing: what came of the last "Ver anúncio". */
  readonly seen = new Map<string, string>();

  constructor(
    private readonly api: IdleViewerApi,
    private readonly run: (action: Promise<unknown>) => void,
    private readonly refresh: () => void,
  ) {}

  update(state: ViewerStateSnapshot): void {
    this.state = state;
    const filters = state.config.valorMarket ?? DEFAULTS;
    // A price just typed is already in its field: drawing again there would take away the button being pressed.
    patch(this.root, [{ ...filters, maxGold: 0, maxDia: 0 }, this.mode, state.config.language], () => this.form(filters));
  }

  /** "Lendo o Mercado", while the account that reads for all is at it. */
  reading(state: ViewerStateSnapshot): string {
    const now = state.valorIdle.readingMarket;
    if (!now) return '';
    const name = state.config.profiles.find(({ id }) => id === now.profileId)?.label ?? now.profileId;
    return L`Lendo o Mercado na conta ${name}: ${now.read} anúncios. Se você mexer nela, o hub para.`;
  }

  private set(changes: Partial<ValorMarketFilters>): void {
    if (!this.state) return;
    // Kept here too: the next click may come before the answer, and must not bring the old price back.
    const valorMarket = { ...(this.state.config.valorMarket ?? DEFAULTS), ...changes };
    this.state = { ...this.state, config: { ...this.state.config, valorMarket } };
    this.run(this.api.setValorMarket(valorMarket));
  }

  private toggle(label: string, on: boolean, onClick: () => void): HTMLButtonElement {
    const el = h('button', `btn ${on ? 'btn-primary' : 'btn-secondary'} btn-sm`, label) as HTMLButtonElement;
    el.type = 'button';
    el.setAttribute('aria-pressed', String(on));
    el.addEventListener('click', onClick);
    return el;
  }

  private select(label: string, options: ReadonlyArray<[string, string]>, value: string, pick: (value: string) => void): HTMLElement {
    const el = h('select') as HTMLSelectElement;
    el.append(...options.map(([key, text]) => new Option(text, key, false, key === value)));
    el.addEventListener('change', () => pick(el.value));
    return h('label', 'vt-field', h('span', '', label), el);
  }

  private price(label: string, value: number, pick: (value: number) => void): HTMLElement {
    const el = h('input', 'input') as HTMLInputElement;
    el.type = 'text';
    el.inputMode = 'numeric';
    el.placeholder = L`sem limite`;
    el.value = value ? String(value) : '';
    el.addEventListener('change', () => {
      const typed = Number(el.value.replace(/\D/g, '').slice(0, 15));
      el.value = typed ? String(typed) : '';
      pick(typed);
    });
    return h('label', 'vt-field', h('span', '', label), el);
  }

  private form(filters: ValorMarketFilters): HTMLElement[] {
    const { kind, rarities } = filters;
    const kinds: Array<[ValorMarketFilters['kind'], string]> = [['both', L`Os dois`], ['item', L`Itens`], ['hero', L`Heróis`]];
    const tiers: Array<[number, string]> = [[3, L`Épico`], [4, L`Lendário`], [5, L`Mítico`], [6, L`Supremo`]];
    const tier = (r: number): void => {
      const next = rarities.includes(r) ? rarities.filter((other) => other !== r) : [...rarities, r];
      if (next.length > 0) this.set({ rarities: next });
    };
    const more = h(
      'details',
      'vt-more',
      h('summary', '', L`Mais filtros`),
      this.select(L`Moeda`, [['', L`Ouro e diamante`], ['gold', L`Só ouro`], ['dia', L`Só diamante`]], filters.cur, (cur) => this.set({ cur: cur as ValorMarketFilters['cur'] })),
      filters.cur === 'dia' ? null : this.price(L`Ouro, no máximo`, filters.maxGold, (maxGold) => this.set({ maxGold })),
      filters.cur === 'gold' ? null : this.price(L`Diamantes, no máximo`, filters.maxDia, (maxDia) => this.set({ maxDia })),
      this.select(L`Tipo de anúncio`, [['', L`Só compra na hora`], ['1', L`Compra na hora e leilão`]], filters.auctions ? '1' : '', (value) => this.set({ auctions: value === '1' })),
      kind === 'hero'
        ? null
        : this.select(L`Tipo de item`, [['', L`Todos`], ['arma', L`Arma`], ['habilidade', L`Capacete`], ['mouse', L`Peitoral`], ['mousepad', L`Calça`], ['teclado', L`Bota`], ['idolo', L`Acessório`]], filters.slot, (slot) => this.set({ slot })),
      kind === 'item' ? null : this.select(L`Potencial do herói`, [['0', L`Qualquer`], ...[60, 75, 80, 90, 98].map((pot): [string, string] => [String(pot), `${pot}+`])], String(filters.pot), (pot) => this.set({ pot: Number(pot) })),
      this.select(L`Ler primeiro`, [['new', L`Mais novos`], ['pa', L`Menor preço`], ['rar', L`Maior raridade`]], filters.sort, (sort) => this.set({ sort: sort as ValorMarketFilters['sort'] })),
    ) as HTMLDetailsElement;
    more.open = this.moreOpen;
    more.addEventListener('toggle', () => (this.moreOpen = more.open));
    const modes = choices(
      [
        { value: 'market' as const, label: L`O que vale comprar` },
        { value: 'worth' as const, label: L`Quanto valem os meus` },
      ],
      this.mode,
      (mode) => {
        this.mode = mode;
        this.refresh();
      },
    );
    const warning = risk(L`Por sua conta e risco: os termos do ValorIdle proíbem robôs, e a conta pode ser bloqueada.`, L`Por sua conta e risco: os termos do ValorIdle proíbem robôs, e a conta pode ser bloqueada. O hub só abre o Mercado, filtra e lê. Nunca compra, dá lance, anuncia ou vende.`);
    if (this.mode === 'worth') return [modes, warning];
    return [
      modes,
      choices(kinds.map(([value, label]) => ({ value, label })), kind, (value) => this.set({ kind: value }), L`Procurar`),
      h('div', 'pn-field', h('span', 'pn-label', L`Raridades`), h('div', 'vt-buttons', ...tiers.map(([r, label]) => this.toggle(label, rarities.includes(r), () => tier(r))))),
      more,
      warning,
    ];
  }

  /** Whether a suggestion is cheap next to others like it. */
  private deal(buy: ValorBuy): HTMLElement | null {
    if (!buy.usual || buy.mode === 'leilao') return null;
    const off = Math.round((1 - buy.price / buy.usual) * 100);
    const usual = money(buy.usual, buy.cur);
    if (off >= 10) return h('span', 'sv-text--good', L`Bom preço: ${off}% abaixo dos parecidos (${usual}).`);
    return off <= -10 ? h('span', 'sv-text--warn', L`Caro: ${-off}% acima dos parecidos (${usual}).`) : h('span', 'sv-dim', L`Preço normal: os parecidos custam ${usual}.`);
  }

  /** Guessed prices of one account: who plays, who waits, what is worn and what is loose. */
  worth(worth: ValorWorth): HTMLElement[] {
    const row = ({ name, detail, prices }: ValorWorthRow): HTMLElement => {
      const main = [...prices].sort((a, b) => ORDER.indexOf(a.like) - ORDER.indexOf(b.like) || b.count - a.count);
      const how = (price: ValorPrice): string => {
        const base = price.like === 'same' ? L`Anúncios iguais: ${price.count}` : price.like === 'near' ? L`Anúncios do mesmo, com outros números: ${price.count}` : L`Estimativa fraca, só com anúncios do mesmo tipo: ${price.count}`;
        return L`${base}, a partir de ${money(price.from, price.cur)}`;
      };
      return h(
        'div',
        'pn-price',
        h('p', '', thing(name), h('small', '', ` ${detail}`)),
        ...(main.length === 0 ? [h('span', 'sv-dim', L`Sem anúncio parecido agora.`)] : main.map((price) => h('div', 'pn-line', h('b', '', money(price.price, price.cur)), h('span', price.count < 3 || price.like === 'kind' ? 'sv-text--warn' : 'sv-dim', how(price))))),
      );
    };
    const part = (title: string, rows: ValorWorthRow[]): HTMLElement[] => [card(title, null, ...(rows.length > 0 ? rows.map(row) : [h('p', 'sv-dim', L`Nenhum.`)]))];
    return [
      ...part(L`Heróis no time`, worth.team),
      ...part(L`5 melhores heróis do banco`, worth.bench),
      ...part(L`5 melhores itens em uso`, worth.worn),
      ...part(L`5 melhores itens parados`, worth.loose),
      h('p', 'bm-note', L`Estimativa: o preço do meio dos parecidos, entre ${worth.read} anúncios abertos às ${new Date(worth.at).toLocaleTimeString(document.documentElement.lang || 'pt-BR', { hour: '2-digit', minute: '2-digit' })}. É o que pedem, não o que pagaram, e o jogo ainda desconta a taxa de venda. Antes de vender, veja o "Preço sugerido" na tela de venda do jogo.`),
    ];
  }

  private fits(buy: ValorBuy, balance: number | null): HTMLElement {
    const { missing } = marketBill([buy], buy.cur, balance);
    if (missing === null) return h('span', 'sv-dim', L`Confira no jogo se a conta tem ${money(buy.price, buy.cur)}.`);
    const has = money(balance ?? 0, buy.cur);
    return missing > 0 ? h('span', 'sv-text--danger', L`Faltam ${money(missing, buy.cur)}: a conta tem ${has}.`) : h('span', 'sv-dim', L`Dá para pagar: a conta tem ${has}.`);
  }

  /** One suggestion: the step as the analysis wrote it, whether the account can pay, and the way there. */
  step(profileId: ProfileId, text: string, buy: ValorBuy, gold: number | null, dia: number | null, busy: boolean): HTMLElement {
    const key = `${profileId}:${buy.id}`;
    const says = (message: string): void => {
      this.seen.set(key, message);
      this.refresh();
    };
    const go = this.toggle(L`Ver anúncio`, false, () => {
      says(L`Procurando no Mercado…`);
      this.api.valorListing(profileId, buy.id).then(
        (found) => says(found === 'found' ? L`Está na tela do jogo, com contorno amarelo.` : found === 'gone' ? L`Esse anúncio já foi vendido ou expirou.` : L`Não achei entre os anúncios mais novos com esse nome.`),
        (error: unknown) => says((error instanceof Error ? error.message : '').replace(/^Error invoking remote method '[^']*':\s*(?:\w*Error:\s*)?/, '') || L`Erro ao executar ação.`),
      );
    });
    go.removeAttribute('aria-pressed');
    go.disabled = busy || this.seen.get(key) === L`Procurando no Mercado…`;
    go.setAttribute('aria-label', L`Ver anúncio: ${buy.name}`);
    const note = this.seen.get(key);
    const change = readStep(text);
    return card(
      thing(buy.name),
      h('b', '', money(buy.price, buy.cur)),
      change
        ? h('div', 'pn-lines', h('div', 'pn-line', h('span', '', change.slot ? L`Vai para` : L`Entra no lugar de`), change.slot ? h('b', '', `${change.hero} · ${change.slot}`) : thing(change.from)), change.slot && change.from ? h('div', 'pn-line', h('span', '', L`Sai`), thing(change.from)) : null)
        : h('p', '', text),
      this.deal(buy),
      this.fits(buy, buy.cur === 'dia' ? dia : gold),
      h('div', 'vt-buttons', go, note ? h('span', 'sv-dim', note) : null),
    );
  }

  /** Each purchase may fit alone and not all together. */
  bill(result: ValorAnalysisResult, gold: number | null, dia: number | null): HTMLElement[] {
    return (['gold', 'dia'] as const).flatMap((cur) => {
      const buys = result.buys.filter((buy) => buy.cur === cur);
      const { total, missing } = marketBill(buys, cur, cur === 'dia' ? dia : gold);
      if (buys.length < 2) return [];
      return [missing ? notice('warn', L`Tudo junto custa ${money(total, cur)}: faltam ${money(missing, cur)}.`) : h('p', 'bm-note', L`Tudo junto custa ${money(total, cur)}.`)];
    });
  }
}
