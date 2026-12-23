import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { finished } from 'node:stream/promises';
import { app, BaseWindow, dialog, shell } from 'electron';
import {
  buildLinuxAppImageLaunchPlan,
  CAN_INSTALL_UPDATES,
  compareSemver,
  GITHUB_RELEASES_API_URL,
  GITHUB_RELEASES_LATEST_URL,
  isTrustedGithubDownloadUrl,
  matchesDigest,
  selectReleaseAsset,
  type GithubReleaseAsset,
  type UpdateSnapshot,
} from '../shared/updater';
import { L } from '../shared/messages';

interface GithubReleaseResponse {
  tag_name?: string;
  html_url?: string;
  body?: string;
  assets?: GithubReleaseAsset[];
}

export class AppUpdater {
  private state: UpdateSnapshot;
  private matchedAsset: GithubReleaseAsset | null = null;
  private periodicTimer: NodeJS.Timeout | null = null;
  private startupTimer: NodeJS.Timeout | null = null;
  private lastCheckedAt = 0;
  private disposed = false;
  /** The question is on the screen: a second click must not download twice. */
  private asking = false;

  constructor(
    private readonly window: BaseWindow,
    private readonly onStateChange: () => void,
    /** Versions built on this PC have their own button; the public ones would only go back in time. */
    private readonly builtHere = false,
  ) {
    this.state = {
      currentVersion: app.getVersion(),
      latestVersion: null,
      status: 'idle',
      releaseUrl: GITHUB_RELEASES_LATEST_URL,
      releaseNotes: null,
      assetName: null,
      downloadPercent: 0,
      error: null,
      canInstall: CAN_INSTALL_UPDATES,
    };
  }

  get snapshot(): UpdateSnapshot {
    return { ...this.state };
  }

  startAutoCheck(): void {
    this.startupTimer = setTimeout(() => {
      if (!this.disposed) void this.checkForUpdates(false);
    }, 2000);
    this.periodicTimer = setInterval(() => {
      if (!this.disposed) void this.checkForUpdates(false);
    }, 60 * 60 * 1000);
  }

  checkIfStale(minAgeMs = 20 * 60 * 1000): void {
    if (this.disposed) return;
    if (this.state.status === 'checking' || this.state.status === 'downloading') return;
    if (Date.now() - this.lastCheckedAt < minAgeMs) return;
    void this.checkForUpdates(false);
  }

