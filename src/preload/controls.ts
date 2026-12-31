import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { GameCatalog } from '../shared/catalog';
import type { InstalledExtensionInfo } from '../shared/extensions';
import type { DetectedBrowserProfile } from '../shared/external-browser';
import type { HunteraEcoAlertsConfig } from '../shared/huntera';
import type { CreateReminderTimerInput } from '../shared/timers';
import type { IPC_CHANNELS as SharedIpcChannels, IdleViewerApi } from '../shared/ipc';
import type {
  ActiveSection,
  OptionalTab,
  LiveLayoutMode,
  LivePlatform,
  LoadOnlineLivesResult,
} from '../shared/lives';
import type { LiveBonus } from '../shared/live-redeem';
import type { LiveCheckMinutes } from '../shared/live-rotation';
import type { SystemMetricsSnapshot } from '../shared/metrics';
import type { AppLook } from '../shared/look';
import type { AppPalette } from '../shared/palette';
import type { GameLinkInfo } from '../shared/game-link';
import type { AutoHuntEntry } from '../shared/pokeidle-autohunt';
import type { BestHuntReport } from '../shared/pokeidle-hunts';
import type { UpdateSnapshot } from '../shared/updater';
import type { ValorTradePlanKind, ValorTradeStep } from '../shared/valor-trade';
import type { ValorPetGoal } from '../shared/valoridle';
import type { ValorMarketFilters } from '../shared/valor-market';
import type { ValorAnalysisKind } from '../shared/valoridle';
import type { ValorFixedChoice } from '../shared/valor-fixed';
import type { ValorCycleOrder, ValorCycleRound, ValorMode } from '../shared/valor-cycle';
import type { ValorExtractTarget, ValorFuseGoals, ValorOpenOrder, ValorPlan, ValorPlanRequest, ValorRefineTarget } from '../shared/valoridle-actions';
import type { ValorCopyReport } from '../shared/valoridle-export';
import type { ValorPart } from '../shared/valoridle-swaps';
import type {
  AccountGoal,
  AppConfig,
  AppLanguage,
  AppTheme,
  ControlBridgeMode,
  ExternalBrowserLaunchSummary,
  GameConfig,
  GameLaunchMode,
  LayoutMode,
  ProfileConfig,
  ProfileId,
  ViewerStateSnapshot,
} from '../shared/types';

