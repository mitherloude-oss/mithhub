import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import * as ts from 'typescript';
import { GAME_CATALOG } from '../shared/catalog';
import { localizeProfileLabel } from '../shared/i18n';
import { L, setMessageLanguage } from '../shared/messages';
import { MESSAGES as MAIN } from '../shared/messages-data';

const SRC = path.join(__dirname, '..', '..', 'src');
type Dictionary = Readonly<Record<string, readonly [string, string]>>;

function parse(file: string): ts.SourceFile {
  return ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
}

function sourceFiles(...dirs: string[]): string[] {
  return dirs.flatMap((dir) =>
    fs
      .readdirSync(path.join(SRC, dir))
      .filter((name) => name.endsWith('.ts'))
      .map((name) => path.join(SRC, dir, name)),
  );
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

function templateText(node: ts.TemplateLiteral): string {
  return ts.isNoSubstitutionTemplateLiteral(node)
    ? node.text
    : node.head.text + node.templateSpans.map((span, i) => `{${i}}${span.literal.text}`).join('');
}

function taggedTexts(files: string[]): Set<string> {
  const found = new Set<string>();
  for (const file of files) {
    walk(parse(file), (node) => {
      if (!ts.isTaggedTemplateExpression(node) || node.tag.getText() !== 'L') return;
      let scope: ts.Node | undefined = node.parent;
      while (scope && !ts.isFunctionLike(scope)) scope = scope.parent;
      assert.ok(scope, `${file}: L\`...\` outside a function would freeze the language: ${node.getText()}`);
      found.add(templateText(node.template));
    });
  }
  return found;
}

/** The renderer is an ES module, so its dictionary is read from source instead of imported. */
function readDictionary(file: string): Dictionary {
  const entries: Record<string, readonly [string, string]> = {};
  walk(parse(file), (node) => {
    if (!ts.isPropertyAssignment(node) || !ts.isArrayLiteralExpression(node.initializer)) return;
    const [en, es] = node.initializer.elements.map((item) => (item as ts.StringLiteral).text);
    entries[(node.name as ts.StringLiteral).text] = [en, es];
  });
  return entries;
}

const RENDERER = readDictionary(path.join(SRC, 'renderer', 'messages-data.ts'));
const mainTexts = taggedTexts(sourceFiles('main', 'shared', 'config', 'preload'));
const rendererTexts = taggedTexts(sourceFiles('renderer'));

/** Brand names, symbols and terms players use in every language. */
const NEUTRAL_HTML = new Set([
  'MithHub', '⚡ Eco ✓', '💤 0 MB', 'Twitch & Kick', 'Twitch', 'Kick', 'Farm Ricochet',
  'RAM —', 'Português', 'English', 'Español', '(via',
  '--profile-directory', 'Imbuement (min)', 'https://discord.com/api/webhooks/...', 'Huntera', 'Discord',
]);
const NEUTRAL_TAGS = new Set([
  'MMO', 'Bosses', 'RPG', 'Skills', 'Pixel Art', 'Multi-char', 'Text MMO', 'Web3', 'Ronin', 'Polygon',
  'Chrome/Edge', 'Lives', 'Tibia-like', 'BR', 'Pokémon', 'Digimon', 'Idle', 'Party 4×',
]);

function htmlTexts(): Set<string> {
  const html = fs.readFileSync(path.join(SRC, 'renderer', 'index.html'), 'utf8');
  const i18n = fs.readFileSync(path.join(SRC, 'renderer', 'i18n.ts'), 'utf8');
  const idsWith = (fn: string): Set<string> =>
    new Set([...i18n.matchAll(new RegExp(`${fn}\\(\\s*'([\\w-]+)'`, 'g'))].map((m) => m[1]));
  const ownText = new Set([...idsWith('setText'), ...idsWith('setHtml')]);
  const ownTitle = idsWith('setTitle');
  const voidTags = new Set(['input', 'br', 'meta', 'link', 'path', 'rect', 'circle', 'polyline', 'line', 'img', 'hr']);
  const texts = new Set<string>();
  const open: Array<{ tag: string; id: string | undefined }> = [];

  for (const [, tagText, text] of html.replace(/<!--[^]*?-->/g, '').matchAll(/<([^>]+)>|([^<]+)/g)) {
    if (text !== undefined) {
      const clean = text.trim().replace(/\s+/g, ' ').replace(/&amp;/g, '&');
      if (/[A-Za-zÀ-ú]{2}/.test(clean) && !open.some(({ id }) => id && ownText.has(id))) texts.add(clean);
      continue;
    }
    const tag = /^\/?([\w!-]+)/.exec(tagText)?.[1].toLowerCase() ?? '';
    if (tagText.startsWith('/')) {
      while (open.length > 0 && open.pop()?.tag !== tag);
      continue;
    }
    const attribute = (name: string): string | undefined =>
      new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tagText)?.[1].replace(/&amp;/g, '&');
    const id = attribute('id');
    for (const name of ['title', 'placeholder', 'aria-label']) {
      const value = attribute(name);
      if (value && !(name === 'title' && id && ownTitle.has(id))) texts.add(value);
    }
    if (!voidTags.has(tag) && !tagText.endsWith('/') && !tag.startsWith('!')) open.push({ tag, id });
  }
  return texts;
}

