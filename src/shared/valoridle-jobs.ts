export type ValorJobKind = 'refine' | 'extract' | 'transfer' | 'fuse' | 'chests' | 'cycle';

/** The eggs, as the Pets tab of the game shows them. */
export interface ValorEggs {
  /** Common, to open now. */
  common: number;
  /** Rare, hatched and waiting for a click. With VIP the game opens them by itself, and this is 0. */
  ready: number;
  /** Rare, stored, with a free incubator to go to. */
  waiting: number;
  /** Free places for pets. */
  room: number;
  /** The game is talking to its server about pets. */
  busy: boolean;
}

/** What the hub is doing, or just did, in one account. Never shared between accounts. */
export interface ValorJobState {
  kind: ValorJobKind;
  status: 'waiting' | 'running' | 'done' | 'stopped';
  done: number;
  total: number;
  /** What happened, newest last. */
  lines: string[];
  /** Why it stopped before the end. */
  error: string | null;
}

export interface ValorPageState {
  /** Tab of the game on screen, to go back to it. */
  tab: string;
  /** Dungeon, tower, PvP... the game has one fight at a time; empty in the campaign. */
  fight: string;
  /** The game wants the person: 'human' check, 'login' screen or 'session' taken by another place. */
  needs: 'human' | 'login' | 'session' | null;
  /** Last real click or key in the page; the hub's own presses do not count. */
  inputAt: number;
  /** The page knows it is not on screen: the game stops drawing, so what it shows may be old. */
  hidden?: boolean;
  /** The game finished opening chests: what it said about the ones left, or empty. Null while it says nothing. */
  chests?: string | null;
  /** The Pets tab, while it is the one open and has loaded. */
  eggs?: ValorEggs | null;
  /** Eggs to open that the game shows from any tab. */
  eggsLeft?: number;
}

/** Runs inside the page, in the hub's isolated world: only looks, and notes when the person touches it. */
export function readValorPage(doc: Document): ValorPageState {
  const win = doc.defaultView as (Window & { __mithhubInputAt?: number }) | null;
  if (win && win.__mithhubInputAt === undefined) {
    win.__mithhubInputAt = 0;
    const note = (event: Event): void => {
      if (event.isTrusted) win.__mithhubInputAt = Date.now();
    };
    for (const name of ['pointerdown', 'keydown']) doc.addEventListener(name, note, { capture: true, passive: true });
  }
  const seen = (el: Element): boolean => {
    const box = el.getBoundingClientRect();
    const style = win?.getComputedStyle(el);
    return box.width > 120 && box.height > 60 && style?.visibility !== 'hidden' && style?.display !== 'none';
  };
  const check = Array.from(doc.querySelectorAll('iframe')).some((frame) => /recaptcha\/.*bframe|hcaptcha|challenges\.cloudflare|turnstile|arkoselabs/i.test(frame.src) && seen(frame));
  const opened = doc.querySelector('#modal:not(.hidden) #cxg, #modal:not(.hidden) .cxg-full');
  const told = Array.from(doc.querySelectorAll('#toasts .toast'), (toast) => toast.textContent?.trim() ?? '').find((text) => /^(O servidor (não respondeu|libera|liberou)|Você não tem baús)/.test(text));
  const number = (selector: string): number => parseInt(doc.querySelector(selector)?.textContent?.trim() ?? '', 10) || 0;
  const buttons = (act: string): HTMLButtonElement[] => Array.from(doc.querySelectorAll<HTMLButtonElement>(`#panel [data-act="${act}"]`));
  const [common, ready, waiting] = ['etrOpen', 'ptHatch', 'ptInc'].map(buttons);
  // "12/80": how many pets there are, and the most that fit.
  const bag = /(\d+)\s*\/\s*(\d+)/.exec(doc.querySelector('#panel .pt-tb[data-t="pets"]')?.textContent ?? '');
  const alone = doc.querySelector('#panel .pt-vipauto:not(.off)') !== null;
  return {
    tab: doc.querySelector<HTMLElement>('#tabs .on[data-tab]')?.dataset.tab ?? '',
    fight: doc.querySelector('.mode-tag')?.textContent?.trim() ?? '',
    needs: check ? 'human' : doc.querySelector('.sess-out:not(.hidden), .b1-out:not(.hidden)') ? 'session' : doc.querySelector('#title:not(.out)') ? 'login' : null,
    inputAt: win?.__mithhubInputAt ?? 0,
    hidden: doc.hidden,
    chests: told ?? (opened ? (opened.querySelector('.cxg-stop')?.textContent?.trim() ?? '') : null),
    eggs: bag && {
      common: common.length > 0 ? number('#panel .pt-egg.comum .pt-have u') : 0,
      ready: alone ? 0 : ready.length,
      waiting: alone || waiting.length === 0 ? 0 : number('#panel .pt-egg.raro .pt-have u'),
      room: Math.max(0, Number(bag[2]) - Number(bag[1])),
      busy: [...common, ...ready, ...waiting].some((button) => button.disabled),
    },
    eggsLeft: number('#hudTray .tr-egg b') + number('#tabs [data-tab="pets"] .tb'),
  };
}
