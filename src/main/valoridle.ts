import { spawn, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { clipboard, type WebContents } from 'electron';
import { gameSaveRule, readSaveFromStorage } from '../shared/game-saves';
import { L } from '../shared/messages';
import { VALOR_GAME_ID } from '../shared/summary';
import {
  parseValorAnalysis,
  parseValorStages,
  summarizeValorSave,
  type ValorAnalysisKind,
  type ValorAnalysisState,
  type ValorIdleSnapshot,
  type ValorIdleSummary,
} from '../shared/valoridle';
import { readValorMarket, valorContext, type ValorCopyReport, type ValorMarketRow } from '../shared/valoridle-export';
import { parseValorSetup, pressValorAction, setupOfSave, valorActions, type ValorAction, type ValorSetup } from '../shared/valoridle-swaps';

const POLL_INTERVAL_MS = 60_000;
const FIRST_READ_MS = 8_000;
const READ_TIMEOUT_MS = 5_000;
const ANALYSIS_TIMEOUT_MS = 6 * 60_000;
const ISOLATED_WORLD_ID = 1003;
// A new account's save is small: the content is what is checked.
const MIN_SAVE_CHARS = 200;
const PRESS_GAP_MS = 450;
/** The game and its server take a moment to settle a change; some only stay on the second try. */
const SETTLE_MS = 4_000;
const IDLE_SWAPS = { status: 'idle', left: 0, total: 0, canUndo: false } as const;

interface PageRead {
  save: string | null;
  build: string | null;
  market: ValorMarketRow[];
}

function stamp(now: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
}

/** Looks at the ValorIdle panels already open in the hub and runs the local analysis tool on request. */
export class ValorIdleManager {
  private readonly panels = new Map<string, WebContents>();
  private readonly summaries = new Map<string, ValorIdleSummary>();
  private readonly timers = new Set<NodeJS.Timeout>();
  private readonly tool: string;
  private readonly interval: NodeJS.Timeout;
  private child: ChildProcess | null = null;
  private disposed = false;
  private analysis: ValorAnalysisState;
  /** Team of the analysis on screen, and the setup to go back to after applying it. */
  private wanted: ValorSetup | null = null;
  private before: ValorSetup | null = null;

  constructor(
    private readonly toolDir: string,
    private readonly onStateChange: () => void,
  ) {
    this.tool = path.join(toolDir, 'ferramentas', 'sim', 'triagem.js');
    this.analysis = {
      available: fs.existsSync(this.tool),
      running: false,
      startedAt: null,
      error: null,
      outdated: false,
      kind: 'new',
      profileId: null,
      result: null,
      stages: null,
      swaps: { ...IDLE_SWAPS },
    };
    this.interval = setInterval(() => void this.poll(), POLL_INTERVAL_MS);
  }

  get snapshot(): ValorIdleSnapshot {
    return { profiles: Object.fromEntries(this.summaries), analysis: { ...this.analysis } };
  }

  observe(profileId: string, contents: WebContents): void {
    if (this.disposed) return;
    this.panels.set(profileId, contents);
    contents.on('did-finish-load', () => {
      const timer = setTimeout(() => {
        this.timers.delete(timer);
        void this.poll();
      }, FIRST_READ_MS);
      this.timers.add(timer);
    });
    contents.once('destroyed', () => {
      if (this.panels.get(profileId) !== contents) return;
      this.panels.delete(profileId);
      if (this.summaries.delete(profileId) && !this.disposed) this.onStateChange();
    });
  }

  /** Copies the current save to the tool's folder and runs it with Electron's own Node. */
  async analyze(profileId: string, kind: ValorAnalysisKind = 'new'): Promise<void> {
    if (this.analysis.swaps.status === 'running') throw new Error(L`Espere as trocas terminarem.`);
    if (this.analysis.running) throw new Error(L`A análise já está rodando.`);
    if (!fs.existsSync(this.tool)) throw new Error(L`A ferramenta de análise não foi encontrada neste PC.`);
    this.analysis = { ...this.analysis, available: true, running: true, startedAt: Date.now(), error: null, kind, profileId, result: null, stages: null, swaps: { ...IDLE_SWAPS } };
    this.wanted = null;
    this.before = null;
    this.onStateChange();
    try {
      const page = await this.read(profileId, kind === 'market');
      if (!page?.save || page.save.length < MIN_SAVE_CHARS || !summarizeValorSave(page.save)) {
        throw new Error(L`Não achei o save: abra o ValorIdle no hub e entre na conta.`);
      }
      this.noteBuild(page.build);
      if (kind === 'market' && page.market.length === 0) {
        throw new Error(L`Nenhum anúncio na tela: abra o Mercado no jogo, filtre o que quer ver e toque em "Ver mais anúncios".`);
      }
      const saves = path.join(this.toolDir, 'dados', 'saves');
      await fs.promises.mkdir(saves, { recursive: true });
      const file = path.join(saves, `save-${stamp(new Date())}.json`);
      await fs.promises.writeFile(file, page.save, 'utf8');
      await fs.promises.copyFile(file, path.join(saves, 'save-atual.json'));
      const marketFile = path.join(os.tmpdir(), `mithhub-mercado-${process.pid}.json`);
      if (kind === 'market') await fs.promises.writeFile(marketFile, JSON.stringify(page.market), 'utf8');
      const options: Record<ValorAnalysisKind, string[]> = {
        new: [],
        all: ['--itens', 'todos', '--herois', 'todos'],
        market: ['--mercado', marketFile],
        stages: [],
      };
      void this.run(file, kind, options[kind]);
    } catch (error) {
      this.finish({ error: error instanceof Error ? error.message : String(error) });
    }
  }

  dispose(): void {
    this.disposed = true;
    clearInterval(this.interval);
    for (const timer of this.timers) clearTimeout(timer);
    this.child?.kill();
    this.panels.clear();
    this.summaries.clear();
  }

  private finish(changes: Partial<ValorAnalysisState>): void {
    this.analysis = { ...this.analysis, running: false, ...changes };
    if (!this.disposed) this.onStateChange();
  }

  private async run(saveFile: string, kind: ValorAnalysisKind, options: string[]): Promise<void> {
    const startedAt = Date.now();
    const output = path.join(os.tmpdir(), `mithhub-analise-${process.pid}.json`);
    try {
      const code = await new Promise<number | null>((resolve, reject) => {
        const child = spawn(process.execPath, [kind === 'stages' ? path.join(path.dirname(this.tool), 'fases.js') : this.tool, saveFile, ...options, '--saida', output], {
          cwd: path.dirname(this.tool),
          env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
          stdio: 'ignore',
          windowsHide: true,
          timeout: ANALYSIS_TIMEOUT_MS,
        });
        this.child = child;
        child.once('spawn', () => {
          // The games keep priority: the analysis only uses what is left of the CPU.
          try {
            if (child.pid) os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
          } catch {
            // Not allowed on this system; it still runs.
          }
        });
        child.once('error', reject);
        child.once('exit', resolve);
      });
      const text = code === 0 ? await fs.promises.readFile(output, 'utf8') : '';
      if (kind === 'stages') {
        const stages = parseValorStages(text);
        this.finish(stages ? { stages } : { error: L`A análise parou antes do fim.` });
        return;
      }
      const result = parseValorAnalysis(text, Date.now(), Math.round((Date.now() - startedAt) / 1000));
      // What is on the Market is not in the account yet: there is nothing to put on.
      if (result && kind !== 'market' && result.steps.length > 0) this.wanted = parseValorSetup(text);
      const actions = this.wanted ? valorActions(await fs.promises.readFile(saveFile, 'utf8'), this.wanted) : null;
      this.finish(result ? { result, swaps: { ...IDLE_SWAPS, total: actions?.length ?? 0, left: actions?.length ?? 0 } } : { error: L`A análise parou antes do fim.` });
    } catch {
      this.finish({ error: L`A análise parou antes do fim.` });
    } finally {
      this.child = null;
      void fs.promises.rm(output, { force: true }).catch(() => {});
    }
  }

  private noteBuild(build: string | null): void {
    if (!build) return;
    try {
      const engine = fs.readFileSync(path.join(path.dirname(this.tool), 'motor.js'), 'utf8');
      const known = /VER = process\.env\.BUILD \|\| '(\w+)'/.exec(engine)?.[1];
      this.analysis = { ...this.analysis, outdated: known !== undefined && known !== build };
    } catch {
      // Tool not installed: nothing to compare.
    }
  }

  private async read(profileId: string, withMarket = false): Promise<PageRead | null> {
    const contents = this.panels.get(profileId);
    if (!contents || contents.isDestroyed() || contents.isCrashed() || contents.isLoadingMainFrame()) return null;
    const rule = gameSaveRule(VALOR_GAME_ID, contents.getURL());
    if (!rule) return null;
    const read: unknown = await Promise.race([
      contents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD_ID, [
        {
          code: `(() => ({
            save: (${readSaveFromStorage.toString()})(localStorage, ${JSON.stringify(rule.keyPattern)}),
            build: [...document.scripts].map((s) => /SITE_BUILD\\s*=\\s*"(\\w+)"/.exec(s.textContent)?.[1]).find(Boolean) ?? null,
            market: ${withMarket ? `(${readValorMarket.toString()})(document)` : '[]'},
          }))()`,
        },
      ]),
      new Promise((resolve) => setTimeout(resolve, READ_TIMEOUT_MS, null)),
    ]);
    if (!read || typeof read !== 'object') return null;
    const { save, build, market } = read as Record<string, unknown>;
    return {
      save: typeof save === 'string' ? save : null,
      build: typeof build === 'string' ? build : null,
      market: Array.isArray(market) ? (market as ValorMarketRow[]) : [],
    };
  }

  /** Puts the account, with the context another AI needs, in the clipboard. */
  async copyContext(profileId: string): Promise<ValorCopyReport> {
    const page = await this.read(profileId, true);
    const context = page?.save ? valorContext(page.save, page.market, Date.now(), page.build) : null;
    if (!context) throw new Error(L`Não achei o save: abra o ValorIdle no hub e entre na conta.`);
    clipboard.writeText(context.text);
    return context.report;
  }

  /** Puts on exactly what the analysis on screen shows, or goes back to how it was before. */
  async applySwaps(profileId: string, undo: boolean): Promise<void> {
    const setup = undo ? this.before : this.wanted;
    if (this.analysis.running || this.analysis.swaps.status === 'running') throw new Error(L`Espere as trocas terminarem.`);
    if (!setup || this.analysis.profileId !== profileId) throw new Error(L`Analise esta conta primeiro.`);
    const save = async (): Promise<string> => {
      const page = await this.read(profileId);
      if (!page?.save) throw new Error(L`Não achei o save: abra o ValorIdle no hub e entre na conta.`);
      return page.save;
    };
    const start = await save();
    let actions = valorActions(start, setup, undo);
    if (!actions) throw new Error(L`A conta mudou desde a análise: analise de novo antes de aplicar.`);
    const total = actions.length;
    if (!undo) this.before = setupOfSave(start);
    const report = (status: ValorAnalysisState['swaps']['status'], left: number): void => {
      this.analysis = { ...this.analysis, swaps: { status, left, total, canUndo: !undo && this.before !== null } };
      if (!this.disposed) this.onStateChange();
    };
    report('running', total);
    try {
      for (let round = 0; round < 3 && actions.length > 0; round += 1) {
        for (const action of actions) await this.press(profileId, action);
        await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
        actions = valorActions(await save(), setup, undo) ?? actions;
        report('running', actions.length);
      }
      report(actions.length > 0 ? 'partial' : undo ? 'undone' : 'done', actions.length);
    } catch (error) {
      report('partial', actions.length);
      throw error;
    }
  }

  private async press(profileId: string, action: ValorAction): Promise<void> {
    const contents = this.panels.get(profileId);
    if (!contents || contents.isDestroyed() || !gameSaveRule(VALOR_GAME_ID, contents.getURL())) throw new Error(L`O jogo fechou no meio das trocas.`);
    // Each change opens a window in the game (the hero, or "pass the items?"): it is closed unanswered.
    const code = [action, { act: 'closeModal' }].map((step) => `(${pressValorAction.toString()})(document, ${JSON.stringify(step)});`).join('');
    await contents.executeJavaScriptInIsolatedWorld(ISOLATED_WORLD_ID, [{ code }]);
    await new Promise((resolve) => setTimeout(resolve, PRESS_GAP_MS));
  }

  private async poll(): Promise<void> {
    if (this.disposed || this.panels.size === 0) return;
    await Promise.allSettled(
      [...this.panels.keys()].map(async (profileId) => {
        const page = await this.read(profileId);
        if (!page || this.disposed || !this.panels.has(profileId)) return;
        this.noteBuild(page.build);
        const summary = page.save ? summarizeValorSave(page.save) : null;
        if (summary) this.summaries.set(profileId, summary);
        else this.summaries.delete(profileId);
      }),
    );
    if (!this.disposed) this.onStateChange();
  }
}
