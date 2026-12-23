import type { IdleViewerApi } from '../shared/ipc.js';
import type { ViewerStateSnapshot } from '../shared/types.js';
import { L } from './messages.js';

/** Pictures of the ValorIdle accounts out of use, each in the place of its page. A click brings the page back. */
export class PanelStills {
  private readonly shown = new Map<string, { root: HTMLButtonElement; image: HTMLImageElement; at: number }>();

  constructor(
    private readonly layer: HTMLElement,
    private readonly api: IdleViewerApi,
    private readonly run: (action: Promise<unknown>) => void,
  ) {}

  render(state: ViewerStateSnapshot): void {
    const kept = new Set<string>();
    if (state.activeSection === 'games' && !state.summaryActive) {
      for (const rect of state.panelRects) {
        const key = `${state.activeGameId}:${rect.profileId}`;
        const at = state.panels[key]?.stillAt;
        if (at === undefined) continue;
        kept.add(key);
        const entry = this.shown.get(key) ?? this.create(key, state.activeGameId, rect.profileId, state.config.profiles.find(({ id }) => id === rect.profileId)?.label ?? rect.profileId);
        const { style } = entry.root;
        style.left = `${rect.x}px`;
        style.top = `${rect.y + rect.headerHeight}px`;
        style.width = `${rect.width}px`;
        style.height = `${Math.max(0, rect.height - rect.headerHeight)}px`;
        if (entry.at === at) continue;
        entry.at = at;
        void this.api.panelPicture(state.activeGameId, rect.profileId).then((picture) => {
          if (picture && entry.at === at) entry.image.src = picture;
        }).catch(() => undefined);
      }
    }
    for (const [key, { root }] of this.shown) {
      if (kept.has(key)) continue;
      root.remove();
      this.shown.delete(key);
    }
  }

  private create(key: string, gameId: string, profileId: string, name: string): { root: HTMLButtonElement; image: HTMLImageElement; at: number } {
    const root = document.createElement('button');
    root.type = 'button';
    root.className = 'panel-still';
    root.title = L`Clique para ver a luta ao vivo. O jogo continua rodando.`;
    const image = document.createElement('img');
    image.alt = '';
    const note = document.createElement('span');
    note.className = 'panel-still-note';
    note.textContent = L`Imagem · clique para ver ao vivo`;
    // Each picture says whose it is: side by side, all of them read the same.
    root.setAttribute('aria-label', `${name} · ${note.textContent}`);
    root.append(image, note);
    root.addEventListener('click', () => this.run(this.api.showPanelLive(gameId, profileId)));
    this.layer.append(root);
    const entry = { root, image, at: 0 };
    this.shown.set(key, entry);
    return entry;
  }
}
