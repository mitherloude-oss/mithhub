import type { AppLanguage } from '../shared/types.js';
import { MESSAGES } from './messages-data.js';

let language: AppLanguage = 'pt-BR';

export function setMessageLanguage(next: AppLanguage): void {
  language = next;
}

/** Looks up a Portuguese source text; `{0}`, `{1}`... mark the interpolated values. */
export function translate(source: string, values: readonly unknown[] = []): string {
  const entry = language === 'pt-BR' ? undefined : MESSAGES[source];
  const template = entry ? entry[language === 'en' ? 0 : 1] : source;
  return template.replace(/\{(\d+)\}/g, (_match, index: string) => String(values[Number(index)] ?? ''));
}

/**
 * Tags a user-facing text written in Portuguese: L`Perfil ${n} salvo`.
 * Tests fail when a tagged text has no English and Spanish version in messages-data.ts.
 * (Mirrors src/shared/messages.ts: the page loads ES modules, the main process CommonJS.)
 */
export function L(strings: TemplateStringsArray, ...values: unknown[]): string {
  return translate(
    strings.reduce((text, part, index) => `${text}{${index - 1}}${part}`),
    values,
  );
}

const TEXT_ATTRIBUTES = ['title', 'placeholder', 'aria-label'] as const;

/** Translates the Portuguese texts written directly in index.html. */
export class StaticTexts {
  private readonly entries: Array<{ write: (text: string) => void; source: string }> = [];

  constructor(root: HTMLElement) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const raw = node.textContent ?? '';
      const source = raw.trim().replace(/\s+/g, ' ');
      if (!(source in MESSAGES)) continue;
      const target = node;
      const [, before, after] = /^(\s*)[^]*?(\s*)$/.exec(raw)!;
      this.entries.push({ source, write: (text) => (target.textContent = before + text + after) });
    }
    for (const element of root.querySelectorAll('[title], [placeholder], [aria-label]')) {
      for (const name of TEXT_ATTRIBUTES) {
        const source = element.getAttribute(name);
        if (source && source in MESSAGES) {
          this.entries.push({ source, write: (text) => element.setAttribute(name, text) });
        }
      }
    }
  }

  /** Runs before the id-based translations and dynamic renders, which then overwrite what they own. */
  apply(): void {
    for (const { source, write } of this.entries) write(translate(source));
  }
}
