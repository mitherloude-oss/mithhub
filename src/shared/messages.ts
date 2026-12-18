import type { AppLanguage } from './i18n';
import { MESSAGES } from './messages-data';

let language: AppLanguage = 'pt-BR';

/** Language used by every text the main process produces (dialogs, alerts, errors, Discord). */
export function setMessageLanguage(next: AppLanguage | undefined): void {
  language = next ?? 'pt-BR';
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
 */
export function L(strings: TemplateStringsArray, ...values: unknown[]): string {
  return translate(
    strings.reduce((text, part, index) => `${text}{${index - 1}}${part}`),
    values,
  );
}