// Sandbox preload scripts can only require("electron"), so keep channel
// literals inline while type-checking against src/shared/ipc.ts.
const IPC_CHANNELS: typeof SharedIpcChannels = {
  getState: 'idle-viewer:get-state',
  onStateChanged: 'idle-viewer:state-changed',
  setActiveSection: 'idle-viewer:set-active-section',
  switchGame: 'idle-viewer:switch-game',
  setModalOpen: 'idle-viewer:set-modal-open',
  setSidePanel: 'idle-viewer:set-side-panel',
  setFocusedProfile: 'idle-viewer:set-focused-profile',
  setGameLayout: 'idle-viewer:set-game-layout',
  setGameLaunchMode: 'idle-viewer:set-game-launch-mode',
  openGameExternal: 'idle-viewer:open-game-external',
  listBrowserProfiles: 'idle-viewer:list-browser-profiles',
  reloadPanel: 'idle-viewer:reload-panel',
  reloadActiveGame: 'idle-viewer:reload-active-game',
  hibernateInactiveGames: 'idle-viewer:hibernate-inactive-games',
  OPEN_PROFILE_ACCOUNTS: 'viewer:open-profile-accounts',
  CLEAR_PROFILE_SESSION: 'viewer:clear-profile-session',
  setPanelZoom: 'idle-viewer:set-panel-zoom',
  setGameZoom: 'idle-viewer:set-game-zoom',
  togglePanelMute: 'idle-viewer:toggle-panel-mute',
  toggleGlobalMute: 'idle-viewer:toggle-global-mute',
  setMinimizeToTray: 'idle-viewer:set-minimize-to-tray',
  setAutoRecoverCrashedTabs: 'idle-viewer:set-auto-recover-crashed-tabs',
  setLaunchAtLogin: 'idle-viewer:set-launch-at-login',
  setControlBridge: 'idle-viewer:set-control-bridge',
  setHubAlerts: 'idle-viewer:set-hub-alerts',
  setGoodNews: 'idle-viewer:set-good-news',
  setReloadHeavy: 'idle-viewer:set-reload-heavy',
  setEcoLevel: 'idle-viewer:set-eco-level',
  restartToNewVersion: 'idle-viewer:restart-to-new-version',
  valorAnalyze: 'idle-viewer:valor-analyze',
  valorStop: 'idle-viewer:valor-stop',
  valorTrade: 'idle-viewer:valor-trade',
  valorTradeStop: 'idle-viewer:valor-trade-stop',
  valorCopy: 'idle-viewer:valor-copy',
  valorApply: 'idle-viewer:valor-apply',
  valorStage: 'idle-viewer:valor-stage',
  valorPlan: 'idle-viewer:valor-plan',
  valorRefine: 'idle-viewer:valor-refine',
  valorExtract: 'idle-viewer:valor-extract',
  valorTransfer: 'idle-viewer:valor-transfer',
  valorFuse: 'idle-viewer:valor-fuse',
  valorOpen: 'idle-viewer:valor-open',
  setValorFuseTo: 'idle-viewer:set-valor-fuse-to',
  setValorFixed: 'idle-viewer:set-valor-fixed',
  setValorMode: 'idle-viewer:set-valor-mode',
  setValorTradeAccept: 'idle-viewer:set-valor-trade-accept',
  valorCycleRound: 'idle-viewer:valor-cycle-round',
  valorCycleGo: 'idle-viewer:valor-cycle-go',
  valorCycleOffers: 'idle-viewer:valor-cycle-offers',
  valorEverything: 'idle-viewer:valor-everything',
  valorStopJob: 'idle-viewer:valor-stop-job',
  setValorFarm: 'idle-viewer:set-valor-farm',
  setValorAltDonor: 'idle-viewer:set-valor-alt-donor',
  valorFarmNow: 'idle-viewer:valor-farm-now',
  valorPets: 'idle-viewer:valor-pets',
  valorFill: 'idle-viewer:valor-fill',
  setValorMarket: 'idle-viewer:set-valor-market',
  valorListing: 'idle-viewer:valor-listing',
  hideToTray: 'idle-viewer:hide-to-tray',
  setTheme: 'idle-viewer:set-theme',
  setPalette: 'idle-viewer:set-palette',
  setLook: 'idle-viewer:set-look',
  setLanguage: 'idle-viewer:set-language',
  openPanelDevTools: 'idle-viewer:open-panel-devtools',
  focusPanelPopup: 'idle-viewer:focus-panel-popup',
  recoverPanel: 'idle-viewer:recover-panel',
  panelPicture: 'idle-viewer:panel-picture',
  showPanelLive: 'idle-viewer:show-panel-live',
  saveConfig: 'idle-viewer:save-config',
  addGame: 'idle-viewer:add-game',
  updateGame: 'idle-viewer:update-game',
  deleteGame: 'idle-viewer:delete-game',
  reorderGames: 'idle-viewer:reorder-games',
  updateProfiles: 'idle-viewer:update-profiles',
  exportConfig: 'idle-viewer:export-config',
  importConfig: 'idle-viewer:import-config',
  livesDiscover: 'idle-viewer:lives-discover',
  livesLoadOnline: 'idle-viewer:lives-load-online',
  livesOpenLogin: 'idle-viewer:lives-open-login',
  livesOpenChannel: 'idle-viewer:lives-open-channel',
  livesOpenChannelById: 'idle-viewer:lives-open-channel-by-id',
  livesCloseChannel: 'idle-viewer:lives-close-channel',
  livesCloseAll: 'idle-viewer:lives-close-all',
  livesSetLayout: 'idle-viewer:lives-set-layout',
  livesToggleLowQuality: 'idle-viewer:lives-toggle-low-quality',
  livesToggleEco: 'idle-viewer:lives-toggle-eco',
  livesHibernateAll: 'idle-viewer:lives-hibernate-all',
  livesRestoreHibernated: 'idle-viewer:lives-restore-hibernated',
  livesSetFocused: 'idle-viewer:lives-set-focused',
  livesSetCatalogOpen: 'idle-viewer:lives-set-catalog-open',
  livesToggleMute: 'idle-viewer:lives-toggle-mute',
  livesMuteAll: 'idle-viewer:lives-mute-all',
  livesReloadChannel: 'idle-viewer:lives-reload-channel',
  livesTogglePin: 'idle-viewer:lives-toggle-pin',
  livesSetSessionProfile: 'idle-viewer:lives-set-session-profile',
  livesSetAutoClaim: 'idle-viewer:lives-set-auto-claim',
  livesSetCheckMinutes: 'idle-viewer:lives-set-check-minutes',
  livesSetOpenOnStart: 'idle-viewer:lives-set-open-on-start',
  livesCheckNow: 'idle-viewer:lives-check-now',
  livesSetMaxOpenStreams: 'idle-viewer:lives-set-max-open-streams',
  livesSetAccount: 'idle-viewer:lives-set-account',
  livesSetRedeem: 'idle-viewer:lives-set-redeem',
  livesSetEnabledGames: 'idle-viewer:lives-set-enabled-games',
  livesOpenExternal: 'idle-viewer:lives-open-external',
  updateCheck: 'idle-viewer:update-check',
  updateInstall: 'idle-viewer:update-install',
  updateOpenRelease: 'idle-viewer:update-open-release',
  extInstallArchive: 'idle-viewer:ext-install-archive',
  extInstallFolder: 'idle-viewer:ext-install-folder',
  extToggle: 'idle-viewer:ext-toggle',
  extRemove: 'idle-viewer:ext-remove',
  extOpenPopup: 'idle-viewer:ext-open-popup',
  hunteraToggleEco: 'idle-viewer:huntera-toggle-eco',
  hunteraToggleAllEco: 'idle-viewer:huntera-toggle-all-eco',
  hunteraSelectCharacter: 'idle-viewer:huntera-select-character',
  hunteraReconnectEco: 'idle-viewer:huntera-reconnect-eco',
  hunteraSetAlerts: 'idle-viewer:huntera-set-alerts',
  hunteraUpdateAlertsConfig: 'idle-viewer:huntera-update-alerts-config',
  hunteraTestDiscordWebhook: 'idle-viewer:huntera-test-discord-webhook',
  setTabHidden: 'idle-viewer:set-tab-hidden',
  misterfcToggleEco: 'idle-viewer:misterfc-toggle-eco',
  misterfcToggleAllEco: 'idle-viewer:misterfc-toggle-all-eco',
  misterfcReconnectEco: 'idle-viewer:misterfc-reconnect-eco',
  getGameCatalog: 'idle-viewer:get-game-catalog',
  timersAdd: 'idle-viewer:timers-add',
  timersToggle: 'idle-viewer:timers-toggle',
  timersDelete: 'idle-viewer:timers-delete',
  getMetrics: 'idle-viewer:get-metrics',
  onMetricsChanged: 'idle-viewer:metrics-changed',
  getHuntRanking: 'idle-viewer:get-hunt-ranking',
  setProfileLabel: 'idle-viewer:set-profile-label',
  setAccountGoal: 'idle-viewer:set-account-goal',
  setMapTips: 'idle-viewer:set-map-tips',
  setAutoHunt: 'idle-viewer:set-auto-hunt',
  getAutoHuntLog: 'idle-viewer:get-auto-hunt-log',
  goToHunt: 'idle-viewer:go-to-hunt',
  inspectGameLink: 'idle-viewer:inspect-game-link',
  setPlayerName: 'idle-viewer:set-player-name',
  setFunAnimations: 'idle-viewer:set-fun-animations',
  setKeepAwake: 'idle-viewer:set-keep-awake',
  setHubSwitch: 'idle-viewer:set-hub-switch',
};

