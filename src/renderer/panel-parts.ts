import { h } from './eco-views.js';
import { icon } from './icons.js';
import { L } from './messages.js';

/** The pieces every side panel is made of, so all of them read the same way: choices, result, details. */
type Part = Node | string | null | undefined | false;

export type Tone = 'good' | 'warn' | 'bad' | 'plain';

/** One subject in a box: its name and main number on one line, the rest under it. */
export function card(title: Part, meta: Part, ...children: Part[]): HTMLElement {
  return h('section', 'pn-card', h('header', 'pn-card-head', h('h3', '', title), meta ? h('span', 'pn-meta', meta) : null), ...children);
}

/** A sentence that asks for attention; the icon says it too, never only the color. */
export function notice(tone: Tone, ...text: Part[]): HTMLElement {
  return h('p', `pn-notice pn-notice--${tone}`, icon(tone === 'good' ? 'check' : 'alert'), h('span', '', ...text));
}

/** The short warning stays in sight beside the button; the whole text is one touch away. */
export function risk(short: string, full: string): HTMLElement {
  return h('details', 'pn-risk', h('summary', '', icon('alert'), h('span', '', short)), h('p', '', full));
}

/** Long explanations, closed until someone wants them. */
export function howItWorks(...texts: Part[]): HTMLElement | null {
  const shown = texts.filter(Boolean);
  return shown.length === 0 ? null : h('details', 'pn-more', h('summary', '', L`Como funciona`), ...shown.map((text) => (typeof text === 'string' ? h('p', '', text) : text)));
}

/** A closed group that says how much it has inside. */
export function group(title: string, lines: ReadonlyArray<Part>, open = false): HTMLElement | null {
  if (lines.length === 0) return null;
  const box = h('details', 'pn-more', h('summary', '', title, h('span', 'pn-count', String(lines.length))), ...lines.map((line) => (typeof line === 'string' ? h('p', '', line) : line))) as HTMLDetailsElement;
  box.open = open;
  return box;
}

/** A number before and after; green when it grows, red when it falls. */
export function compare(label: string, before: string, after: string, change: number): HTMLElement {
  // Two numbers that read the same are not a gain to show: 4,7 k → 4,7 k.
  const tone = before === after || change === 0 ? 'same' : change > 0 ? 'up' : 'down';
  return h(
    'div',
    `pn-tile pn-tile--${tone}`,
    h('span', 'pn-tile-label', label),
    h('b', '', tone === 'same' ? after : h('span', '', h('small', '', `${before} → `), after)),
    h('span', 'pn-tile-change', tone === 'same' ? (change === 0 ? L`sem mudança` : L`quase igual`) : tone === 'up' ? L`melhora` : L`piora`),
  );
}

export const tiles = (...children: Part[]): HTMLElement => h('div', 'pn-tiles', ...children);

/** The game's rarities, worst first; the words come from the game, in Portuguese. */
export const RARITIES = ['Comum', 'Incomum', 'Raro', 'Épico', 'Lendário', 'Mítico', 'Supremo', 'Celestial', 'Divino'] as const;

/** The name of a rarity with its color dot, and how many. */
export function rarityChip(rarity: number, name: string, count?: number | string): HTMLElement {
  const chip = h('span', 'pn-chip', h('i', ''), name, count === undefined ? null : h('b', '', String(count)));
  chip.dataset.rarity = String(rarity);
  return chip;
}

/** "Lâmina do Eclipse Lendário #12" in parts; null when no rarity is written in it. */
export function splitRarity(text: string): { name: string; rarity: number; rest: string } | null {
  const found = new RegExp(`^(.+?) (${RARITIES.join('|')})(?=\\s|$)(.*)$`).exec(text);
  if (!found) return null;
  return { name: found[1], rarity: RARITIES.indexOf(found[2] as (typeof RARITIES)[number]), rest: found[3].trim() };
}

/** A piece or hero as the analysis writes it: name, rarity chip and the rest quieter. */
export function thing(text: string): HTMLElement {
  const parts = splitRarity(text);
  return parts ? h('span', 'pn-thing', h('b', '', parts.name), ' ', rarityChip(parts.rarity, RARITIES[parts.rarity]), parts.rest ? h('small', '', ` ${parts.rest}`) : null) : h('span', 'pn-thing', text);
}

export interface StepChange {
  kind: 'hero' | 'skills' | 'item';
  /** The hero of the team this happens to. */
  hero: string;
  /** Weapon, Pet...; empty for heroes and skills. */
  slot: string;
  from: string;
  to: string;
  /** Skills of the hero. */
  detail: string;
}

/** Reads one line of the analysis; null when it is written some other way, and then the line is shown whole. */
export function readStep(step: string): StepChange | null {
  const hero = /^(.+?) no lugar de (.+?), com (.+)$/.exec(step);
  if (hero) return { kind: 'hero', hero: splitRarity(hero[1])?.name ?? hero[1], slot: '', from: hero[2], to: hero[1], detail: hero[3] };
  const item = /^(.+?) · (.+?): (?:sai (.+?), )?entra (.+)$/.exec(step);
  if (item) return { kind: 'item', hero: item[1], slot: item[2], from: item[3] ?? '', to: item[4], detail: '' };
  const skills = /^(.+?): habilidades (.+)$/.exec(step);
  return skills ? { kind: 'skills', hero: skills[1], slot: '', from: '', to: '', detail: skills[2] } : null;
}

/** One choice among a few, side by side. */
export function choices<T>(options: ReadonlyArray<{ value: T; label: string }>, chosen: T | readonly T[], pick: (value: T) => void, name = ''): HTMLElement {
  const on = (value: T): boolean => (Array.isArray(chosen) ? chosen.includes(value) : value === chosen);
  const box = h(
    'div',
    'pn-seg',
    ...options.map(({ value, label }) => {
      const el = h('button', '', label) as HTMLButtonElement;
      el.type = 'button';
      el.setAttribute('aria-pressed', String(on(value)));
      el.addEventListener('click', () => pick(value));
      return el;
    }),
  );
  box.setAttribute('role', 'group');
  if (name) box.setAttribute('aria-label', name);
  return name ? h('div', 'pn-field', h('span', 'pn-label', name), box) : box;
}

export function progress(done: number, total: number): HTMLElement {
  const fill = h('i', '');
  fill.style.transform = `scaleX(${total > 0 ? Math.min(1, done / total).toFixed(3) : 0})`;
  return h('div', 'sv-bar-track', fill);
}
