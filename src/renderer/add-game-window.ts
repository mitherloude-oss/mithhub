import type { IdleViewerApi } from '../shared/ipc.js';
import type { GameLinkInfo } from '../shared/game-link.js';
import type { GameConfig, ViewerStateSnapshot } from '../shared/types.js';
import { h } from './eco-views.js';
import { icon } from './icons.js';
import { L } from './messages.js';

/** "Adicionar jogo": paste the link, check the name, pick how many accounts. */
export class AddGameWindow {
  private readonly root = h('div', 'modal hidden');
  private readonly link = document.createElement('input');
  private readonly name = document.createElement('input');
  private readonly count = document.createElement('select');
  private readonly rest = h('div', 'ag-rest');
  private readonly note = h('p', 'ag-note');
  private readonly submit = h('button', 'btn btn-primary') as HTMLButtonElement;
  private state: ViewerStateSnapshot | null = null;
  private info: GameLinkInfo | null = null;
  private open = false;
  private asked = 0;

  constructor(
    private readonly api: IdleViewerApi,
    private readonly run: (action: Promise<unknown>) => void,
    private readonly slug: (name: string, taken: Set<string>) => string,
  ) {
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-labelledby', 'add-game-title');
    const backdrop = h('div', 'modal-backdrop');
    backdrop.addEventListener('click', () => this.close());
    const close = h('button', 'modal-close-btn', icon('close')) as HTMLButtonElement;
    close.type = 'button';
    close.title = L`Fechar (Esc)`;
    close.setAttribute('aria-label', L`Fechar`);
    close.addEventListener('click', () => this.close());
    const title = h('h2', '', L`Adicionar jogo`);
    title.id = 'add-game-title';

    this.link.type = 'url';
    this.link.placeholder = 'https://';
    this.link.addEventListener('input', () => {
      this.info = null;
      this.refresh();
      const turn = ++this.asked;
      // Typing settles before the page is looked up; pasting only waits this moment.
      setTimeout(() => turn === this.asked && void this.inspect(turn), 400);
    });
    this.name.type = 'text';
    this.name.maxLength = 60;
    this.name.addEventListener('input', () => this.refresh());
    const field = (label: string, control: HTMLElement): HTMLElement => h('label', 'field', h('span', 'field-label', label), control);
    this.rest.append(field(L`Nome do jogo`, this.name), field(L`Quantas contas`, this.count));

    const form = h('form', 'modal-body ag-form', field(L`Cole o link do jogo`, this.link), this.note, this.rest, h('div', 'ag-actions', this.submit)) as HTMLFormElement;
    form.noValidate = true;
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!this.submit.disabled) this.confirm();
    });
    this.submit.type = 'submit';
    this.root.append(backdrop, h('div', 'modal-dialog ag-dialog', h('div', 'modal-header', title, close), form));
    document.body.append(this.root);
  }

  get isOpen(): boolean {
    return this.open;
  }

  async show(state: ViewerStateSnapshot): Promise<void> {
    this.state = state;
    this.open = true;
    this.info = null;
    this.link.value = '';
    this.name.value = '';
    this.count.value = '1';
    this.offerAccounts(4);
    this.refresh();
    this.root.classList.remove('hidden');
    await this.api.setModalOpen(true);
    this.link.focus();
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.asked += 1;
    this.root.classList.add('hidden');
    this.run(this.api.setModalOpen(false));
  }

  /** As many accounts as the hub has and the game takes; a choice that still fits is kept. */
  private offerAccounts(limit: number): void {
    const most = Math.max(1, Math.min(4, limit, this.state?.config.profiles.length ?? 1));
    const chosen = Math.min(most, Number(this.count.value) || 1);
    this.count.replaceChildren(...Array.from({ length: most }, (_, i) => new Option(i === 0 ? L`1 conta` : L`${i + 1} contas`, String(i + 1))));
    this.count.value = String(chosen);
  }

  private async inspect(turn: number): Promise<void> {
    const text = this.link.value.trim();
    if (!text) return;
    this.note.textContent = L`Lendo a página do jogo...`;
    const info = await this.api.inspectGameLink(text).catch(() => null);
    if (turn !== this.asked || !this.open) return;
    this.info = info;
    if (info) this.name.value = info.name;
    this.offerAccounts(info?.maxProfiles ?? 4);
    this.refresh(info === null);
  }

  private refresh(invalid = false): void {
    const { info } = this;
    const known = info?.existingGameId ?? null;
    this.note.classList.toggle('sv-text--warn', invalid);
    this.note.textContent = invalid
      ? L`Esse link não parece ser de um jogo. Ele precisa começar com https://`
      : known
        ? L`Este jogo já está no hub: ${info?.name ?? ''}.`
        : info?.catalogId
          ? L`Este jogo está no catálogo: ele entra já configurado.`
          : '';
    this.rest.hidden = !info || known !== null;
    this.name.disabled = Boolean(info?.catalogId);
    this.submit.textContent = known ? L`Abrir o jogo` : L`Adicionar`;
    this.submit.disabled = !info || (!known && !this.name.value.trim());
  }

  private confirm(): void {
    const { info, state } = this;
    if (!info || !state) return;
    if (info.existingGameId) {
      this.run(this.api.switchGame(info.existingGameId));
      this.close();
      return;
    }
    const limit = info.maxProfiles ?? 4;
    const profileIds = state.config.profiles.slice(0, Math.min(limit, Number(this.count.value) || 1)).map((p) => p.id);
    const name = this.name.value.trim();
    const game: GameConfig = {
      id: info.catalogId ?? this.slug(name, new Set(state.config.games.map((g) => g.id))),
      name,
      url: info.url,
      profileIds,
      layoutMode: profileIds.length === 1 ? 'single-full' : profileIds.length === 3 ? 'three-wide' : 'grid-2x2',
      ...(info.maxProfiles !== null && { maxProfiles: info.maxProfiles }),
      ...(info.accentColor && { accentColor: info.accentColor }),
      ...(info.launchMode && { launchMode: info.launchMode }),
    };
    this.run(this.api.addGame(game).then(() => this.api.switchGame(game.id)));
    this.close();
  }
}
