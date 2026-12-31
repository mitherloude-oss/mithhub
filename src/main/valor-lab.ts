import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { session, WebContentsView, type Session } from 'electron';
import { parseValorBuild, VALOR_SITE } from '../shared/valoridle';

const SOURCES = ['boot.js', 'motor.js', 'sim.js', 'trab.js', 'triagem.js', 'distribuir.js', 'equipe.js', 'fases.js', 'pets.js', 'refino.js', 'carregador.js', 'ciclo.js', 'mercado-tela.js', 'dados.js'];
const DOWNLOAD_TIMEOUT_MS = 60_000;
const MAX_FILE_CHARS = 8_000_000;
/** Measured: what each of the simulator's workers takes. */
const WORKER_BYTES = 120 * 1024 * 1024;

export interface ValorGameCode {
  build: string;
  arquivos: string[];
}

async function download(url: string): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  const text = await response.text();
  if (text.length > MAX_FILE_CHARS) throw new Error(`too big: ${url}`);
  return text;
}

/**
 * Processors the simulator may count on. It opens one worker for every two (8 at most), and fewer when
 * memory is short: at most half of what is free, or the open games would go to the disk. `most` caps it
 * (never below one worker).
 */
/**
 * Cores for an analysis the person asked for. While the PC is in use, 12 (the simulator then runs 6 workers
 * at low priority: about 5 minutes an account, two cores left for games and streams, the owner's choice); idle for
 * 5 minutes or in night mode, all of them. The answer is the same either way: the analysis counts fights, not time.
 */
export function personAnalysisCores(idleSeconds: number, night: boolean): number {
  return night || idleSeconds >= 300 ? Number.POSITIVE_INFINITY : 12;
}

export function simulatorCores(cpus: number, freeBytes: number, most = Number.POSITIVE_INFINITY): number {
  return Math.min(cpus, Math.max(2, most), Math.max(2, 2 * Math.floor(freeBytes / 2 / WORKER_BYTES)));
}

/**
 * The same code with a third of the size: without the pictures written inside it, and in a form that
 * takes one byte per letter in memory. Every worker keeps a copy, and nothing is drawn there.
 */
export function leanValorCode(source: string): string {
  return source.replace(/data:[a-z]+\/[\w.+-]+;base64,[A-Za-z0-9+/=]+/g, 'data:,').replace(/[^\x00-\xff]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** The public code of the build on air, kept on this PC; offline, the last one that worked. */
export function loadValorGame(folder: string): Promise<ValorGameCode> {
  let now = loading.get(folder);
  if (!now) loading.set(folder, (now = fetchValorGame(folder).finally(() => loading.delete(folder))));
  return now;
}

/** By folder: who asks while it downloads waits for the same download. */
const loading = new Map<string, Promise<ValorGameCode>>();

async function fetchValorGame(folder: string): Promise<ValorGameCode> {
  const file = path.join(folder, 'jogo.json');
  let kept: ValorGameCode | null = null;
  try {
    kept = JSON.parse(await fs.promises.readFile(file, 'utf8')) as ValorGameCode;
  } catch {
    // First time on this PC.
  }
  try {
    const live = parseValorBuild(await download(VALOR_SITE));
    if (!live) throw new Error('build not found');
    if (kept?.build === live.build) return kept;
    const game = { build: live.build, arquivos: await Promise.all(live.urls.map(download)) };
    try {
      await fs.promises.mkdir(folder, { recursive: true });
      await fs.promises.writeFile(`${file}.tmp`, JSON.stringify(game), 'utf8');
      await fs.promises.rename(`${file}.tmp`, file);
    } catch (error) {
      // A full disk, for example: the code is in memory, and is downloaded again next time.
      console.error('[valoridle] game code not kept:', error);
    }
    return game;
  } catch (error) {
    if (kept) return kept;
    throw error;
  }
}

/** The game code as the simulator takes it: already lean, and already in the text that goes to the page. */
export interface LeanValorGame {
  build: string;
  json: string;
}

/** By folder: parsing the 11 MB file and making it lean again took the main process ~100 ms on every analysis. */
const leanKept = new Map<string, LeanValorGame>();

/**
 * The code of the build the page of the game says it runs: no download nor file while it is the one
 * already in memory. Unknown or another build, it is loaded as before.
 */
export async function leanValorGame(folder: string, build: string | null): Promise<LeanValorGame> {
  const kept = leanKept.get(folder);
  if (kept && build && kept.build === build) return kept;
  const game = await loadValorGame(folder);
  if (kept?.build === game.build) return kept;
  const lean = { build: game.build, json: JSON.stringify({ build: game.build, arquivos: game.arquivos.map(leanValorCode) }) };
  leanKept.set(folder, lean);
  return lean;
}

export interface ValorLabJob {
  entry: 'triagem.js' | 'pets.js' | 'refino.js' | 'carregador.js' | 'ciclo.js' | 'fases.js' | 'dados.js';
  args: string[];
  files: Record<string, string>;
  /** Fewer cores than the PC has: one worker for every two. */
  maxCores?: number;
}

const running = new Set<WebContentsView>();

/** The session outlives the analysis: its handlers stay out of there, or they would keep the game code in memory. */
function isolatedSession(): Session {
  const ses = session.fromPartition('valor-lab');
  ses.enableNetworkEmulation({ offline: true });
  ses.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !/^(about|blob):/.test(details.url) }));
  ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  return ses;
}

