import * as fs from 'node:fs';
import * as path from 'node:path';
import { app, BaseWindow, BrowserWindow, dialog } from 'electron';
import {
  extractZipEntries,
  parseExtensionManifest,
  sanitizeExtensionSlug,
  UNNAMED_EXTENSION,
  type ExtensionLocaleMessages,
  type InstalledExtensionInfo,
} from '../shared/extensions';
import type { ProfileConfig } from '../shared/types';
import { getProfileSession } from './sessions';
import { L } from '../shared/messages';

interface StoredExtensionRecord {
  slug: string;
  name: string;
  version: string;
  description: string;
  enabled: boolean;
  popupPath: string | null;
  unsupportedApis?: string[];
}

export class ExtensionManager {
  private readonly baseDir: string;
  private readonly registryPath: string;
  private records: StoredExtensionRecord[] = [];
  private readonly loadedIdsBySlug = new Map<string, Map<string, string>>();
  private readonly errorsBySlug = new Map<string, string>();
  private readonly popupWindows = new Map<string, BrowserWindow>();

  constructor(
    private readonly window: BaseWindow,
    private readonly getProfiles: () => ProfileConfig[],
    private readonly onStateChange: () => void,
    userDataDir?: string,
  ) {
    this.baseDir = path.join(userDataDir || app.getPath('userData'), 'extensions');
    this.registryPath = path.join(this.baseDir, 'registry.json');
    this.loadRegistry();
  }

  get snapshot(): InstalledExtensionInfo[] {
    return this.records.map((rec) => {
      const idMap = this.loadedIdsBySlug.get(rec.slug);
      const firstRuntimeId = idMap ? (idMap.values().next().value ?? null) : null;
      return {
        slug: rec.slug,
        name: rec.name,
        version: rec.version,
        description: rec.description,
        enabled: rec.enabled,
        popupPath: rec.popupPath,
        unsupportedApis: Array.isArray(rec.unsupportedApis) ? rec.unsupportedApis : [],
        runtimeId: firstRuntimeId,
        error: this.errorsBySlug.get(rec.slug) ?? null,
      };
    });
  }

  private loadRegistry(): void {
    try {
      if (!fs.existsSync(this.registryPath)) {
        this.records = [];
        return;
      }
      const parsed = JSON.parse(fs.readFileSync(this.registryPath, 'utf8')) as StoredExtensionRecord[];
      if (!Array.isArray(parsed)) {
        this.records = [];
        return;
      }
      this.records = parsed.filter(
        (rec) =>
          rec &&
          typeof rec.slug === 'string' &&
          fs.existsSync(path.join(this.baseDir, rec.slug, 'manifest.json')),
      );
      let migrated = false;
      for (const rec of this.records) {
        if (
          rec.name === UNNAMED_EXTENSION ||
          !rec.description ||
          !Array.isArray(rec.unsupportedApis) ||
          rec.popupPath === null
        ) {
          const dir = this.resolveExtensionDir(rec.slug);
          try {
            const resolved = this.readManifestFromDir(dir);
            if (rec.name === UNNAMED_EXTENSION && resolved.name !== UNNAMED_EXTENSION) {
              rec.name = resolved.name;
              migrated = true;
            }
            if (!rec.description && resolved.description) {
              rec.description = resolved.description;
              migrated = true;
            }
            if (rec.popupPath === null && resolved.popupPath !== null) {
              rec.popupPath = resolved.popupPath;
              migrated = true;
            }
            if (!Array.isArray(rec.unsupportedApis)) {
              rec.unsupportedApis = resolved.unsupportedApis;
              migrated = true;
            }
          } catch {
            // ignore
          }
        }
      }
      if (migrated) {
        this.saveRegistry();
      }
    } catch {
      this.records = [];
    }
  }

  private readManifestFromDir(dir: string): ReturnType<typeof parseExtensionManifest> {
    const rawJson = fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8');
    let defaultLocale: string | null = null;
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      if (typeof parsed.default_locale === 'string' && parsed.default_locale.trim()) {
        defaultLocale = parsed.default_locale.trim();
      }
    } catch {
      // let parseExtensionManifest surface invalid JSON
    }

