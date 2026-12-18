import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateAndNormalizeConfig } from '../config/store';
import {
  APP_LANGUAGES,
  detectSystemLanguage,
  formatTrayVersion,
  LANGUAGE_META,
  normalizeLanguage,
  TRAY_STRINGS,
} from '../shared/i18n';

test('normalizeLanguage maps pt, en and es variants cleanly', () => {
  assert.equal(normalizeLanguage('pt-BR'), 'pt-BR');
  assert.equal(normalizeLanguage('pt'), 'pt-BR');
  assert.equal(normalizeLanguage('pt_PT'), 'pt-BR');
  assert.equal(normalizeLanguage('en'), 'en');
  assert.equal(normalizeLanguage('en-US'), 'en');
  assert.equal(normalizeLanguage('es'), 'es');
  assert.equal(normalizeLanguage('es-419'), 'es');
  assert.equal(normalizeLanguage('es_AR'), 'es');
  assert.equal(normalizeLanguage('fr-FR', 'en'), 'en');
  assert.equal(normalizeLanguage(null, 'pt-BR'), 'pt-BR');
});

test('detectSystemLanguage picks pt-BR, es or en based on OS locale', () => {
  assert.equal(detectSystemLanguage('pt-BR'), 'pt-BR');
  assert.equal(detectSystemLanguage('pt-PT'), 'pt-BR');
  assert.equal(detectSystemLanguage('es-ES'), 'es');
  assert.equal(detectSystemLanguage('es-MX'), 'es');
  assert.equal(detectSystemLanguage('en-US'), 'en');
  assert.equal(detectSystemLanguage('de-DE'), 'en');
  assert.equal(detectSystemLanguage(undefined), 'pt-BR');
});

test('all 3 languages define complete tray strings and metadata', () => {
  for (const lang of APP_LANGUAGES) {
    assert.ok(LANGUAGE_META[lang].short.length >= 2);
    assert.ok(LANGUAGE_META[lang].nativeName.length > 0);
    const tray = TRAY_STRINGS[lang];
    for (const [key, value] of Object.entries(tray)) {
      assert.ok(
        typeof value === 'string' && value.trim().length > 0,
        `Missing tray string "${key}" for ${lang}`,
      );
    }
    assert.ok(formatTrayVersion(tray.tooltipUpdateAvailable, 'v1.4.2').includes('v1.4.2'));
    assert.ok(!formatTrayVersion(tray.tooltipUpdateAvailable, 'v1.4.2').includes('vv'));
    assert.ok(formatTrayVersion(tray.windowTitleUpdate, '1.4.2').includes('v1.4.2'));
    assert.ok(formatTrayVersion(tray.updateMenuItem, '1.4.2').includes('v1.4.2'));
    assert.ok(formatTrayVersion(tray.updateNotifyTitle, '1.4.2').includes('v1.4.2'));
  }
});

test('config store preserves explicit language and normalizes variants', () => {
  const esConfig = validateAndNormalizeConfig({ language: 'es-AR' });
  assert.equal(esConfig.language, 'es');

  const enConfig = validateAndNormalizeConfig({ language: 'en-GB' });
  assert.equal(enConfig.language, 'en');

  const legacyConfig = validateAndNormalizeConfig({ theme: 'dark' });
  assert.equal(legacyConfig.language, undefined);
});