const missingFrom = (dictionary: Dictionary, texts: Iterable<string>): string[] =>
  [...texts].filter((text) => !(text in dictionary));

describe('translations', () => {
  afterEach(() => setMessageLanguage('pt-BR'));

  it('has English and Spanish for every tagged text', () => {
    assert.ok(mainTexts.size > 200 && rendererTexts.size > 90);
    assert.deepEqual(missingFrom(MAIN, mainTexts), []);
    assert.deepEqual(missingFrom(RENDERER, rendererTexts), []);
  });

  it('has English and Spanish for every text written in index.html', () => {
    const missing = missingFrom(RENDERER, htmlTexts()).filter((text) => !NEUTRAL_HTML.has(text));
    assert.deepEqual(missing, []);
  });

  it('has English and Spanish for the game catalog', () => {
    const texts = GAME_CATALOG.flatMap((game) => [
      game.description,
      game.accounts.note,
      ...(game.rmt?.note ? [game.rmt.note] : []),
      ...game.tags.filter((tag) => !NEUTRAL_TAGS.has(tag)),
    ]);
    assert.deepEqual(missingFrom(RENDERER, texts), []);
  });

  it('keeps every placeholder and leaves no text empty or orphaned', () => {
    const placeholders = (text: string): string => (text.match(/\{\d+\}/g) ?? []).sort().join();
    for (const dictionary of [MAIN, RENDERER]) {
      for (const [source, translations] of Object.entries(dictionary)) {
        for (const text of translations) {
          assert.ok(text.trim(), source);
          assert.equal(placeholders(text), placeholders(source), source);
        }
      }
    }
    assert.deepEqual(Object.keys(MAIN).filter((text) => !mainTexts.has(text)), []);
    const used = new Set([
      ...rendererTexts,
      ...htmlTexts(),
      ...GAME_CATALOG.flatMap((game) => [game.description, game.accounts.note, game.rmt?.note ?? '', ...game.tags]),
    ]);
    assert.deepEqual(Object.keys(RENDERER).filter((text) => !used.has(text)), []);
  });

  it('finds no Portuguese text left outside the translation system', () => {
    const portuguese =
      /[ãõç]|\b(não|você|para|clique|abrir|fechar|jogos?|perfis|perfil|erro|aviso|lembretes?|canal|canais|navegador|inválid[oa]|falha|nenhum[a]?|aguardando|parado|faltam|todos|janela)\b/i;
    // valoridle-data, valoridle-rules-data and valoridle-export: names of a game that only exists in Portuguese, and the text about it.
    const skippedFiles =
      /(i18n|messages|messages-data|catalog|catalog-view|defaults|control-bridge|valoridle-data|valoridle-rules-data|valoridle-export)\.ts$/;
    const allowed = new Set(['Extensão Chrome']);
    const leftovers: string[] = [];
    for (const file of sourceFiles('main', 'shared', 'renderer', 'config', 'preload')) {
      if (skippedFiles.test(file)) continue;
      walk(parse(file), (node) => {
        const isText = ts.isStringLiteral(node) || ts.isTemplateLiteral(node);
        if (!isText || ts.isTaggedTemplateExpression(node.parent)) return;
        const text = ts.isStringLiteral(node) ? node.text : templateText(node);
        // Game protocol codes ("erro.login") and injected page scripts are not shown to anyone.
        if (/^[a-z][\w.-]*$/.test(text) || text.includes('=>') || allowed.has(text)) return;
        if (portuguese.test(text)) leftovers.push(`${path.basename(file)}: ${text}`);
      });
    }
    assert.deepEqual(leftovers, []);
  });

  it('switches language at runtime and fills the values', () => {
    const message = (): string => L`Nenhuma live parceira de ${'PokeIdle'} ao vivo agora.`;
    assert.equal(message(), 'Nenhuma live parceira de PokeIdle ao vivo agora.');
    setMessageLanguage('en');
    assert.equal(message(), 'No PokeIdle partner streams are live now.');
    setMessageLanguage('es');
    assert.equal(message(), 'No hay directos asociados de PokeIdle ahora.');
  });

  it('renames only untouched default profile labels', () => {
    assert.equal(localizeProfileLabel('Perfil 2', 'en'), 'Profile 2');
    assert.equal(localizeProfileLabel('Profile 2', 'es'), 'Perfil 2');
    assert.equal(localizeProfileLabel('Conta da Ana', 'en'), 'Conta da Ana');
  });
});