    const localeCandidates = [defaultLocale, 'en', 'en_US', 'pt_BR'].filter(
      (loc): loc is string => Boolean(loc) && !loc!.includes('..') && !loc!.includes('/'),
    );
    let messages: ExtensionLocaleMessages | undefined;
    for (const loc of localeCandidates) {
      const messagesPath = path.join(dir, '_locales', loc, 'messages.json');
      try {
        if (fs.existsSync(messagesPath)) {
          messages = JSON.parse(fs.readFileSync(messagesPath, 'utf8')) as ExtensionLocaleMessages;
          break;
        }
      } catch {
        // try next locale
      }
    }
    // An extension that opens its page from a click on the Chrome bar (no popup) still has it at the root, like
    // "cockpit.html": with no bar here, that page is the one to open.
    const notWindows = /^(background|offscreen|sandbox|_generated_background_page)\b/i;
    let otherPages: string[] = [];
    try {
      otherPages = fs.readdirSync(dir).filter((file) => file.toLowerCase().endsWith('.html') && !notWindows.test(file)).sort();
    } catch {
      // no other page
    }
    const fallbackRootFiles = [...new Set(['home.html', 'popup.html', ...otherPages])].filter((file) => fs.existsSync(path.join(dir, file)));
    return parseExtensionManifest(rawJson, messages, fallbackRootFiles);
  }

  private saveRegistry(): void {
    fs.mkdirSync(this.baseDir, { recursive: true });
    const tmp = `${this.registryPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.records, null, 2), 'utf8');
    fs.renameSync(tmp, this.registryPath);
  }

  private resolveExtensionDir(slug: string): string {
    return path.join(this.baseDir, sanitizeExtensionSlug(slug));
  }

  async syncAllProfiles(): Promise<void> {
    const profiles = this.getProfiles();
    for (const rec of this.records) {
      if (rec.enabled) {
        await this.loadExtensionIntoProfiles(rec.slug, profiles);
      } else {
        this.unloadExtensionFromProfiles(rec.slug, profiles);
      }
    }
    this.onStateChange();
  }

  private async loadExtensionIntoProfiles(slug: string, profiles: ProfileConfig[]): Promise<void> {
    const extDir = this.resolveExtensionDir(slug);
    if (!fs.existsSync(path.join(extDir, 'manifest.json'))) {
      this.errorsBySlug.set(slug, L`Pasta da extensão ou manifest.json ausente.`);
      return;
    }

    let idMap = this.loadedIdsBySlug.get(slug);
    if (!idMap) {
      idMap = new Map<string, string>();
      this.loadedIdsBySlug.set(slug, idMap);
    }

    let lastError: string | null = null;
    for (const profile of profiles) {
      if (idMap.has(profile.partition)) continue;
      try {
        const sess = getProfileSession(profile);
        const loaded = await sess.extensions.loadExtension(extDir, { allowFileAccess: false });
        idMap.set(profile.partition, loaded.id);
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }
    }

    if (lastError && idMap.size === 0) {
      this.errorsBySlug.set(slug, lastError);
    } else {
      this.errorsBySlug.delete(slug);
    }
  }

  private unloadExtensionFromProfiles(slug: string, profiles: ProfileConfig[]): void {
    const idMap = this.loadedIdsBySlug.get(slug);
    if (!idMap) return;

    for (const profile of profiles) {
      const runtimeId = idMap.get(profile.partition);
      if (!runtimeId) continue;
      try {
        const sess = getProfileSession(profile);
        sess.extensions.removeExtension(runtimeId);
      } catch {
        // ignore if already unloaded
      }
      idMap.delete(profile.partition);
    }
    this.loadedIdsBySlug.delete(slug);
  }

  private uniqueSlug(base: string): string {
    const clean = sanitizeExtensionSlug(base);
    let candidate = clean;
    let suffix = 2;
    while (this.records.some((r) => r.slug === candidate)) {
      candidate = `${clean}-${suffix}`;
      suffix += 1;
    }
    return candidate;
  }

  private findManifestRoot(dir: string): string | null {
    if (fs.existsSync(path.join(dir, 'manifest.json'))) return dir;
    const entries = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory());
    if (entries.length === 1) {
      const nested = path.join(dir, entries[0].name);
      if (fs.existsSync(path.join(nested, 'manifest.json'))) return nested;
    }
    return null;
  }

  async installFromArchive(): Promise<InstalledExtensionInfo | null> {
    const picked = await dialog.showOpenDialog(this.window, {
      title: L`Selecionar extensão Chrome (.crx ou .zip)`,
      properties: ['openFile'],
      filters: [{ name: L`Extensões Chrome`, extensions: ['crx', 'zip'] }],
    });
    if (picked.canceled || picked.filePaths.length === 0) return null;

    const filePath = picked.filePaths[0];
    const rawBuffer = fs.readFileSync(filePath);
    const entries = extractZipEntries(rawBuffer);
    if (entries.length === 0) {
      throw new Error(L`O arquivo selecionado está vazio.`);
    }

    const baseName = path.basename(filePath);
    const slug = this.uniqueSlug(baseName);
    const stageDir = path.join(this.baseDir, `.stage-${slug}-${Date.now()}`);
    const finalDir = this.resolveExtensionDir(slug);

    try {
      fs.mkdirSync(stageDir, { recursive: true });
      const resolvedStage = path.resolve(stageDir);

      for (const entry of entries) {
        const target = path.resolve(stageDir, entry.name);
        if (!target.startsWith(`${resolvedStage}${path.sep}`)) {
          throw new Error(L`Caminho inválido na extensão: ${entry.name}`);
        }
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, entry.data);
      }

      const manifestRoot = this.findManifestRoot(stageDir);
      if (!manifestRoot) {
        throw new Error(L`manifest.json não encontrado dentro do pacote selecionado.`);
      }

      const manifest = this.readManifestFromDir(manifestRoot);

      fs.rmSync(finalDir, { recursive: true, force: true });
      fs.cpSync(manifestRoot, finalDir, { recursive: true });

      return await this.registerAndLoad(slug, manifest);
    } finally {
      fs.rmSync(stageDir, { recursive: true, force: true });
    }
  }

  async installFromFolder(): Promise<InstalledExtensionInfo | null> {
    const picked = await dialog.showOpenDialog(this.window, {
      title: L`Selecionar pasta da extensão descompactada (com manifest.json)`,
      properties: ['openDirectory'],
    });
    if (picked.canceled || picked.filePaths.length === 0) return null;

    const folderPath = picked.filePaths[0];
    const manifestRoot = this.findManifestRoot(folderPath);
    if (!manifestRoot) {
      throw new Error(L`A pasta selecionada não contém um arquivo manifest.json.`);
    }

    const manifest = this.readManifestFromDir(manifestRoot);
    const slug = this.uniqueSlug(manifest.name || path.basename(folderPath));
    const finalDir = this.resolveExtensionDir(slug);

    fs.mkdirSync(this.baseDir, { recursive: true });
    fs.rmSync(finalDir, { recursive: true, force: true });
    fs.cpSync(manifestRoot, finalDir, { recursive: true });

    return this.registerAndLoad(slug, manifest);
  }

  private async registerAndLoad(
    slug: string,
    manifest: ReturnType<typeof parseExtensionManifest>,
  ): Promise<InstalledExtensionInfo> {
    const record: StoredExtensionRecord = {
      slug,
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      enabled: true,
      popupPath: manifest.popupPath,
      unsupportedApis: manifest.unsupportedApis,
    };
    this.records.push(record);
    this.saveRegistry();
    await this.loadExtensionIntoProfiles(slug, this.getProfiles());
    this.onStateChange();
    const info = this.snapshot.find((item) => item.slug === slug);
    if (!info) throw new Error(L`Falha ao registrar extensão.`);
    return info;
  }

  async toggleExtension(slug: string, enabled: boolean): Promise<void> {
    const record = this.records.find((r) => r.slug === slug);
    if (!record) throw new Error(L`Extensão não encontrada.`);
    record.enabled = enabled;
    this.saveRegistry();

    const profiles = this.getProfiles();
    if (enabled) {
      await this.loadExtensionIntoProfiles(slug, profiles);
    } else {
      this.unloadExtensionFromProfiles(slug, profiles);
      this.closePopupsForSlug(slug);
    }
    this.onStateChange();
  }

  removeExtension(slug: string): void {
    const idx = this.records.findIndex((r) => r.slug === slug);
    if (idx === -1) throw new Error(L`Extensão não encontrada.`);

    this.unloadExtensionFromProfiles(slug, this.getProfiles());
    this.closePopupsForSlug(slug);
    this.errorsBySlug.delete(slug);
    this.records.splice(idx, 1);
    this.saveRegistry();

    const dir = this.resolveExtensionDir(slug);
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
    this.onStateChange();
  }

  async openExtensionPopup(slug: string, profileId: string): Promise<void> {
    const record = this.records.find((r) => r.slug === slug);
    if (!record) throw new Error(L`Extensão não encontrada.`);
    if (!record.enabled) throw new Error(L`Ative a extensão antes de abri-la.`);
    if (!record.popupPath) {
      throw new Error(
        L`Esta extensão não declara uma janela de popup (action.default_popup / side_panel.default_path).`,
      );
    }

    const profile = this.getProfiles().find((p) => p.id === profileId);
    if (!profile) throw new Error(L`Perfil inválido.`);

    await this.loadExtensionIntoProfiles(slug, [profile]);
    const runtimeId = this.loadedIdsBySlug.get(slug)?.get(profile.partition);
    if (!runtimeId) {
      throw new Error(
        this.errorsBySlug.get(slug) ||
          L`Não foi possível carregar esta extensão no Electron (ela pode exigir APIs exclusivas do Chrome).`,
      );
    }

    const popupKey = `${slug}:${profile.id}`;
    const existing = this.popupWindows.get(popupKey);
    if (existing && !existing.isDestroyed()) {
      if (existing.isMinimized()) existing.restore();
      existing.focus();
      return;
    }

    const popupUrl = `chrome-extension://${runtimeId}/${record.popupPath}`;
    const win = new BrowserWindow({
      parent: this.window,
      width: 420,
      height: 640,
      title: `${record.name} — ${profile.label}`,
      autoHideMenuBar: true,
      webPreferences: {
        session: getProfileSession(profile),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    this.popupWindows.set(popupKey, win);
    win.once('closed', () => this.popupWindows.delete(popupKey));
    await win.loadURL(popupUrl);
  }

  private closePopupsForSlug(slug: string): void {
    for (const [key, win] of [...this.popupWindows]) {
      if (key.startsWith(`${slug}:`)) {
        if (!win.isDestroyed()) win.destroy();
        this.popupWindows.delete(key);
      }
    }
  }

  dispose(): void {
    for (const win of this.popupWindows.values()) {
      if (!win.isDestroyed()) win.destroy();
    }
    this.popupWindows.clear();
  }
}