const api: IdleViewerApi = {
  getState(): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.getState);
  },

  onStateChanged(listener: (state: ViewerStateSnapshot) => void): () => void {
    const handler = (_event: IpcRendererEvent, state: ViewerStateSnapshot) => {
      listener(state);
    };
    ipcRenderer.on(IPC_CHANNELS.onStateChanged, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.onStateChanged, handler);
    };
  },

  setActiveSection(section: ActiveSection): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setActiveSection, section);
  },

  switchGame(gameId: string, profileId?: ProfileId | null): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.switchGame, gameId, profileId);
  },

  setSidePanel(open: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setSidePanel, open);
  },
  setModalOpen(open: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setModalOpen, open);
  },

  setFocusedProfile(profileId: ProfileId | null): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setFocusedProfile, profileId);
  },

  setGameLayout(gameId: string, layoutMode: LayoutMode): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setGameLayout, gameId, layoutMode);
  },

  setGameLaunchMode(gameId: string, launchMode: GameLaunchMode): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setGameLaunchMode, gameId, launchMode);
  },

  openGameInExternalBrowser(
    gameId: string,
    profileId: ProfileId | null = null,
    normalWindow = false,
  ): Promise<ExternalBrowserLaunchSummary> {
    return ipcRenderer.invoke(IPC_CHANNELS.openGameExternal, gameId, profileId, normalWindow);
  },

  listBrowserProfiles(): Promise<DetectedBrowserProfile[]> {
    return ipcRenderer.invoke(IPC_CHANNELS.listBrowserProfiles);
  },

  reloadPanel(gameId: string, profileId: ProfileId): Promise<void> {
    return ipcRenderer.invoke(IPC_CHANNELS.reloadPanel, gameId, profileId);
  },

  reloadActiveGame(): Promise<void> {
    return ipcRenderer.invoke(IPC_CHANNELS.reloadActiveGame);
  },

  hibernateInactiveGames(): Promise<number> {
    return ipcRenderer.invoke(IPC_CHANNELS.hibernateInactiveGames);
  },

  openProfileAccounts(profileId: string): Promise<ExternalBrowserLaunchSummary> {
    return ipcRenderer.invoke(IPC_CHANNELS.OPEN_PROFILE_ACCOUNTS, profileId);
  },

  clearProfileSession(profileId: string): Promise<void> {
    return ipcRenderer.invoke(IPC_CHANNELS.CLEAR_PROFILE_SESSION, profileId);
  },

  setPanelZoom(
    gameId: string,
    profileId: ProfileId,
    zoomFactor: number | null,
  ): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setPanelZoom, gameId, profileId, zoomFactor);
  },

  setGameZoom(gameId: string, zoomFactor: number | null): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setGameZoom, gameId, zoomFactor);
  },

  togglePanelMute(gameId: string, profileId: ProfileId): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.togglePanelMute, gameId, profileId);
  },

  toggleGlobalMute(): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.toggleGlobalMute);
  },

  setMinimizeToTray(enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setMinimizeToTray, enabled);
  },

  setAutoRecoverCrashedTabs(enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setAutoRecoverCrashedTabs, enabled);
  },

  setLaunchAtLogin(enabled: boolean, minimized: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setLaunchAtLogin, enabled, minimized);
  },

  setControlBridge(mode: ControlBridgeMode): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setControlBridge, mode);
  },

  restartToNewVersion(): Promise<void> {
    return ipcRenderer.invoke(IPC_CHANNELS.restartToNewVersion);
  },

  setReloadHeavy(enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setReloadHeavy, enabled);
  },
  setEcoLevel(level: 'off' | 'eco' | 'ultra', gameIds?: string[]): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setEcoLevel, level, gameIds);
  },
  setGoodNews(kind: string, enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setGoodNews, kind, enabled);
  },
  setHubAlerts(enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setHubAlerts, enabled);
  },

  valorAnalyze(profileIds: readonly ProfileId[], kind?: ValorAnalysisKind, allRarities?: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorAnalyze, profileIds, kind, allRarities);
  },
  valorTrade(profileId: ProfileId, plan: ValorTradePlanKind, step: ValorTradeStep): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorTrade, profileId, plan, step);
  },
  valorTradeStop(): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorTradeStop);
  },
  valorStop(): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorStop);
  },
  valorCopy(profileId: ProfileId): Promise<ValorCopyReport> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorCopy, profileId);
  },
  valorStage(profileId: ProfileId, stage: number | null): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorStage, profileId, stage);
  },
  valorApply(profileIds: readonly ProfileId[], undo: boolean, part?: ValorPart): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorApply, profileIds, undo, part);
  },
  valorPlan(profileId: ProfileId, request: ValorPlanRequest): Promise<ValorPlan> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorPlan, profileId, request);
  },
  valorExtract(profileId: ProfileId, pieces: ValorExtractTarget[]): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorExtract, profileId, pieces);
  },
  valorRefine(profileId: ProfileId, targets: ValorRefineTarget[], limit: { fragments: number; gold: number }): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorRefine, profileId, targets, limit);
  },
  valorTransfer(profileId: ProfileId, pair: { fromHeroId: number; toHeroId: number; fromLabel: string; percent?: number; mark?: string; toMark?: string }): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorTransfer, profileId, pair);
  },
  valorFuse(profileId: ProfileId, to: ValorFuseGoals, itemIds: number[], heroIds: number[], petIds: string[]): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorFuse, profileId, to, itemIds, heroIds, petIds);
  },
  valorOpen(profileId: ProfileId, order: ValorOpenOrder): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorOpen, profileId, order);
  },
  setValorFuseTo(to: ValorFuseGoals): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setValorFuseTo, to);
  },
  setValorFixed(profileId: ProfileId, choice: ValorFixedChoice): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setValorFixed, profileId, choice);
  },
  setValorMode(profileId: ProfileId, mode: ValorMode): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setValorMode, profileId, mode);
  },
  setValorTradeAccept(on: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setValorTradeAccept, on);
  },
  valorCycleRound(profileId: ProfileId): Promise<ValorCycleRound | null> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorCycleRound, profileId);
  },
  valorCycleGo(profileId: ProfileId, order: ValorCycleOrder): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorCycleGo, profileId, order);
  },
  valorCycleOffers(profileId: ProfileId, names: string[]): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorCycleOffers, profileId, names);
  },
  valorEverything(profileId: ProfileId, targets: ValorRefineTarget[], limit: { fragments: number; gold: number }): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorEverything, profileId, targets, limit);
  },
  valorStopJob(profileId: ProfileId): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorStopJob, profileId);
  },
  setValorAltDonor(profileId: ProfileId, gives: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setValorAltDonor, profileId, gives);
  },
  setValorFarm(profileId: ProfileId, enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setValorFarm, profileId, enabled);
  },
  valorFarmNow(profileId: ProfileId): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorFarmNow, profileId);
  },
  valorFill(profileId: ProfileId): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorFill, profileId);
  },

  valorPets(profileId: ProfileId, goal: ValorPetGoal): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorPets, profileId, goal);
  },
  setValorMarket(filters: ValorMarketFilters): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setValorMarket, filters);
  },
  valorListing(profileId: ProfileId, listing: string): Promise<'found' | 'gone' | 'unseen'> {
    return ipcRenderer.invoke(IPC_CHANNELS.valorListing, profileId, listing);
  },

  hideToTray(): Promise<void> {
    return ipcRenderer.invoke(IPC_CHANNELS.hideToTray);
  },

  setPalette(palette: AppPalette): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setPalette, palette);
  },
  setLook(look: AppLook): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setLook, look);
  },
  setTheme(theme: AppTheme): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setTheme, theme);
  },

  setLanguage(language: AppLanguage): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setLanguage, language);
  },

  openPanelDevTools(gameId: string, profileId: ProfileId): Promise<void> {
    return ipcRenderer.invoke(IPC_CHANNELS.openPanelDevTools, gameId, profileId);
  },

  focusPanelPopup(gameId: string, profileId: ProfileId): Promise<void> {
    return ipcRenderer.invoke(IPC_CHANNELS.focusPanelPopup, gameId, profileId);
  },

  recoverPanel(gameId: string, profileId: ProfileId): Promise<void> {
    return ipcRenderer.invoke(IPC_CHANNELS.recoverPanel, gameId, profileId);
  },

  panelPicture(gameId: string, profileId: ProfileId): Promise<string | null> {
    return ipcRenderer.invoke(IPC_CHANNELS.panelPicture, gameId, profileId);
  },

  showPanelLive(gameId: string, profileId: ProfileId): Promise<void> {
    return ipcRenderer.invoke(IPC_CHANNELS.showPanelLive, gameId, profileId);
  },

  saveConfig(config: AppConfig): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.saveConfig, config);
  },

  addGame(game: GameConfig): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.addGame, game);
  },

  updateGame(game: GameConfig): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.updateGame, game);
  },

  deleteGame(gameId: string, clearGameData = false): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.deleteGame, gameId, clearGameData);
  },

  reorderGames(gameIds: string[]): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.reorderGames, gameIds);
  },

  updateProfiles(profiles: ProfileConfig[]): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.updateProfiles, profiles);
  },

  exportConfig(): Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }> {
    return ipcRenderer.invoke(IPC_CHANNELS.exportConfig);
  },

  importConfig(): Promise<{ ok: boolean; state?: ViewerStateSnapshot; canceled?: boolean; error?: string }> {
    return ipcRenderer.invoke(IPC_CHANNELS.importConfig);
  },

  livesDiscover(force?: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesDiscover, force);
  },

  livesLoadOnline(gameId?: string): Promise<LoadOnlineLivesResult> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesLoadOnline, gameId);
  },

  livesOpenLogin(platform: LivePlatform, accountId?: string): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesOpenLogin, platform, accountId);
  },

  livesOpenChannel(
    input: string,
    fallbackPlatform?: LivePlatform,
    pin?: boolean,
    accountId?: string,
  ): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesOpenChannel, input, fallbackPlatform, pin, accountId);
  },

  livesOpenChannelById(channelId: string, accountId?: string): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesOpenChannelById, channelId, accountId);
  },

  livesCloseChannel(channelId: string): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesCloseChannel, channelId);
  },

  livesCloseAll(): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesCloseAll);
  },

  livesSetLayout(layoutMode: LiveLayoutMode): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesSetLayout, layoutMode);
  },

  livesToggleLowQuality(): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesToggleLowQuality);
  },

  livesToggleEco(): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesToggleEco);
  },

  livesHibernateAll(): Promise<{ count: number; state: ViewerStateSnapshot }> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesHibernateAll);
  },

  livesRestoreHibernated(): Promise<{ count: number; state: ViewerStateSnapshot }> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesRestoreHibernated);
  },

  livesSetFocused(channelId: string | null): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesSetFocused, channelId);
  },

  livesSetCatalogOpen(open: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesSetCatalogOpen, open);
  },

  livesToggleMute(channelId: string): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesToggleMute, channelId);
  },

  livesMuteAll(): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesMuteAll);
  },

  livesReloadChannel(channelId: string): Promise<void> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesReloadChannel, channelId);
  },

  livesTogglePin(channelId: string): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesTogglePin, channelId);
  },

  livesSetSessionProfile(profileId: ProfileId | null): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesSetSessionProfile, profileId);
  },

  livesSetCheckMinutes(minutes: LiveCheckMinutes): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesSetCheckMinutes, minutes);
  },
  livesSetOpenOnStart(enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesSetOpenOnStart, enabled);
  },
  livesCheckNow(): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesCheckNow);
  },
  livesSetAutoClaim(enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesSetAutoClaim, enabled);
  },

  livesSetAccount(profileId: string, count: number): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesSetAccount, profileId, count);
  },
  livesSetRedeem(accountId: string, platform: LivePlatform, bonuses: LiveBonus[]): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesSetRedeem, accountId, platform, bonuses);
  },
  livesSetMaxOpenStreams(maxOpenStreams: number): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesSetMaxOpenStreams, maxOpenStreams);
  },

  livesSetEnabledGames(gameIds: string[] | null): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesSetEnabledGames, gameIds);
  },

  livesOpenExternal(channelId: string): Promise<void> {
    return ipcRenderer.invoke(IPC_CHANNELS.livesOpenExternal, channelId);
  },

  checkForUpdates(manual = true): Promise<UpdateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.updateCheck, manual);
  },

  installUpdate(): Promise<UpdateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.updateInstall);
  },

  openUpdateReleasePage(): Promise<void> {
    return ipcRenderer.invoke(IPC_CHANNELS.updateOpenRelease);
  },

  installExtensionArchive(): Promise<InstalledExtensionInfo | null> {
    return ipcRenderer.invoke(IPC_CHANNELS.extInstallArchive);
  },

  installExtensionFolder(): Promise<InstalledExtensionInfo | null> {
    return ipcRenderer.invoke(IPC_CHANNELS.extInstallFolder);
  },

  toggleExtension(slug: string, enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.extToggle, slug, enabled);
  },

  removeExtension(slug: string): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.extRemove, slug);
  },

  openExtensionPopup(slug: string, profileId: ProfileId): Promise<void> {
    return ipcRenderer.invoke(IPC_CHANNELS.extOpenPopup, slug, profileId);
  },

  hunteraToggleEco(profileId: ProfileId, enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.hunteraToggleEco, profileId, enabled);
  },

  hunteraToggleAllEco(enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.hunteraToggleAllEco, enabled);
  },

  hunteraSelectCharacter(profileId: ProfileId, characterId: string | number): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.hunteraSelectCharacter, profileId, characterId);
  },

  hunteraReconnectEco(profileId: ProfileId): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.hunteraReconnectEco, profileId);
  },

  hunteraSetAlerts(enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.hunteraSetAlerts, enabled);
  },

  hunteraUpdateAlertsConfig(
    patch: Partial<HunteraEcoAlertsConfig>,
  ): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.hunteraUpdateAlertsConfig, patch);
  },

  hunteraTestDiscordWebhook(
    webhookUrl?: string,
  ): Promise<{ ok: boolean; error?: string }> {
    return ipcRenderer.invoke(IPC_CHANNELS.hunteraTestDiscordWebhook, webhookUrl);
  },

  setTabHidden(tab: OptionalTab, hidden: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setTabHidden, tab, hidden);
  },

  misterfcToggleEco(profileId: ProfileId, enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.misterfcToggleEco, profileId, enabled);
  },

  misterfcToggleAllEco(enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.misterfcToggleAllEco, enabled);
  },

  misterfcReconnectEco(profileId: ProfileId): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.misterfcReconnectEco, profileId);
  },

  getGameCatalog(): Promise<GameCatalog> {
    return ipcRenderer.invoke(IPC_CHANNELS.getGameCatalog);
  },

  timersAdd(input: CreateReminderTimerInput): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.timersAdd, input);
  },

  timersToggle(id: string): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.timersToggle, id);
  },

  timersDelete(id: string): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.timersDelete, id);
  },

  getMetrics(includeDisk = false): Promise<SystemMetricsSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.getMetrics, includeDisk);
  },

  onMetricsChanged(listener: (metrics: SystemMetricsSnapshot) => void): () => void {
    const handler = (_event: IpcRendererEvent, metrics: SystemMetricsSnapshot) => {
      listener(metrics);
    };
    ipcRenderer.on(IPC_CHANNELS.onMetricsChanged, handler);
    return () => {
      ipcRenderer.removeListener(IPC_CHANNELS.onMetricsChanged, handler);
    };
  },

  getHuntRanking(profileId: ProfileId): Promise<BestHuntReport | null> {
    return ipcRenderer.invoke(IPC_CHANNELS.getHuntRanking, profileId);
  },

  setProfileLabel(profileId: ProfileId, label: string): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setProfileLabel, profileId, label);
  },

  setAccountGoal(gameId: string, profileId: ProfileId, goal: AccountGoal): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setAccountGoal, gameId, profileId, goal);
  },

  setMapTips(gameId: string, profileId: ProfileId, enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setMapTips, gameId, profileId, enabled);
  },

  setAutoHunt(gameId: string, profileId: ProfileId, enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setAutoHunt, gameId, profileId, enabled);
  },

  getAutoHuntLog(profileId: ProfileId): Promise<AutoHuntEntry[]> {
    return ipcRenderer.invoke(IPC_CHANNELS.getAutoHuntLog, profileId);
  },

  goToHunt(profileId: ProfileId, slug: string): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.goToHunt, profileId, slug);
  },

  inspectGameLink(link: string): Promise<GameLinkInfo | null> {
    return ipcRenderer.invoke(IPC_CHANNELS.inspectGameLink, link);
  },

  setPlayerName(name: string): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setPlayerName, name);
  },

  setFunAnimations(enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setFunAnimations, enabled);
  },

  setKeepAwake(enabled: boolean): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setKeepAwake, enabled);
  },
  setHubSwitch(name, enabled): Promise<ViewerStateSnapshot> {
    return ipcRenderer.invoke(IPC_CHANNELS.setHubSwitch, name, enabled);
  },
};

contextBridge.exposeInMainWorld('idleViewer', api);
