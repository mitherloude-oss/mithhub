import { withEcoLevel } from '../shared/eco-level';
import { GOOD_NEWS } from '../shared/good-news';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { app, dialog, ipcMain, net, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { isExportedConfig, isValidHttpUrl, keepAccountChoices, sanitizeConfigForExport, validateAndNormalizeConfig } from '../config/store';
import { ACCOUNT_RULES_CHECKED_AT, accountLimitFor, GAME_CATALOG, type GameCatalog } from '../shared/catalog';
import { findSameSite, normalizeInvite, parseGameLink, suggestGameName } from '../shared/game-link';
import { isHunteraGame } from '../shared/huntera';
import { isMisterFcGame } from '../shared/misterfc';
import { applyLaunchAtLogin } from './startup';
import { IPC_CHANNELS, type IpcChannel } from '../shared/ipc';
import {
  LIVES_PARTITION,
  LIVES_ISOLATED_PROFILE_KEY,
  MAX_LIVES_PER_ACCOUNT,
  OPTIONAL_TABS,
  type ActiveSection,
  type OptionalTab,
  type LiveLayoutMode,
  type LivePlatform,
} from '../shared/lives';
import { isLiveBonus, type LiveBonus } from '../shared/live-redeem';
import { LIVE_CHECK_CHOICES } from '../shared/live-rotation';
import { APP_LOOKS } from '../shared/look';
import { APP_PALETTES } from '../shared/palette';
import type { AutoHuntEntry } from '../shared/pokeidle-autohunt';
import type { BestHuntReport } from '../shared/pokeidle-hunts';
import {
  ACCOUNT_GOALS,
  LAYOUT_MODES,
  CONTROL_BRIDGE_MODES,
  HUB_SWITCHES,
  type AccountGoal,
  type AppConfig,
  type GameConfig,
  type LayoutMode,
  type ProfileConfig,
  type ViewerStateSnapshot,
} from '../shared/types';
import { VALOR_GAME_ID } from '../shared/summary';
import { cleanValorMarket } from '../shared/valor-market';
import { VALOR_ANALYSES, VALOR_PET_GOALS } from '../shared/valoridle';
import { cleanFixedAccounts } from '../shared/valor-fixed';
import { cleanModes, cleanTeams, cycleTrades, type ValorCycleOrder } from '../shared/valor-cycle';
import { cleanFuseGoals, type ValorFuseGoals, type ValorPlanRequest, type ValorRefineTarget } from '../shared/valoridle-actions';
import type { ExtensionManager } from './extensions';
import { VALOR_PARTS } from '../shared/valoridle-swaps';
import { applyRefineAndFarm, type ValorActions } from './valor-actions';
import type { ValorTrades } from './valor-trade';
import { VALOR_TRADE_PLANS, VALOR_TRADE_STEPS } from '../shared/valor-trade';
import type { ValorFarm } from './valoridle-farm';
import type { ValorIdleManager } from './valoridle';
import { listInstalledBrowserProfiles } from './external-browser';
import type { HunteraEcoManager } from './huntera-eco';
import type { LiveManager } from './lives';
import type { ResourceMonitor } from './metrics';
import type { MisterFcEcoManager } from './misterfc-eco';
import type { TimerManager } from './timers';
import type { AppTray } from './tray';
import type { AppUpdater } from './updater';
import type { PanelManager } from './views';
import { localizeProfileLabel } from '../shared/i18n';
import { L } from '../shared/messages';
import { isValidZoom } from '../shared/zoom';

function requireValid(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isLayout(value: unknown): value is LayoutMode {
  return LAYOUT_MODES.some((mode) => mode === value);
}

function isLivePlatform(value: unknown): value is LivePlatform {
  return value === 'twitch' || value === 'kick';
}

function isLiveLayout(value: unknown): value is LiveLayoutMode {
  return value === 'hidden' || value === 'mini' || value === 'grid';
}

function isActiveSection(value: unknown): value is ActiveSection {
  return value === 'home' || value === 'profile' || value === 'games' || value === 'lives' || value === 'catalog';
}

function isGame(value: unknown): value is GameConfig {
  return isRecord(value) && isText(value.id) && isText(value.name) && isValidHttpUrl(value.url)
    && Array.isArray(value.profileIds) && value.profileIds.length > 0 && value.profileIds.every(isText)
    && isLayout(value.layoutMode)
    && (value.accentColor === undefined || isText(value.accentColor))
    && (value.keepBackgroundFps === undefined || typeof value.keepBackgroundFps === 'boolean')
    && (value.launchMode === undefined || value.launchMode === 'embedded' || value.launchMode === 'external')
    && (value.maxProfiles === undefined
      || (typeof value.maxProfiles === 'number' && Number.isSafeInteger(value.maxProfiles) && value.maxProfiles >= 1));
}

function isProfile(value: unknown): value is ProfileConfig {
  return isRecord(value) && isText(value.id) && isText(value.label)
    && typeof value.partition === 'string' && value.partition.trim().startsWith('persist:')
    && value.partition.trim() !== LIVES_PARTITION
    && isText(value.partition.trim().slice('persist:'.length))
    && (value.chromeProfileHint === undefined || isText(value.chromeProfileHint));
}

function validateProfiles(value: unknown): asserts value is ProfileConfig[] {
  requireValid(
    Array.isArray(value) && value.length > 0 && value.length <= 8 && value.every(isProfile),
    L`Perfis inválidos (mínimo 1, máximo 8)`,
  );
  requireValid(new Set(value.map(({ id }) => id.trim())).size === value.length, L`IDs de perfil duplicados`);
  requireValid(
    new Set(value.map(({ partition }) => partition.trim())).size === value.length,
    L`Partições de perfil duplicadas`,
  );
}

function zoom(value: unknown): number {
  requireValid(isValidZoom(value), L`O zoom deve ficar entre 0,25 e 5`);
  return value;
}

type Handler = (...args: unknown[]) => unknown;

/** The beginning of a public page, only to read its title; null when it does not answer in 5 s. */
async function readPageStart(url: URL): Promise<string | null> {
  const stop = AbortSignal.timeout(5_000);
  try {
    const response = await net.fetch(url.toString(), { signal: stop, credentials: 'omit' });
    const reader = response.ok ? response.body?.getReader() : undefined;
    if (!reader) return null;
    const decoder = new TextDecoder();
    let html = '';
    while (html.length < 200_000 && !/<\/title>/i.test(html)) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
    }
    void reader.cancel();
    return html;
  } catch {
    return null;
  }
}

export interface PokeIdleServices {
  ranking(profileId: string): BestHuntReport | null;
  autoHuntLog(profileId: string): AutoHuntEntry[];
  /** Turning it on or off starts that account over: no old failures, no waiting. */
  autoHuntToggled(profileId: string, enabled: boolean): void;
  goToHunt(profileId: string, slug: string): boolean;
}

export function registerIpc(
  controls: WebContents,
  panels: PanelManager,
  lives: LiveManager,
  updater: AppUpdater,
  extensions: ExtensionManager,
  hunteraEco: HunteraEcoManager,
  misterfcEco: MisterFcEcoManager,
  timers: TimerManager,
  tray: AppTray,
  metrics: ResourceMonitor,
  getSnapshot: () => ViewerStateSnapshot,
  setActiveSection: (section: ActiveSection) => void,
  persist: (config: AppConfig) => AppConfig,
  valorIdle: ValorIdleManager,
  restartToNewVersion: () => void,
  pokeIdle: PokeIdleServices,
  valor: { actions: ValorActions; farm: ValorFarm; trades: ValorTrades },
): () => void {
  const channels: IpcChannel[] = [];
  const config = () => panels.currentConfig;
  const handle = (channel: IpcChannel, handler: Handler): void => {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]) => {
      requireValid(event.sender === controls && event.senderFrame === controls.mainFrame, L`Origem IPC inválida`);
      return handler(...args);
    });
    channels.push(channel);
  };
  const state = (channel: IpcChannel, handler: Handler): void => {
    handle(channel, async (...args) => {
      await handler(...args);
      return getSnapshot();
    });
  };
  const save = (next: AppConfig): void => panels.setConfig(persist(next));
  const game = (id: unknown): GameConfig => {
    const match = config().games.find((candidate) => candidate.id === id);
    requireValid(match, L`Jogo inválido`);
    return match;
  };
  const profile = (target: GameConfig, id: unknown): string => {
    const match = target.profileIds.find((candidate) => candidate === id);
    requireValid(match, L`Perfil inválido para o jogo`);
    return match;
  };
  const validateGameProfiles = (entry: GameConfig, profiles: ProfileConfig[]): void => {
    const ids = new Set(profiles.map(({ id }) => id.trim()));
    requireValid(entry.profileIds.every((id) => ids.has(id.trim())), L`O jogo contém um perfil inválido`);
  };

  /** Blocks going over a game's account limit, but lets existing excess be kept or reduced. */
  const validateAccountLimit = (entry: GameConfig, currentCount = 0): void => {
    const limit = accountLimitFor(entry.id.trim());
    requireValid(
      limit === undefined || entry.profileIds.length <= Math.max(limit, currentCount),
      L`Limite de contas por pessoa em ${entry.name}: ${limit}.`,
    );
  };

  handle(IPC_CHANNELS.getState, () => getSnapshot());
  state(IPC_CHANNELS.setActiveSection, (section) => {
    requireValid(isActiveSection(section), L`Seção inválida`);
    setActiveSection(section);
  });
  state(IPC_CHANNELS.switchGame, (id, focus) => {
    const target = game(id);
    const profileId = focus === undefined || focus === null ? focus : profile(target, focus);
    setActiveSection('games');
    save({ ...config(), activeGameId: target.id });
    // One step: opening an account in two would show the whole grid for a moment first.
    if (profileId !== undefined) panels.setFocusedProfile(profileId);
  });
  state(IPC_CHANNELS.setModalOpen, (open) => {
    requireValid(typeof open === 'boolean', L`Estado do modal inválido`);
    panels.setModalOpen(open);
    lives.setModalOpen(open);
  });
  state(IPC_CHANNELS.setSidePanel, (open) => {
    requireValid(typeof open === 'boolean', L`Valor inválido`);
    panels.setSidePanel(open);
    // Streams in the corner would cover the panel; they keep playing out of sight.
    lives.setModalOpen(open);
  });
  state(IPC_CHANNELS.setFocusedProfile, (id) => {
    panels.setFocusedProfile(id === null ? null : profile(game(config().activeGameId), id));
  });
  state(IPC_CHANNELS.setGameLayout, (id, layoutMode) => {
    const target = game(id);
    requireValid(isLayout(layoutMode), L`Layout inválido`);
    const current = config();
    save({ ...current, games: current.games.map((entry) => entry === target ? { ...entry, layoutMode } : entry) });
  });
  state(IPC_CHANNELS.setGameLaunchMode, (id, launchMode) => {
    const target = game(id);
    requireValid(launchMode === 'embedded' || launchMode === 'external', L`Modo de abertura inválido`);
    const current = config();
    save({
      ...current,
      games: current.games.map((entry) => entry === target ? { ...entry, launchMode } : entry),
    });
  });
  handle(IPC_CHANNELS.openGameExternal, (id, pid, normalWindow) => {
    const target = game(id);
    const validProfileId = pid === null || pid === undefined ? null : profile(target, pid);
    return panels.openGameInExternalBrowser(target.id, validProfileId, normalWindow === true);
  });
  handle(IPC_CHANNELS.listBrowserProfiles, () => listInstalledBrowserProfiles());

  const panelAction = (action: (gameId: string, profileId: string) => unknown): Handler => (gameId, profileId) => {
    const target = game(gameId);
    return action(target.id, profile(target, profileId));
  };
  handle(IPC_CHANNELS.reloadPanel, panelAction((id, pid) => panels.reloadPanel(id, pid)));
  handle(IPC_CHANNELS.reloadActiveGame, () => panels.reloadActiveGame());
  handle(IPC_CHANNELS.hibernateInactiveGames, async () => {
    const trimmedProfiles = await panels.trimMemory();
    const trimmedLives = await lives.trimMemory();
    setTimeout(() => {
      void metrics.refresh(true);
    }, 500);
    return trimmedProfiles + trimmedLives;
  });
  handle(IPC_CHANNELS.OPEN_PROFILE_ACCOUNTS, (id) => {
    requireValid(isText(id), L`Perfil inválido`);
    return panels.openProfileAccounts(id);
  });
  handle(IPC_CHANNELS.CLEAR_PROFILE_SESSION, async (id) => {
    requireValid(isText(id), L`Perfil inválido`);
    await panels.clearProfileSession(id);
    void metrics.refresh(true);
  });
  state(IPC_CHANNELS.setPanelZoom, (id, pid, value) => {
    const target = game(id);
    panels.setPanelZoom(target.id, profile(target, pid), value === null ? null : zoom(value));
  });
  state(IPC_CHANNELS.setGameZoom, (id, value) => panels.setGameZoom(game(id).id, value === null ? null : zoom(value)));
  state(IPC_CHANNELS.togglePanelMute, panelAction((id, pid) => panels.togglePanelMute(id, pid)));
  state(IPC_CHANNELS.toggleGlobalMute, () => {
    panels.toggleGlobalMute(persist);
    tray.refreshMenu();
  });
  state(IPC_CHANNELS.setMinimizeToTray, (enabled) => {
    requireValid(typeof enabled === 'boolean', L`Valor inválido para bandeja`);
    save({ ...config(), minimizeToTray: enabled });
  });
  state(IPC_CHANNELS.setAutoRecoverCrashedTabs, (enabled) => {
    requireValid(typeof enabled === 'boolean', L`Valor inválido para auto-recuperação`);
    save({ ...config(), autoRecoverCrashedTabs: enabled });
  });
  state(IPC_CHANNELS.setLaunchAtLogin, (enabled, minimized) => {
    requireValid(typeof enabled === 'boolean', L`Preferência de inicialização inválida`);
    const startMinimized = minimized !== false;
    applyLaunchAtLogin(enabled, startMinimized);
    save({ ...config(), launchAtLogin: enabled, launchAtLoginMinimized: startMinimized });
  });
  state(IPC_CHANNELS.setControlBridge, (value) => {
    const controlBridge = CONTROL_BRIDGE_MODES.find((mode) => mode === value);
    requireValid(controlBridge !== undefined, L`Valor inválido para o acesso de programas locais`);
    save({ ...config(), controlBridge });
  });
  handle(IPC_CHANNELS.restartToNewVersion, () => restartToNewVersion());
  state(IPC_CHANNELS.setGoodNews, (kind, enabled) => {
    const found = GOOD_NEWS.find((one) => one === kind);
    requireValid(found !== undefined && typeof enabled === 'boolean', L`Valor inválido`);
    const goodNews = { ...config().goodNews };
    if (enabled) delete goodNews[found];
    else goodNews[found] = false;
    save({ ...config(), goodNews: Object.keys(goodNews).length > 0 ? goodNews : undefined });
  });
  state(IPC_CHANNELS.setHubAlerts, (enabled) => {
    requireValid(typeof enabled === 'boolean', L`Estado de alertas inválido`);
    save({ ...config(), hubAlerts: enabled });
  });
  state(IPC_CHANNELS.setReloadHeavy, (enabled) => {
    requireValid(typeof enabled === 'boolean', L`Valor inválido`);
    save({ ...config(), reloadHeavy: enabled ? undefined : false });
  });
  state(IPC_CHANNELS.setEcoLevel, (level, gameIds) => {
    requireValid(level === 'off' || level === 'eco' || level === 'ultra', L`Valor inválido`);
    requireValid(gameIds === undefined || Array.isArray(gameIds), L`Valor inválido`);
    const current = config();
    const ids = gameIds === undefined ? [current.activeGameId] : gameIds.map((id) => game(id).id);
    save(withEcoLevel(current, level, ids));
    // Only the game on screen has an account open alone.
    if (level !== 'off' && ids.includes(current.activeGameId)) panels.setFocusedProfile(null);
    tray.refreshMenu();
  });
  const valorProfile = (profileId: unknown): string => {
    requireValid(isText(profileId) && config().profiles.some((p) => p.id === profileId), L`Perfil inválido`);
    return profileId;
  };
  const valorProfiles = (ids: unknown): string[] => {
    requireValid(Array.isArray(ids) && ids.length > 0, L`Perfil inválido`);
    return [...new Set(ids.map(valorProfile))];
  };
  state(IPC_CHANNELS.valorAnalyze, async (profileIds, kind = 'new', allRarities = false) => {
    const known = VALOR_ANALYSES.find((name) => name === kind);
    requireValid(known !== undefined, L`Análise inválida`);
    await valorIdle.analyze(valorProfiles(profileIds), known, allRarities === true);
  });
  state(IPC_CHANNELS.valorStop, () => valorIdle.stopAnalyses());
  state(IPC_CHANNELS.valorTrade, (profileId, plan, step) => {
    const known = VALOR_TRADE_STEPS.find((name) => name === step);
    const kind = VALOR_TRADE_PLANS.find((name) => name === plan);
    requireValid(known !== undefined && kind !== undefined, L`Valor inválido`);
    const kept = valorIdle.snapshot.analyses[valorProfile(profileId)];
    const report = kind === 'xp' ? kept?.carry?.help?.trades : kind === 'cycle' ? kept?.cycle?.pieces : kept?.org[kind];
    requireValid(report, L`Analise esta conta primeiro.`);
    requireValid(!valor.trades.busy, L`Espere as trocas terminarem.`);
    // Fixed after the plan was made: it would leave to be spent in the other account.
    requireValid(kind !== 'xp' || !valorIdle.fixedLeaves(report.moves), L`Um herói deste plano agora está marcado como fixo. Monte o plano de novo.`);
    // Runs on its own: the person confirms each trade meanwhile, and the state tells how it goes.
    void valor.trades.start(report, kept.orgGone, known, kept.orgAway, kind);
  });
  state(IPC_CHANNELS.valorTradeStop, () => valor.trades.stop());
  handle(IPC_CHANNELS.valorCopy, (profileId) => valorIdle.copyContext(valorProfile(profileId)));
  state(IPC_CHANNELS.valorPets, (profileId, goal) => {
    const known = VALOR_PET_GOALS.find((name) => name === goal);
    requireValid(known !== undefined, L`Valor inválido`);
    return valorIdle.applyPets(valorProfile(profileId), known);
  });
  state(IPC_CHANNELS.valorFill, (profileId) => valorIdle.fillTeam(valorProfile(profileId)));
  state(IPC_CHANNELS.setValorMarket, (filters) => save({ ...config(), valorMarket: cleanValorMarket(filters) }));
  handle(IPC_CHANNELS.valorListing, (profileId, listing) => {
    requireValid(isText(listing), L`Valor inválido`);
    const pid = valorProfile(profileId);
    return valorIdle.showListing(pid, listing).then((seen) => {
      // The person is going to look at it: this is the account in use now, live and not behind a picture.
      if (seen === 'found') panels.showLive(VALOR_GAME_ID, pid);
      return seen;
    });
  });
  state(IPC_CHANNELS.valorStage, (profileId, stage) => {
    requireValid(stage === null || (Number.isSafeInteger(stage) && (stage as number) >= 0), L`Fase inválida`);
    const pid = valorProfile(profileId);
    // The person chose the stage: the farm would take the team out of it.
    if (game(VALOR_GAME_ID).valorFarmByProfile?.[pid]) {
      setAccountChoice(VALOR_GAME_ID, pid, 'valorFarmByProfile', undefined);
      valor.farm.restart(pid);
    }
    return valorIdle.goToStage(pid, stage as number | null);
  });
  state(IPC_CHANNELS.valorApply, (profileIds, undo, part = 'all') => {
    const known = VALOR_PARTS.find((name) => name === part);
    requireValid(known !== undefined, L`Valor inválido`);
    return valorIdle.applySwaps(valorProfiles(profileIds), undo === true, known);
  });
  const whole = (value: unknown, max = Number.MAX_SAFE_INTEGER): value is number => Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= max;
  const refineTargets = (raw: unknown): ValorRefineTarget[] => {
    requireValid(Array.isArray(raw) && raw.length <= 60 && raw.every((row) => whole(row?.itemId) && whole(row?.to, 9)), L`Valor inválido`);
    return (raw as ValorRefineTarget[]).map(({ itemId, to }) => ({ itemId, to }));
  };
  handle(IPC_CHANNELS.valorPlan, (profileId, raw) => {
    const request = (raw ?? {}) as ValorPlanRequest;
    const pairs = request.transfers ?? [];
    requireValid(Array.isArray(pairs) && pairs.length <= 30 && pairs.every((pair) => whole(pair?.fromHeroId) && whole(pair?.toHeroId) && (pair.mark === undefined || isText(pair.mark)) && (pair.toMark === undefined || isText(pair.toMark))), L`Valor inválido`);
    return valor.actions.plan(valorProfile(profileId), { refine: refineTargets(request.refine ?? []), transfers: pairs, fuseTo: cleanFuseGoals(request.fuseTo) });
  });
  /** Starts the job and answers at once: no account waits for the game of another. */
  const startJob = (profileId: unknown, start: (pid: string) => Promise<void>): void => {
    const pid = valorProfile(profileId);
    requireValid(!valor.actions.busy(pid), L`Esta conta já está com uma ação em andamento.`);
    start(pid).catch((error: unknown) => console.error('[valoridle] job failed:', error instanceof Error ? error.message : error));
  };
  state(IPC_CHANNELS.valorExtract, (profileId, targets) => {
    requireValid(Array.isArray(targets) && targets.length > 0 && targets.length <= 1_000, L`Valor inválido`);
    const pieces = (targets as unknown[]).map((target) => {
      const { itemId, level } = (target ?? {}) as Record<string, unknown>;
      requireValid(whole(itemId) && whole(level, 9), L`Valor inválido`);
      return { itemId, level };
    });
    startJob(profileId, (pid) => valor.actions.extract(pid, pieces));
  });
  state(IPC_CHANNELS.valorRefine, (profileId, targets, limit) => {
    const { fragments, gold } = (limit ?? {}) as { fragments?: unknown; gold?: unknown };
    requireValid(whole(fragments) && whole(gold), L`Valor inválido`);
    const wanted = refineTargets(targets);
    startJob(profileId, (pid) => valor.actions.refine(pid, wanted, { fragments, gold }));
  });
  state(IPC_CHANNELS.valorEverything, (profileId, targets, limit) => {
    const { fragments, gold } = (limit ?? {}) as { fragments?: unknown; gold?: unknown };
    requireValid(whole(fragments) && whole(gold), L`Valor inválido`);
    const [pid, wanted] = [valorProfile(profileId), refineTargets(targets)];
    requireValid(!valor.actions.busy(pid), L`Esta conta já está com uma ação em andamento.`);
    return applyRefineAndFarm({
      apply: async () => {
        await valorIdle.applySwaps([pid], false);
        return valorIdle.snapshot.analyses[pid].swaps;
      },
      refine: wanted.length === 0 ? null : async () => {
        await valor.actions.refine(pid, wanted, { fragments, gold });
        return valor.actions.errorOf(pid);
      },
      read: () => valorIdle.readSave(pid),
      // With the farm on, it is the one that chooses the stage, now with the new team.
      goTo: async (stage) => (game(VALOR_GAME_ID).valorFarmByProfile?.[pid] ? valor.farm.restart(pid) : valorIdle.goToStage(pid, stage)),
    });
  });
  state(IPC_CHANNELS.valorTransfer, (profileId, raw) => {
    const { fromHeroId, toHeroId, fromLabel, percent, mark, toMark } = (raw ?? {}) as Record<string, unknown>;
    requireValid(whole(fromHeroId) && whole(toHeroId) && isText(fromLabel) && (percent === undefined || whole(percent, 100)) && (mark === undefined || isText(mark)) && (toMark === undefined || isText(toMark)), L`Valor inválido`);
    startJob(profileId, (pid) => valor.actions.transfer(pid, { fromHeroId, toHeroId, fromLabel, percent, mark, toMark }));
  });
  handle(IPC_CHANNELS.valorCycleRound, (profileId) => valorIdle.cycleRound(valorProfile(profileId)));
  state(IPC_CHANNELS.valorCycleOffers, (profileId, names) => {
    requireValid(Array.isArray(names) && names.length > 0 && names.length <= 5 && names.every(isText), L`Valor inválido`);
    return valorIdle.findMates(valorProfile(profileId), names);
  });
  state(IPC_CHANNELS.valorCycleGo, (profileId, raw) => {
    const { dpsId, steps } = (raw ?? {}) as Record<string, unknown>;
    requireValid(whole(dpsId) && Array.isArray(steps) && steps.length > 0 && steps.length <= 2, L`Valor inválido`);
    const order: ValorCycleOrder = {
      dpsId,
      steps: (steps as unknown[]).map((step) => {
        const { fromHeroId, fromLabel, mateId, mateLabel, mateMark, mateFrom, leave } = (step ?? {}) as Record<string, unknown>;
        requireValid(whole(fromHeroId) && whole(mateId) && isText(fromLabel) && isText(mateLabel) && typeof mateMark === 'string' && typeof mateFrom === 'string' && (mateId > 0 || (mateMark !== '' && mateFrom !== '')), L`Valor inválido`);
        return { fromHeroId, fromLabel, leave: cleanTeams(leave), mateId, mateLabel, mateMark, mateFrom };
      }),
    };
    const pid = valorProfile(profileId);
    const kept = valorIdle.snapshot.analyses[pid];
    requireValid(kept?.cycle, L`Analise esta conta primeiro.`);
    requireValid(kept.cycle.dps.id === dpsId, L`A conta mudou desde a análise: analise de novo antes de aplicar.`);
    const trades = cycleTrades(kept.cycle, pid, order);
    const far = new Set(order.steps.flatMap(({ mateFrom, mateMark }) => (mateFrom ? [mateMark] : [])));
    requireValid((trades?.moves.length ?? 0) === far.size, L`A conta mudou desde a análise: analise de novo antes de aplicar.`);
    requireValid(!trades || !valor.trades.busy, L`Espere as trocas terminarem.`);
    requireValid(!trades || !valorIdle.fixedLeaves(trades.moves), L`Um herói deste plano agora está marcado como fixo. Monte o plano de novo.`);
    startJob(pid, async () => {
      if (trades) {
        await valor.trades.start(trades, kept.orgGone, 'team', kept.orgAway, 'cycle');
        // Stopped, cancelled or not confirmed: why is in the state, and nothing of the round starts.
        if (valor.trades.snapshot?.status !== 'done') return;
      }
      valorIdle.cycled(pid, await valor.actions.cycle(pid, order));
    });
  });
  /** What is about to be combined: a goal out of range is refused, never swapped for another one. */
  const fuseOrder = (goals: unknown, itemIds: unknown, heroIds: unknown, petIds: unknown): { goals: ValorFuseGoals; items: number[]; heroes: number[]; pets: string[] } => {
    const { gear, pets } = (goals ?? {}) as Record<string, unknown>;
    requireValid(whole(gear, 6) && gear > 0 && whole(pets, 6) && pets > 0, L`Valor inválido`);
    for (const ids of [itemIds, heroIds]) requireValid(Array.isArray(ids) && ids.length <= 5_000 && ids.every((id) => whole(id)), L`Valor inválido`);
    requireValid(Array.isArray(petIds) && petIds.length <= 1_000 && petIds.every((id) => isText(id) && id.length <= 100), L`Valor inválido`);
    return { goals: { gear, pets }, items: itemIds as number[], heroes: heroIds as number[], pets: petIds as string[] };
  };
  state(IPC_CHANNELS.setValorFuseTo, (goals) => save({ ...config(), valorFuseTo: cleanFuseGoals(goals) }));
  state(IPC_CHANNELS.setValorFixed, (profileId, choice) => save({ ...config(), valorFixed: cleanFixedAccounts({ ...config().valorFixed, [valorProfile(profileId)]: choice }) }));
  state(IPC_CHANNELS.setValorMode, (profileId, mode) => save({ ...config(), valorMode: cleanModes({ ...config().valorMode, [valorProfile(profileId)]: mode }) }));
  state(IPC_CHANNELS.setValorTradeAccept, (on) => save({ ...config(), valorTradeAccept: on === true }));
  state(IPC_CHANNELS.valorFuse, (profileId, to, itemIds, heroIds, petIds) => {
    const { goals, items, heroes, pets } = fuseOrder(to, itemIds, heroIds, petIds);
    startJob(profileId, (pid) => valor.actions.fuse(pid, goals, items, heroes, pets));
  });
  state(IPC_CHANNELS.valorOpen, (profileId, raw) => {
    const { open, goals, combine, items, heroes, pets } = (raw ?? {}) as Record<string, unknown>;
    const what = (['all', 'chests', 'eggs'] as const).find((one) => one === open);
    const from = (['item', 'hero', 'both'] as const).find((one) => one === combine);
    requireValid(what !== undefined && from !== undefined, L`Valor inválido`);
    const order = { open: what, combine: from, ...fuseOrder(goals, items, heroes, pets) };
    startJob(profileId, (pid) => valor.actions.open(pid, order));
  });
  state(IPC_CHANNELS.valorStopJob, (profileId) => valor.actions.stop(valorProfile(profileId)));
  handle(IPC_CHANNELS.hideToTray, () => {
    tray.hideToTray(true);
  });
  state(IPC_CHANNELS.setTheme, (theme) => {
    requireValid(theme === 'dark' || theme === 'light', L`Tema inválido`);
    save({ ...config(), theme });
  });
  state(IPC_CHANNELS.setLook, (look) => {
    const chosen = APP_LOOKS.find((name) => name === look);
    requireValid(chosen !== undefined, L`Valor inválido`);
    save({ ...config(), look: chosen });
  });
  state(IPC_CHANNELS.setPalette, (palette) => {
    const chosen = APP_PALETTES.find((name) => name === palette);
    requireValid(chosen !== undefined, L`Cor inválida`);
    // The palettes are sets of the dark theme.
    save({ ...config(), palette: chosen, theme: 'dark' });
  });
  state(IPC_CHANNELS.setLanguage, (language) => {
    requireValid(
      language === 'pt-BR' || language === 'en' || language === 'es',
      L`Idioma inválido`,
    );
    const current = config();
    save({
      ...current,
      language,
      profiles: current.profiles.map((entry) => ({
        ...entry,
        label: localizeProfileLabel(entry.label, language),
      })),
    });
    tray.refreshMenu();
  });
  handle(IPC_CHANNELS.openPanelDevTools, panelAction((id, pid) => panels.openPanelDevTools(id, pid)));
  handle(IPC_CHANNELS.focusPanelPopup, panelAction((id, pid) => panels.focusPanelPopup(id, pid)));
  handle(IPC_CHANNELS.recoverPanel, panelAction((id, pid) => panels.recoverPanel(id, pid)));
  handle(IPC_CHANNELS.panelPicture, panelAction((id, pid) => panels.pictureOf(id, pid)));
  handle(IPC_CHANNELS.showPanelLive, panelAction((id, pid) => panels.showLive(id, pid)));

  state(IPC_CHANNELS.saveConfig, (value) => {
    requireValid(isRecord(value) && value.version === 1 && typeof value.globalMuted === 'boolean',
      L`Configuração inválida`);
    validateProfiles(value.profiles);
    const games = value.games;
    requireValid(Array.isArray(games) && games.length > 0 && games.every(isGame), L`Jogos inválidos`);
    const ids = new Set(games.map(({ id }) => id.trim()));
    requireValid(ids.size === games.length, L`IDs de jogo duplicados`);
    requireValid(isText(value.activeGameId) && ids.has(value.activeGameId.trim()), L`Jogo ativo inválido`);
    for (const entry of games) validateGameProfiles(entry, value.profiles);
    save(
      validateAndNormalizeConfig({
        ...value,
        games: games.map((entry) => keepAccountChoices(entry, config().games.find((g) => g.id === entry.id))),
        globalMutedChosen: value.globalMutedChosen ?? config().globalMutedChosen,
        minimizeToTray: value.minimizeToTray ?? config().minimizeToTray,
        theme: value.theme ?? config().theme,
        palette: value.palette ?? config().palette,
        look: value.look ?? config().look,
        language: value.language ?? config().language,
        lives: value.lives ?? config().lives,
        hunteraAlerts: value.hunteraAlerts ?? config().hunteraAlerts,
        autoRecoverCrashedTabs: value.autoRecoverCrashedTabs ?? config().autoRecoverCrashedTabs,
        controlBridge: config().controlBridge,
        hubAlerts: value.hubAlerts ?? config().hubAlerts,
        goodNews: value.goodNews ?? config().goodNews,
        reloadHeavy: value.reloadHeavy ?? config().reloadHeavy,
        ultraGameIds: config().ultraGameIds,
        launchAtLogin: value.launchAtLogin ?? config().launchAtLogin,
        launchAtLoginMinimized: value.launchAtLoginMinimized ?? config().launchAtLoginMinimized,
        timers: value.timers ?? config().timers,
        summaryGameIds: value.summaryGameIds ?? config().summaryGameIds,
        hiddenTabs: value.hiddenTabs ?? config().hiddenTabs,
        funAnimations: value.funAnimations ?? config().funAnimations,
        keepAwake: value.keepAwake ?? config().keepAwake,
        returnToHunt: value.returnToHunt ?? config().returnToHunt,
        reloadStopped: value.reloadStopped ?? config().reloadStopped,
        autoSimple: value.autoSimple ?? config().autoSimple,
        valorLight: value.valorLight ?? config().valorLight,
        valorStill: value.valorStill ?? config().valorStill,
        valorLightNotice: config().valorLightNotice,
        firstSteps: config().firstSteps,
        valorMarket: config().valorMarket,
        valorFuseTo: config().valorFuseTo,
        valorFixed: config().valorFixed,
        valorMode: config().valorMode,
        valorTradeAccept: config().valorTradeAccept,
        playerName: value.playerName ?? config().playerName,
      }),
    );
    syncHunteraEcoProfiles();
  });
  state(IPC_CHANNELS.addGame, (value) => {
    requireValid(isGame(value), L`Jogo inválido`);
    const current = config();
    requireValid(!current.games.some(({ id }) => id === value.id.trim()), L`Já existe um jogo com esse ID`);
    validateGameProfiles(value, current.profiles);
    validateAccountLimit(value);
    const inviteUrl = normalizeInvite(value.id.trim(), String(value.inviteUrl ?? ''));
    requireValid(inviteUrl !== null, L`Link de convite inválido.`);
    save({ ...current, games: [...current.games, { ...value, inviteUrl: inviteUrl || undefined }] });
  });
  state(IPC_CHANNELS.updateGame, (value) => {
    requireValid(isGame(value), L`Jogo inválido`);
    const target = game(value.id.trim());
    const current = config();
    validateGameProfiles(value, current.profiles);
    validateAccountLimit(value, target.profileIds.length);
    // The edit form doesn't know about zoom or the account choices: the stored ones always stay.
    const { zoomFactor, zoomByProfile, goalByProfile, mapTipsByProfile, autoHuntByProfile, valorFarmByProfile, valorAltOffByProfile } = target;
    const inviteUrl = normalizeInvite(target.id, String(value.inviteUrl ?? target.inviteUrl ?? ''));
    requireValid(inviteUrl !== null, L`Link de convite inválido.`);
    const updated = { ...value, inviteUrl: inviteUrl || undefined, zoomFactor, zoomByProfile, goalByProfile, mapTipsByProfile, autoHuntByProfile, valorFarmByProfile, valorAltOffByProfile };
    save({ ...current, games: current.games.map((entry) => entry === target ? updated : entry) });
    syncHunteraEcoProfiles();
  });
  state(IPC_CHANNELS.deleteGame, async (id, clearGameData) => {
    const target = game(id);
    const current = config();
    requireValid(current.games.length > 1, L`Mantenha pelo menos um jogo cadastrado`);
    save({ ...current, games: current.games.filter((entry) => entry !== target) });
    syncHunteraEcoProfiles();
    if (clearGameData === true) {
      await panels.clearGameOriginData(target.url);
      void metrics.refresh(true);
    }
  });
  state(IPC_CHANNELS.reorderGames, (gameIds) => {
    requireValid(Array.isArray(gameIds) && gameIds.every(isText), L`Ordem de jogos inválida`);
    const current = config();
    const byId = new Map(current.games.map((g) => [g.id, g]));
    const unique = new Set(gameIds);
    requireValid(
      unique.size === current.games.length && gameIds.length === current.games.length && gameIds.every((id) => byId.has(id)),
      L`Lista de jogos para reordenação não corresponde aos jogos cadastrados`,
    );
    save({ ...current, games: gameIds.map((id) => byId.get(id)!) });
  });
  state(IPC_CHANNELS.updateProfiles, async (value) => {
    validateProfiles(value);
    save({ ...config(), profiles: value });
    syncHunteraEcoProfiles();
    await extensions.syncAllProfiles();
  });
  handle(IPC_CHANNELS.exportConfig, async () => {
    const res = await dialog.showSaveDialog({
      title: L`Exportar configuração do MithHub`,
      defaultPath: 'mithhub-config.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    try {
      const safe = sanitizeConfigForExport(config());
      await fs.writeFile(res.filePath, `${JSON.stringify(safe, null, 2)}\n`, 'utf8');
      return { ok: true, path: res.filePath };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : L`Erro ao exportar configuração.` };
    }
  });
  handle(IPC_CHANNELS.importConfig, async () => {
    const res = await dialog.showOpenDialog({
      title: L`Importar configuração do MithHub`,
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true };
    try {
      const rawText = await fs.readFile(res.filePaths[0], 'utf8');
      const parsed: unknown = JSON.parse(rawText);
      requireValid(isExportedConfig(parsed), L`Este arquivo não é uma configuração exportada pelo MithHub.`);
      const current = config();
      // The way back, if the file was not the one the person wanted.
      await fs.writeFile(path.join(app.getPath('userData'), `config-antes-de-importar-${new Date().toISOString().replace(/\W/g, '-').slice(0, 19)}.json`), `${JSON.stringify(current, null, 2)}\n`, 'utf8');
      const normalized = validateAndNormalizeConfig(parsed);
      // Starting with the system is a choice of this PC.
      normalized.launchAtLogin = current.launchAtLogin;
      normalized.launchAtLoginMinimized = current.launchAtLoginMinimized;
      // An imported file must never open this PC to other programs.
      normalized.controlBridge = current.controlBridge;
      // Preserve local Discord webhook if imported file had it stripped
      if (current.hunteraAlerts?.discordWebhookUrl && !normalized.hunteraAlerts?.discordWebhookUrl) {
        normalized.hunteraAlerts = {
          ...(normalized.hunteraAlerts ?? current.hunteraAlerts),
          discordWebhookEnabled: current.hunteraAlerts.discordWebhookEnabled,
          discordWebhookUrl: current.hunteraAlerts.discordWebhookUrl,
          discordDigestIntervalMin: current.hunteraAlerts.discordDigestIntervalMin,
        };
      }
      save(normalized);
      timers.replaceAll(normalized.timers);
      if (normalized.hunteraAlerts) hunteraEco.updateAlertsConfig(normalized.hunteraAlerts);
      syncHunteraEcoProfiles();
      await extensions.syncAllProfiles();
      return { ok: true, state: getSnapshot() };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : L`Arquivo de configuração inválido.` };
    }
  });

  // Lives IPC handlers
  state(IPC_CHANNELS.livesDiscover, async (force) => {
    await lives.discoverChannels(force !== false);
  });
  handle(IPC_CHANNELS.livesLoadOnline, (gameId) => {
    const validGameId = isText(gameId) ? game(gameId).id : undefined;
    return lives.loadOnlineLives(validGameId);
  });
  state(IPC_CHANNELS.livesOpenLogin, async (platform, accountId) => {
    requireValid(isLivePlatform(platform), L`Plataforma inválida`);
    requireValid(accountId === undefined || (isText(accountId) && config().profiles.some((p) => p.id === accountId)), L`Perfil inválido`);
    await lives.openPlatformLogin(platform, accountId);
  });
  state(IPC_CHANNELS.livesSetAccount, async (profileId, count) => {
    requireValid(isText(profileId) && config().profiles.some((p) => p.id === profileId), L`Perfil inválido`);
    requireValid(typeof count === 'number' && Number.isInteger(count) && count >= 0 && count <= MAX_LIVES_PER_ACCOUNT, L`Limite de lives inválido`);
    await lives.setAccountLives(profileId, count);
  });
  state(IPC_CHANNELS.livesSetRedeem, (accountId, platform, bonuses) => {
    requireValid(accountId === LIVES_ISOLATED_PROFILE_KEY || (isText(accountId) && config().profiles.some((p) => p.id === accountId)), L`Perfil inválido`);
    requireValid(isLivePlatform(platform), L`Plataforma inválida`);
    requireValid(Array.isArray(bonuses) && bonuses.every(isLiveBonus), L`Valor inválido`);
    lives.setRedeem(accountId as string, platform, bonuses as LiveBonus[]);
  });
  state(IPC_CHANNELS.livesOpenChannel, (input, fallbackPlatform, pin, accountId) => {
    requireValid(isText(input), L`Canal inválido`);
    const platform: LivePlatform = isLivePlatform(fallbackPlatform) ? fallbackPlatform : 'twitch';
    lives.openChannel(input, platform, pin === true, isText(accountId) ? accountId : undefined);
  });
  state(IPC_CHANNELS.livesOpenChannelById, (channelId, accountId) => {
    requireValid(isText(channelId), L`Canal inválido`);
    lives.openChannelById(channelId, isText(accountId) ? accountId : undefined);
  });
  state(IPC_CHANNELS.livesCloseChannel, (channelId) => {
    requireValid(isText(channelId), L`Canal inválido`);
    lives.closeChannel(channelId);
  });
  state(IPC_CHANNELS.livesCloseAll, () => {
    lives.closeAllChannels();
  });
  state(IPC_CHANNELS.livesSetLayout, (layoutMode) => {
    requireValid(isLiveLayout(layoutMode), L`Modo de layout inválido`);
    lives.setLayoutMode(layoutMode);
  });
  state(IPC_CHANNELS.livesToggleLowQuality, async () => {
    await lives.toggleLowQualityTwitch();
  });
  state(IPC_CHANNELS.livesToggleEco, () => {
    lives.toggleEcoMode();
  });
  handle(IPC_CHANNELS.livesHibernateAll, async () => {
    const count = await lives.hibernateAllChannels();
    setTimeout(() => void metrics.refresh(true), 500);
    return { count, state: getSnapshot() };
  });
  handle(IPC_CHANNELS.livesRestoreHibernated, () => {
    const count = lives.restoreHibernatedChannels();
    return { count, state: getSnapshot() };
  });
  state(IPC_CHANNELS.livesSetFocused, (channelId) => {
    if (channelId !== null) requireValid(isText(channelId), L`Canal inválido`);
    lives.setFocusedChannel(channelId);
  });
  state(IPC_CHANNELS.livesSetCatalogOpen, (open) => {
    requireValid(typeof open === 'boolean', L`Estado do catálogo inválido`);
    lives.setCatalogOpen(open);
  });
  state(IPC_CHANNELS.livesToggleMute, (channelId) => {
    requireValid(isText(channelId), L`Canal inválido`);
    lives.toggleChannelMute(channelId);
  });
  state(IPC_CHANNELS.livesMuteAll, () => {
    lives.muteAllChannels();
  });
  handle(IPC_CHANNELS.livesReloadChannel, (channelId) => {
    requireValid(isText(channelId), L`Canal inválido`);
    lives.reloadChannel(channelId);
  });
  state(IPC_CHANNELS.livesTogglePin, (channelId) => {
    requireValid(isText(channelId), L`Canal inválido`);
    lives.togglePinChannel(channelId);
  });
  state(IPC_CHANNELS.livesSetSessionProfile, async (profileId) => {
    if (profileId !== null) {
      requireValid(
        isText(profileId) && config().profiles.some((p) => p.id === profileId),
        L`Perfil de sessão inválido`,
      );
    }
    await lives.setSessionProfile(profileId === null ? null : profileId);
  });
  state(IPC_CHANNELS.livesSetAutoClaim, (enabled) => {
    requireValid(typeof enabled === 'boolean', L`Valor inválido`);
    lives.setAutoClaimChests(enabled);
  });
  state(IPC_CHANNELS.livesSetCheckMinutes, (minutes) => {
    const chosen = LIVE_CHECK_CHOICES.find((choice) => choice === minutes);
    requireValid(chosen !== undefined, L`Valor inválido`);
    lives.setCheckMinutes(chosen);
  });
  state(IPC_CHANNELS.livesSetOpenOnStart, (enabled) => {
    requireValid(typeof enabled === 'boolean', L`Valor inválido`);
    lives.setOpenOnStart(enabled);
  });
  state(IPC_CHANNELS.livesCheckNow, () => lives.checkOpenLives());
  state(IPC_CHANNELS.livesSetMaxOpenStreams, (value) => {
    requireValid(
      typeof value === 'number' &&
        Number.isInteger(value) &&
        value >= 1 &&
        value <= MAX_LIVES_PER_ACCOUNT,
      L`Limite de lives inválido`,
    );
    lives.setMaxOpenStreams(value);
  });
  state(IPC_CHANNELS.livesSetEnabledGames, (value) => {
    requireValid(
      value === null || (Array.isArray(value) && value.every((entry) => isText(entry))),
      L`Filtro de jogos das lives inválido`,
    );
    lives.setEnabledGames(value === null ? null : (value as string[]));
  });
  handle(IPC_CHANNELS.livesOpenExternal, (channelId) => {
    requireValid(isText(channelId), L`Canal inválido`);
    return lives.openChannelExternal(channelId);
  });

  handle(IPC_CHANNELS.updateCheck, (manual) => updater.checkForUpdates(manual !== false));
  handle(IPC_CHANNELS.updateInstall, () => updater.installUpdate());
  handle(IPC_CHANNELS.updateOpenRelease, () => updater.openReleasePage());

  handle(IPC_CHANNELS.extInstallArchive, () => extensions.installFromArchive());
  handle(IPC_CHANNELS.extInstallFolder, () => extensions.installFromFolder());
  state(IPC_CHANNELS.extToggle, async (slug, enabled) => {
    requireValid(isText(slug), L`Extensão inválida`);
    requireValid(typeof enabled === 'boolean', L`Estado de extensão inválido`);
    await extensions.toggleExtension(slug, enabled);
  });
  state(IPC_CHANNELS.extRemove, (slug) => {
    requireValid(isText(slug), L`Extensão inválida`);
    extensions.removeExtension(slug);
  });
  handle(IPC_CHANNELS.extOpenPopup, (slug, profileId) => {
    requireValid(isText(slug), L`Extensão inválida`);
    requireValid(
      isText(profileId) && config().profiles.some((p) => p.id === profileId),
      L`Perfil inválido`,
    );
    return extensions.openExtensionPopup(slug, profileId);
  });

  const findHunteraGame = (): GameConfig | undefined =>
    config().games.find((entry) => isHunteraGame(entry));

  const syncHunteraEcoProfiles = (): void => {
    const current = config();
    const validProfiles = new Set(current.profiles.map((p) => p.id));
    const activeHunteraProfiles = new Set<string>();
    for (const entry of current.games) {
      if (!isHunteraGame(entry) || entry.launchMode === 'external') continue;
      for (const pid of entry.profileIds) {
        if (validProfiles.has(pid)) activeHunteraProfiles.add(pid);
      }
    }
    hunteraEco.pruneRemovedProfiles(activeHunteraProfiles);
    const misterfc = current.games.find((entry) => isMisterFcGame(entry) && entry.launchMode !== 'external');
    misterfcEco.pruneRemovedProfiles(new Set(misterfc?.profileIds.filter((pid) => validProfiles.has(pid)) ?? []));
  };

  state(IPC_CHANNELS.hunteraToggleEco, async (profileId, enabled) => {
    requireValid(
      isText(profileId) && config().profiles.some((p) => p.id === profileId),
      L`Perfil inválido`,
    );
    requireValid(typeof enabled === 'boolean', L`Estado do Modo Economia inválido`);
    const hunteraGame = findHunteraGame();
    if (enabled) {
      if (hunteraGame) {
        panels.suspendPanel(hunteraGame.id, profileId);
      }
      await hunteraEco.enableEco(profileId);
    } else {
      hunteraEco.disableEco(profileId);
      if (hunteraGame) {
        panels.resumePanel(hunteraGame.id, profileId);
      }
    }
  });

  state(IPC_CHANNELS.hunteraToggleAllEco, async (enabled) => {
    requireValid(typeof enabled === 'boolean', L`Estado do Modo Economia inválido`);
    const hunteraGame = findHunteraGame();
    if (!hunteraGame) return;
    if (enabled) {
      for (const pid of hunteraGame.profileIds) {
        panels.suspendPanel(hunteraGame.id, pid);
      }
      await Promise.allSettled(hunteraGame.profileIds.map((pid) => hunteraEco.enableEco(pid)));
    } else {
      for (const pid of hunteraGame.profileIds) {
        hunteraEco.disableEco(pid);
        panels.resumePanel(hunteraGame.id, pid);
      }
    }
  });

  state(IPC_CHANNELS.hunteraSelectCharacter, async (profileId, characterId) => {
    requireValid(
      isText(profileId) && config().profiles.some((p) => p.id === profileId),
      L`Perfil inválido`,
    );
    const validCharId =
      (typeof characterId === 'string' && characterId.trim().length > 0) ||
      (typeof characterId === 'number' && Number.isSafeInteger(characterId) && characterId > 0);
    requireValid(validCharId, L`Personagem inválido`);
    const hunteraGame = findHunteraGame();
    if (hunteraGame) {
      panels.suspendPanel(hunteraGame.id, profileId);
    }
    await hunteraEco.selectCharacter(profileId, characterId as string | number);
  });

  state(IPC_CHANNELS.hunteraReconnectEco, async (profileId) => {
    requireValid(
      isText(profileId) && config().profiles.some((p) => p.id === profileId),
      L`Perfil inválido`,
    );
    await hunteraEco.reconnect(profileId);
  });

  state(IPC_CHANNELS.hunteraSetAlerts, (enabled) => {
    requireValid(typeof enabled === 'boolean', L`Estado de alertas inválido`);
    hunteraEco.setAlertsEnabled(enabled);
  });

  state(IPC_CHANNELS.hunteraUpdateAlertsConfig, (patch) => {
    requireValid(isRecord(patch), L`Configuração de alertas inválida`);
    hunteraEco.updateAlertsConfig(patch);
  });

  handle(IPC_CHANNELS.hunteraTestDiscordWebhook, (webhookUrl) => {
    requireValid(
      webhookUrl === undefined || typeof webhookUrl === 'string',
      L`URL de webhook inválida`,
    );
    return hunteraEco.testDiscordWebhook(webhookUrl as string | undefined);
  });

  state(IPC_CHANNELS.setTabHidden, (tab, hidden) => {
    requireValid(OPTIONAL_TABS.includes(tab as OptionalTab), L`Seção inválida`);
    requireValid(typeof hidden === 'boolean', L`Seção inválida`);
    const target = tab as OptionalTab;
    const current = config();
    const tabs = new Set(current.hiddenTabs ?? []);
    if (hidden) tabs.add(target);
    else tabs.delete(target);
    if (hidden && getSnapshot().activeSection === target) setActiveSection('games');
    if (hidden && target === 'lives') lives.closeAllChannels();
    save({ ...current, hiddenTabs: [...tabs] });
  });

  const findMisterFcGame = (): GameConfig | undefined =>
    config().games.find((entry) => isMisterFcGame(entry));

  state(IPC_CHANNELS.misterfcToggleEco, async (profileId, enabled) => {
    requireValid(
      isText(profileId) && config().profiles.some((p) => p.id === profileId),
      L`Perfil inválido`,
    );
    requireValid(typeof enabled === 'boolean', L`Estado do Modo Economia inválido`);
    const mfcGame = findMisterFcGame();
    if (enabled) {
      if (mfcGame) panels.suspendPanel(mfcGame.id, profileId);
      await misterfcEco.enableEco(profileId);
    } else {
      misterfcEco.disableEco(profileId);
      if (mfcGame) panels.resumePanel(mfcGame.id, profileId);
    }
  });

  state(IPC_CHANNELS.misterfcToggleAllEco, async (enabled) => {
    requireValid(typeof enabled === 'boolean', L`Estado do Modo Economia inválido`);
    const mfcGame = findMisterFcGame();
    if (!mfcGame) return;
    if (enabled) {
      for (const pid of mfcGame.profileIds) {
        panels.suspendPanel(mfcGame.id, pid);
      }
      await Promise.allSettled(mfcGame.profileIds.map((pid) => misterfcEco.enableEco(pid)));
    } else {
      for (const pid of mfcGame.profileIds) {
        misterfcEco.disableEco(pid);
        panels.resumePanel(mfcGame.id, pid);
      }
    }
  });

  state(IPC_CHANNELS.misterfcReconnectEco, async (profileId) => {
    requireValid(
      isText(profileId) && config().profiles.some((p) => p.id === profileId),
      L`Perfil inválido`,
    );
    await misterfcEco.reconnect(profileId);
  });

  handle(
    IPC_CHANNELS.getGameCatalog,
    (): GameCatalog => ({
      games: [...GAME_CATALOG],
      accountRulesCheckedAt: ACCOUNT_RULES_CHECKED_AT,
    }),
  );
  state(IPC_CHANNELS.timersAdd, (input) => {
    requireValid(isRecord(input) && isText(input.label), L`Informe o nome do lembrete`);
    requireValid(
      typeof input.intervalMinutes === 'number' && Number.isFinite(input.intervalMinutes) && input.intervalMinutes >= 1,
      L`Informe um tempo válido em minutos`,
    );
    timers.addTimer({
      label: input.label as string,
      gameId: typeof input.gameId === 'string' && input.gameId.trim() ? input.gameId.trim() : null,
      intervalMinutes: input.intervalMinutes as number,
      recurring: input.recurring === true,
      sendToDiscord: input.sendToDiscord === true,
    });
  });
  state(IPC_CHANNELS.timersToggle, (id) => {
    requireValid(isText(id), L`ID de lembrete inválido`);
    timers.toggleTimer(id as string);
  });
  state(IPC_CHANNELS.timersDelete, (id) => {
    requireValid(isText(id), L`ID de lembrete inválido`);
    timers.deleteTimer(id as string);
  });
  handle(IPC_CHANNELS.getMetrics, (includeDisk) => metrics.refresh(includeDisk === true));

  handle(IPC_CHANNELS.getHuntRanking, (profileId) => {
    requireValid(isText(profileId), L`Perfil inválido`);
    return pokeIdle.ranking(profileId);
  });
  handle(IPC_CHANNELS.getAutoHuntLog, (profileId) => {
    requireValid(isText(profileId), L`Perfil inválido`);
    return pokeIdle.autoHuntLog(profileId);
  });
  state(IPC_CHANNELS.goToHunt, (profileId, slug) => {
    requireValid(isText(profileId) && isText(slug), L`Valor inválido`);
    requireValid(pokeIdle.goToHunt(profileId, slug), L`A conta não pode trocar de mapa agora.`);
  });
  state(IPC_CHANNELS.setProfileLabel, (profileId, label) => {
    requireValid(isText(profileId) && config().profiles.some((p) => p.id === profileId), L`Perfil inválido`);
    requireValid(isText(label), L`Informe um nome para a conta.`);
    const clean = label.trim().slice(0, 60);
    const current = config();
    save({ ...current, profiles: current.profiles.map((p) => (p.id === profileId ? { ...p, label: clean } : p)) });
  });
  /** Changes one account's entry in a per-account map of a game, keeping only non-default values. */
  const setAccountChoice = <K extends 'goalByProfile' | 'mapTipsByProfile' | 'autoHuntByProfile' | 'valorFarmByProfile' | 'valorAltOffByProfile'>(
    gameId: unknown,
    profileId: unknown,
    key: K,
    value: NonNullable<GameConfig[K]>[string] | undefined,
  ): void => {
    const target = game(gameId);
    const pid = profile(target, profileId);
    const current = config();
    const map: Record<string, unknown> = { ...(target[key] ?? {}) };
    if (value === undefined) delete map[pid];
    else map[pid] = value;
    const updated = { ...target, [key]: Object.keys(map).length > 0 ? map : undefined };
    save({ ...current, games: current.games.map((entry) => (entry === target ? updated : entry)) });
  };
  state(IPC_CHANNELS.setAccountGoal, (gameId, profileId, goal) => {
    requireValid(ACCOUNT_GOALS.includes(goal as AccountGoal), L`Objetivo inválido`);
    setAccountChoice(gameId, profileId, 'goalByProfile', goal === 'xp' ? undefined : (goal as AccountGoal));
    // A Shiny account never has its map changed by the hub.
    if (goal === 'shiny') setAccountChoice(gameId, profileId, 'autoHuntByProfile', undefined);
  });
  state(IPC_CHANNELS.setMapTips, (gameId, profileId, enabled) => {
    requireValid(typeof enabled === 'boolean', L`Valor inválido`);
    setAccountChoice(gameId, profileId, 'mapTipsByProfile', enabled ? undefined : false);
  });
  state(IPC_CHANNELS.setAutoHunt, (gameId, profileId, enabled) => {
    requireValid(typeof enabled === 'boolean', L`Valor inválido`);
    const target = game(gameId);
    requireValid(target.id === 'pokeidle', L`Jogo inválido`);
    const pid = profile(target, profileId);
    requireValid(!enabled || target.goalByProfile?.[pid] !== 'shiny', L`Conta de Shiny não troca de mapa sozinha.`);
    setAccountChoice(gameId, profileId, 'autoHuntByProfile', enabled ? true : undefined);
    pokeIdle.autoHuntToggled(pid, enabled);
  });
  state(IPC_CHANNELS.setValorAltDonor, (profileId, gives) => {
    requireValid(typeof gives === 'boolean', L`Valor inválido`);
    setAccountChoice(VALOR_GAME_ID, valorProfile(profileId), 'valorAltOffByProfile', gives ? undefined : true);
  });
  state(IPC_CHANNELS.setValorFarm, (profileId, enabled) => {
    requireValid(typeof enabled === 'boolean', L`Valor inválido`);
    const pid = valorProfile(profileId);
    setAccountChoice(VALOR_GAME_ID, pid, 'valorFarmByProfile', enabled ? true : undefined);
    valor.farm.restart(pid);
  });
  state(IPC_CHANNELS.valorFarmNow, (profileId) => valor.farm.restart(valorProfile(profileId)));
  handle(IPC_CHANNELS.inspectGameLink, async (raw) => {
    const text = typeof raw === 'string' ? raw.trim() : '';
    const url = parseGameLink(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
    if (!url) return null;
    const known = findSameSite(url, GAME_CATALOG);
    const existing = findSameSite(url, config().games);
    return {
      url: known?.url ?? url.toString(),
      name: existing?.name ?? known?.name ?? suggestGameName(await readPageStart(url), url),
      existingGameId: existing?.id ?? null,
      catalogId: known?.id ?? null,
      maxProfiles: known?.accounts.limit ?? null,
      accentColor: known?.accentColor ?? null,
      launchMode: known?.launchMode ?? null,
    };
  });
  state(IPC_CHANNELS.setPlayerName, (name) => {
    requireValid(typeof name === 'string', L`Valor inválido`);
    save({ ...config(), playerName: name.trim().slice(0, 40) || undefined });
  });
  state(IPC_CHANNELS.setFunAnimations, (enabled) => {
    requireValid(typeof enabled === 'boolean', L`Valor inválido`);
    save({ ...config(), funAnimations: enabled });
  });
  state(IPC_CHANNELS.setKeepAwake, (enabled) => {
    requireValid(typeof enabled === 'boolean', L`Valor inválido`);
    save({ ...config(), keepAwake: enabled });
  });
  state(IPC_CHANNELS.setHubSwitch, (name, enabled) => {
    const known = HUB_SWITCHES.find((key) => key === name);
    requireValid(known !== undefined && typeof enabled === 'boolean', L`Valor inválido`);
    if (known) save({ ...config(), [known]: enabled });
  });

  return () => {
    for (const channel of channels) ipcMain.removeHandler(channel);
  };
}