/**
 * Fights with the game's own code in a page of its own: sandboxed by the system, without Node, files,
 * logins or network. Only the text of the result comes out.
 */
export function startValorLab(game: LeanValorGame, job: ValorLabJob, timeoutMs: number): { result: Promise<string>; stop: () => void; cores: number } {
  const { maxCores, ...work } = job;
  const cores = simulatorCores(os.cpus().length, os.freemem(), maxCores);
  const ses = isolatedSession();
  const view = new WebContentsView({ webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  const contents = view.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event) => event.preventDefault());
  // Nothing else holds the view: without this, a long analysis loses its page to the garbage collector.
  running.add(view);
  const stop = (): void => {
    running.delete(view);
    if (!contents.isDestroyed()) contents.close();
  };
  const run = async (): Promise<string> => {
    const folder = path.join(__dirname, '..', 'sim');
    const sources = Object.fromEntries(await Promise.all(SOURCES.map(async (name) => [name, await fs.promises.readFile(path.join(folder, name), 'utf8')] as const)));
    await contents.loadURL('about:blank');
    try {
      // The games keep priority: the analysis only uses what is left of the CPU.
      os.setPriority(contents.getOSProcessId(), os.constants.priority.PRIORITY_LOW);
    } catch {
      // Not allowed on this system; it still runs.
    }
    const setup = { ...work, args: [...work.args, '--saida', 'output'], sources, cores };
    const output: unknown = await contents.executeJavaScript(`new Promise((resolve, reject) => {
      const setup = ${JSON.stringify(setup)};
      setup.game = ${game.json};
      const worker = new Worker(URL.createObjectURL(new Blob([setup.sources['boot.js']])));
      let problem = '';
      worker.onerror = (event) => reject(new Error(event.message));
      worker.onmessage = ({ data }) => {
        if (data.problem) problem = data.problem;
        else if (data.exit === 0) resolve(data.output);
        else if ('exit' in data) reject(new Error(problem || 'stopped'));
      };
      worker.postMessage(setup);
    })`);
    if (typeof output !== 'string') throw new Error('no result');
    return output;
  };
  let limit: NodeJS.Timeout | undefined;
  const ended = new Promise<never>((_resolve, reject) => {
    contents.once('render-process-gone', () => reject(new Error('renderer gone')));
    contents.once('destroyed', () => reject(new Error('stopped')));
    limit = setTimeout(() => reject(new Error('timeout')), timeoutMs);
    limit.unref();
  });
  const result = Promise.race([run(), ended]).finally(() => {
    // Left running, it would hold the whole game code in memory until the limit.
    clearTimeout(limit);
    stop();
  });
  return { result, stop, cores };
}
