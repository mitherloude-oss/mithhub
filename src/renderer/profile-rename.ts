import type { IdleViewerApi } from '../shared/ipc.js';
import type { ProfileId, ViewerStateSnapshot } from '../shared/types.js';
import { icon } from './icons.js';
import { L } from './messages.js';

export interface RenameOptions {
  /** The element the field takes the place of while editing (usually the name button). */
  anchor: HTMLElement;
  state: ViewerStateSnapshot;
  profileId: ProfileId;
  /** The game's own nick, offered as a one-click name when it differs. */
  nick: string | null;
  api: IdleViewerApi;
  run: (action: Promise<unknown>) => void;
  /** Called once the field is gone; `saved` tells if a new name was sent. */
  onClose: (saved: boolean) => void;
}

/**
 * Edits a profile name in place: Enter or leaving saves, Esc cancels, an empty name keeps the old one.
 * Esc stops here, so it never also leaves the enlarged account.
 */
export function openRenameField(options: RenameOptions): HTMLInputElement {
  const { anchor, state, profileId, nick, api, run } = options;
  const current = state.config.profiles.find((p) => p.id === profileId)?.label ?? profileId;
  const box = document.createElement('span');
  box.className = 'rename-box';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'rename-input';
  input.value = current;
  input.maxLength = 60;
  input.setAttribute('aria-label', L`Nome da conta`);
  box.append(input);

  let closed = false;
  const close = (save: boolean): void => {
    if (closed) return;
    closed = true;
    const next = input.value.trim();
    const changed = save && next.length > 0 && next !== current;
    if (changed) run(api.setProfileLabel(profileId, next));
    box.replaceWith(anchor);
    options.onClose(changed);
  };

  if (nick && nick !== current) {
    const useNick = document.createElement('button');
    useNick.type = 'button';
    useNick.className = 'btn btn-ghost btn-sm rename-nick';
    useNick.textContent = L`Usar ${nick}`;
    // Pressing the button would blur the field first and save the typed name instead.
    useNick.addEventListener('pointerdown', (event) => event.preventDefault());
    useNick.addEventListener('click', () => {
      input.value = nick;
      close(true);
    });
    box.append(useNick);
  }
  const gamesWithProfile = state.config.games.filter((g) => g.profileIds.includes(profileId)).length;
  if (gamesWithProfile > 1) {
    const note = document.createElement('small');
    note.className = 'rename-note';
    note.textContent = L`Vale para todos os jogos deste perfil`;
    box.append(note);
  }

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      close(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(false);
    }
  });
  input.addEventListener('blur', () => close(true));
  anchor.replaceWith(box);
  input.focus();
  input.select();
  return input;
}

/** A short check mark next to the name after saving, and the focus back on it. */
export function confirmRenamed(target: HTMLElement): void {
  target.focus();
  const mark = document.createElement('span');
  mark.className = 'rename-done';
  mark.append(icon('check'));
  target.after(mark);
  window.setTimeout(() => mark.remove(), 1000);
}