  dispose(): void {
    this.disposed = true;
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.periodicTimer) {
      clearInterval(this.periodicTimer);
      this.periodicTimer = null;
    }
  }

  private setState(partial: Partial<UpdateSnapshot>): void {
    this.state = { ...this.state, ...partial };
    this.onStateChange();
  }

  async checkForUpdates(manual = false): Promise<UpdateSnapshot> {
    if (this.state.status === 'downloading' || this.state.status === 'checking') {
      return this.snapshot;
    }

    this.lastCheckedAt = Date.now();
    if (this.builtHere && CAN_INSTALL_UPDATES) {
      this.setState({ status: manual ? 'up-to-date' : 'idle', latestVersion: this.state.currentVersion, error: null });
      return this.snapshot;
    }
    this.setState({ status: 'checking', error: null });

    try {
      const response = await fetch(GITHUB_RELEASES_API_URL, {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': `MithHub/${this.state.currentVersion}`,
        },
        signal: AbortSignal.timeout(12_000),
      });

      if (!response.ok) {
        throw new Error(L`GitHub retornou HTTP ${response.status}`);
      }

      const data = (await response.json()) as GithubReleaseResponse;
      const tag = (data.tag_name || '').trim();
      const latestVersion = tag.replace(/^v/i, '') || null;
      const releaseUrl =
        data.html_url && isTrustedGithubDownloadUrl(data.html_url)
          ? data.html_url
          : GITHUB_RELEASES_LATEST_URL;
      const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
      const asset = selectReleaseAsset(
        Array.isArray(data.assets) ? data.assets : [],
        process.platform,
        isPortable,
      );

      if (latestVersion && compareSemver(latestVersion, this.state.currentVersion) > 0) {
        this.matchedAsset = asset;
        this.setState({
          latestVersion,
          status: 'available',
          releaseUrl,
          releaseNotes: typeof data.body === 'string' ? data.body.trim().slice(0, 1200) : null,
          assetName: asset?.name ?? null,
          downloadPercent: 0,
          error: null,
        });
      } else {
        this.matchedAsset = null;
        this.setState({
          latestVersion: latestVersion ?? this.state.currentVersion,
          status: manual ? 'up-to-date' : 'idle',
          releaseUrl,
          releaseNotes: null,
          assetName: null,
          downloadPercent: 0,
          error: null,
        });
      }
    } catch (error) {
      // Without internet for a moment, the new version already found is still there.
      this.setState({
        status: manual ? 'error' : this.matchedAsset ? 'available' : 'idle',
        error: manual
          ? error instanceof Error
            ? error.message
            : L`Falha ao consultar atualizações no GitHub`
          : null,
      });
    }

    return this.snapshot;
  }

  async openReleasePage(): Promise<void> {
    const target = isTrustedGithubDownloadUrl(this.state.releaseUrl)
      ? this.state.releaseUrl
      : GITHUB_RELEASES_LATEST_URL;
    await shell.openExternal(target);
  }

  async installUpdate(): Promise<UpdateSnapshot> {
    if (this.asking || this.state.status === 'downloading') return this.snapshot;
    this.asking = true;
    try {
      return await this.askAndInstall();
    } finally {
      this.asking = false;
    }
  }

  private async askAndInstall(): Promise<UpdateSnapshot> {
    if (this.state.status !== 'available' && this.state.status !== 'ready') {
      const checked = await this.checkForUpdates(true);
      if (checked.status !== 'available') return checked;
    }

    if (!CAN_INSTALL_UPDATES) {
      await this.openReleasePage();
      return this.snapshot;
    }

    const asset = this.matchedAsset;
    if (!asset || !isTrustedGithubDownloadUrl(asset.browser_download_url)) {
      await this.openReleasePage();
      return this.snapshot;
    }

    const versionLabel = this.state.latestVersion ? `v${this.state.latestVersion}` : L`nova versão`;
    const isPortable = Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
    const isAppImage = process.platform === 'linux' && Boolean(process.env.APPIMAGE);

    const confirm = await dialog.showMessageBox(this.window, {
      type: 'info',
      title: L`Atualizar para ${versionLabel}`,
      message: L`Nova versão disponível: MithHub ${versionLabel}`,
      detail:
        L`Versão atual: v${this.state.currentVersion}\n` +
        L`Arquivo: ${asset.name}\n\n` +
        L`Seus perfis (P1–P4), logins, jogos cadastrados e configurações continuam 100% preservados.\n\n` +
        (isPortable
          ? L`Modo Portátil detectado: o novo executável será baixado e aberto automaticamente.`
          : isAppImage
            ? L`AppImage detectado: o app baixará a nova versão e reiniciará automaticamente.`
            : L`O instalador será baixado do GitHub e iniciado automaticamente.`),
      buttons: [L`Baixar e atualizar (${versionLabel})`, L`Abrir no GitHub ↗`, L`Agora não`],
      defaultId: 0,
      cancelId: 2,
    });

    if (confirm.response === 1) {
      await this.openReleasePage();
      return this.snapshot;
    }
    if (confirm.response !== 0) {
      return this.snapshot;
    }

    const targetDir = this.resolveDownloadDirectory(isPortable, isAppImage);
    const safeName = path.basename(asset.name).replace(/[^a-zA-Z0-9._-]/g, '_');
    const destinationPath = path.join(targetDir, safeName);
    const tempPath = `${destinationPath}.part`;

    this.setState({ status: 'downloading', downloadPercent: 1, error: null });

    try {
      const response = await fetch(asset.browser_download_url, {
        redirect: 'follow',
        headers: {
          'User-Agent': `MithHub/${this.state.currentVersion}`,
        },
      });

      if (!response.ok || !response.body) {
        throw new Error(L`Falha no download (HTTP ${response.status})`);
      }

      if (!isTrustedGithubDownloadUrl(response.url)) {
        throw new Error(L`URL de redirecionamento do download não reconhecida.`);
      }

      const totalBytes = Number(response.headers.get('content-length') || asset.size || 0);
      fs.mkdirSync(targetDir, { recursive: true });
      const writer = fs.createWriteStream(tempPath);
      // Listened to from the start: a full disk in the middle of the download must not take the hub down.
      const written = finished(writer);
      written.catch(() => {});
      const reader = response.body.getReader();
      const hash = createHash('sha256');
      let downloaded = 0;
      let lastPercent = 1;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done || writer.errored) break;
          if (value) {
            writer.write(Buffer.from(value));
            hash.update(value);
            downloaded += value.byteLength;
            if (totalBytes > 0) {
              const pct = Math.max(1, Math.min(99, Math.round((downloaded / totalBytes) * 100)));
              if (pct !== lastPercent) {
                lastPercent = pct;
                this.setState({ downloadPercent: pct });
              }
            }
          }
        }
      } finally {
        writer.end();
        await written;
      }

      if (!matchesDigest(asset.digest, hash.digest('hex'))) {
        throw new Error(L`O arquivo baixado não é igual ao publicado.`);
      }
      fs.renameSync(tempPath, destinationPath);
      this.setState({ status: 'ready', downloadPercent: 100 });

      await this.launchDownloadedArtifact(destinationPath, isPortable, isAppImage);
    } catch (error) {
      try {
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
      } catch {
        // ignore temp cleanup failure
      }
      const message = error instanceof Error ? error.message : L`Erro ao baixar atualização`;
      this.setState({ status: 'available', downloadPercent: 0, error: message });
      if (!this.window.isDestroyed()) {
        const retry = await dialog.showMessageBox(this.window, {
          type: 'warning',
          title: L`Falha ao baixar atualização`,
          message: L`Não foi possível concluir o download automático.`,
          detail: L`${message}\n\nVocê pode baixar manualmente direto na página da release no GitHub.`,
          buttons: [L`Abrir página no GitHub ↗`, L`Fechar`],
          defaultId: 0,
          cancelId: 1,
        });
        if (retry.response === 0) {
          await this.openReleasePage();
        }
      }
    }

    return this.snapshot;
  }

  private resolveDownloadDirectory(isPortable: boolean, isAppImage: boolean): string {
    if (isPortable && process.env.PORTABLE_EXECUTABLE_FILE) {
      const dir = path.dirname(process.env.PORTABLE_EXECUTABLE_FILE);
      try {
        fs.accessSync(dir, fs.constants.W_OK);
        return dir;
      } catch {
        // fall through to Downloads
      }
    }
    if (isAppImage && process.env.APPIMAGE) {
      const dir = path.dirname(process.env.APPIMAGE);
      try {
        fs.accessSync(dir, fs.constants.W_OK);
        return dir;
      } catch {
        // fall through to Downloads
      }
    }
    try {
      return app.getPath('downloads');
    } catch {
      return os.tmpdir();
    }
  }

  private async launchDownloadedArtifact(
    filePath: string,
    isPortable: boolean,
    isAppImage: boolean,
  ): Promise<void> {
    if (process.platform === 'linux' && /\.AppImage$/i.test(filePath)) {
      fs.chmodSync(filePath, 0o755);
      const currentAppImage = process.env.APPIMAGE;
      let targetToLaunch = filePath;

      if (isAppImage && currentAppImage && path.resolve(currentAppImage) !== path.resolve(filePath)) {
        try {
          fs.renameSync(filePath, currentAppImage);
          targetToLaunch = currentAppImage;
        } catch {
          targetToLaunch = filePath;
        }
      }

      const env: NodeJS.ProcessEnv = { ...process.env };
      delete env.ELECTRON_RUN_AS_NODE;

      const plan = this.inspectLinuxAppImageLaunch();
      if (plan.extractAndRun) {
        env.APPIMAGE_EXTRACT_AND_RUN = '1';
      }

      // The new version starts before this one is gone, so let it become the only hub.
      await this.handOver(targetToLaunch, plan.args, env);
      return;
    }

    if (process.platform === 'win32' && /\.exe$/i.test(filePath)) {
      if (isPortable) {
        await this.handOver(filePath, []);
        return;
      }

      // Installs over this version without questions and opens the hub again.
      await this.handOver(filePath, ['--updated', '/S', '--force-run']);
      return;
    }

    shell.showItemInFolder(filePath);
  }

  /** Opens the new file and closes this hub; when it does not open, this one stays the only hub and shows the file. */
  private async handOver(file: string, args: string[], env: NodeJS.ProcessEnv = process.env): Promise<void> {
    app.releaseSingleInstanceLock();
    const child = await new Promise<ChildProcess | null>((resolve) => {
      try {
        // Refused on the spot (an antivirus, for example), Windows makes it throw instead of telling by the event.
        const opened = spawn(file, args, { detached: true, stdio: 'ignore', env });
        opened.once('spawn', () => resolve(opened));
        opened.once('error', () => resolve(null));
      } catch {
        resolve(null);
      }
    });
    if (!child) {
      app.requestSingleInstanceLock();
      shell.showItemInFolder(file);
      return;
    }
    child.unref();
    app.quit();
  }

  private inspectLinuxAppImageLaunch() {
    const hasFuseDevice = fs.existsSync('/dev/fuse');
    const libFuseCandidates = [
      '/lib/x86_64-linux-gnu/libfuse.so.2',
      '/usr/lib/x86_64-linux-gnu/libfuse.so.2',
      '/usr/lib64/libfuse.so.2',
      '/usr/lib/libfuse.so.2',
      '/lib/aarch64-linux-gnu/libfuse.so.2',
      '/usr/lib/aarch64-linux-gnu/libfuse.so.2',
    ];
    const hasLibFuse2 = libFuseCandidates.some((p) => {
      try {
        return fs.existsSync(p);
      } catch {
        return false;
      }
    });

    let noNewPrivs = false;
    try {
      const status = fs.readFileSync('/proc/self/status', 'utf8');
      noNewPrivs = /^NoNewPrivs:\s*1\b/m.test(status);
    } catch {
      // ignore
    }

    let appArmorRestrictsUserNs = false;
    try {
      const val = fs
        .readFileSync('/proc/sys/kernel/apparmor_restrict_unprivileged_userns', 'utf8')
        .trim();
      appArmorRestrictsUserNs = val === '1';
    } catch {
      // ignore
    }

    const parentUsedNoSandbox = process.argv.includes('--no-sandbox');
    return buildLinuxAppImageLaunchPlan({
      hasFuseDevice,
      hasLibFuse2,
      noNewPrivs,
      appArmorRestrictsUserNs,
      parentUsedNoSandbox,
    });
  }
}
