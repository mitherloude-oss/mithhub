import type { GameCatalog } from './catalog';
import type { InstalledExtensionInfo } from './extensions';
import type { DetectedBrowserProfile } from './external-browser';
import type { HunteraEcoAlertsConfig } from './huntera';
import type { CreateReminderTimerInput } from './timers';
import type {
  ActiveSection,
  OptionalTab,
  LiveLayoutMode,
  LivePlatform,
  LoadOnlineLivesResult,
} from './lives';
import type { LiveBonus } from './live-redeem';
import type { LiveCheckMinutes } from './live-rotation';
import type { SystemMetricsSnapshot } from './metrics';
import type { AppLook } from './look';
import type { AppPalette } from './palette';
import type { GameLinkInfo } from './game-link';
import type { AutoHuntEntry } from './pokeidle-autohunt';
import type { BestHuntReport } from './pokeidle-hunts';
import type { UpdateSnapshot } from './updater';
import type { ValorTradePlanKind, ValorTradeStep } from './valor-trade';
import type { ValorPetGoal } from './valoridle';
import type { ValorMarketFilters } from './valor-market';
import type { ValorAnalysisKind } from './valoridle';
import type { ValorFixedChoice } from './valor-fixed';
import type { ValorCycleOrder, ValorCycleRound, ValorMode } from './valor-cycle';
import type { ValorExtractTarget, ValorFuseGoals, ValorOpenOrder, ValorPlan, ValorPlanRequest, ValorRefineTarget } from './valoridle-actions';
import type { ValorCopyReport } from './valoridle-export';
import type { ValorPart } from './valoridle-swaps';
import type {
  AccountGoal,
  AppConfig,
  AppLanguage,
  AppTheme,
  ControlBridgeMode,
  ExternalBrowserLaunchSummary,
  GameConfig,
  GameLaunchMode,
  HubSwitch,
  LayoutMode,
  ProfileConfig,
  ProfileId,
  ViewerStateSnapshot,
} from './types';

export const IPC_CHANNELS = {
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
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];

export interface IdleViewerApi {
  getState(): Promise<ViewerStateSnapshot>;
  onStateChanged(listener: (state: ViewerStateSnapshot) => void): () => void;
  setActiveSection(section: ActiveSection): Promise<ViewerStateSnapshot>;
  /** With `profileId`, also opens that account (or, with null, the whole game) in the same step. */
  switchGame(gameId: string, profileId?: ProfileId | null): Promise<ViewerStateSnapshot>;
  setModalOpen(open: boolean): Promise<ViewerStateSnapshot>;
  /** Keeps room at the right of the games for "Melhor mapa". */
  setSidePanel(open: boolean): Promise<ViewerStateSnapshot>;
  setFocusedProfile(profileId: ProfileId | null): Promise<ViewerStateSnapshot>;
  setGameLayout(gameId: string, layoutMode: LayoutMode): Promise<ViewerStateSnapshot>;
  setGameLaunchMode(gameId: string, launchMode: GameLaunchMode): Promise<ViewerStateSnapshot>;
  openGameInExternalBrowser(
    gameId: string,
    profileId?: ProfileId | null,
    normalWindow?: boolean,
  ): Promise<ExternalBrowserLaunchSummary>;
  listBrowserProfiles(): Promise<DetectedBrowserProfile[]>;
  reloadPanel(gameId: string, profileId: ProfileId): Promise<void>;
  reloadActiveGame(): Promise<void>;
  hibernateInactiveGames(): Promise<number>;
  openProfileAccounts(profileId: string): Promise<ExternalBrowserLaunchSummary>;
  clearProfileSession(profileId: string): Promise<void>;
  setPanelZoom(
    gameId: string,
    profileId: ProfileId,
    zoomFactor: number | null,
  ): Promise<ViewerStateSnapshot>;
  setGameZoom(gameId: string, zoomFactor: number | null): Promise<ViewerStateSnapshot>;
  togglePanelMute(gameId: string, profileId: ProfileId): Promise<ViewerStateSnapshot>;
  toggleGlobalMute(): Promise<ViewerStateSnapshot>;
  setMinimizeToTray(enabled: boolean): Promise<ViewerStateSnapshot>;
  setAutoRecoverCrashedTabs(enabled: boolean): Promise<ViewerStateSnapshot>;
  setLaunchAtLogin(enabled: boolean, minimized: boolean): Promise<ViewerStateSnapshot>;
  setControlBridge(mode: ControlBridgeMode): Promise<ViewerStateSnapshot>;
  setHubAlerts(enabled: boolean): Promise<ViewerStateSnapshot>;
  setGoodNews(kind: string, enabled: boolean): Promise<ViewerStateSnapshot>;
  setReloadHeavy(enabled: boolean): Promise<ViewerStateSnapshot>;
  /** Night mode: games and streams keep running, everything draws and reads less, and on turning it on the hub goes to the tray. */
  /** off: the game drawn; eco: only its numbers; ultra: only its numbers, at the slowest pace. In `gameIds`, or in the game on screen. */
  setEcoLevel(level: 'off' | 'eco' | 'ultra', gameIds?: string[]): Promise<ViewerStateSnapshot>;
  restartToNewVersion(): Promise<void>;
  /** Puts the accounts in line to be analyzed, one at a time; the results arrive in the state. */
  valorAnalyze(profileIds: readonly ProfileId[], kind?: ValorAnalysisKind, allRarities?: boolean): Promise<ViewerStateSnapshot>;
  /** Stops the running analysis and empties the line. */
  valorStop(): Promise<ViewerStateSnapshot>;
  /** Puts together the trades of the kept "Organizar todas" answer; the person confirms each one in the game. */
  valorTrade(profileId: ProfileId, plan: ValorTradePlanKind, step: ValorTradeStep): Promise<ViewerStateSnapshot>;
  valorTradeStop(): Promise<ViewerStateSnapshot>;
  valorCopy(profileId: ProfileId): Promise<ValorCopyReport>;
  /** Plays this ValorIdle stage; null goes back to the frontier. */
  valorStage(profileId: ProfileId, stage: number | null): Promise<ViewerStateSnapshot>;
  /** Makes the changes of the analysis, one account after the other. */
  valorApply(profileIds: readonly ProfileId[], undo: boolean, part?: ValorPart): Promise<ViewerStateSnapshot>;
  /** Costs and predictions from the save of now; changes nothing. */
  valorPlan(profileId: ProfileId, request: ValorPlanRequest): Promise<ValorPlan>;
  /** These start the work and return: the progress of each account comes in the snapshot. */
  /** Destroys idle refined pieces for half of what was spent on them. */
  valorExtract(profileId: ProfileId, pieces: ValorExtractTarget[]): Promise<ViewerStateSnapshot>;
  valorRefine(profileId: ProfileId, targets: ValorRefineTarget[], limit: { fragments: number; gold: number }): Promise<ViewerStateSnapshot>;
  valorTransfer(profileId: ProfileId, pair: { fromHeroId: number; toHeroId: number; fromLabel: string; percent?: number; mark?: string; toMark?: string }): Promise<ViewerStateSnapshot>;
  valorFuse(profileId: ProfileId, to: ValorFuseGoals, itemIds: number[], heroIds: number[], petIds: string[]): Promise<ViewerStateSnapshot>;
  /** Opens chests and eggs and combines what comes out, with what was free in the confirmation. */
  valorOpen(profileId: ProfileId, order: ValorOpenOrder): Promise<ViewerStateSnapshot>;
  /** Keeps up to which rarity to combine, for every account. */
  setValorFuseTo(to: ValorFuseGoals): Promise<ViewerStateSnapshot>;
  /** Heroes of an account that never turn into EXP. */
  setValorFixed(profileId: ProfileId, choice: ValorFixedChoice): Promise<ViewerStateSnapshot>;
  setValorMode(profileId: ProfileId, mode: ValorMode): Promise<ViewerStateSnapshot>;
  /** Off by default: with it on, the hub also confirms the trades between the person's own accounts. */
  setValorTradeAccept(on: boolean): Promise<ViewerStateSnapshot>;
  /** What the cycle of supports does today, from the save of now; null without an answer of this account. */
  valorCycleRound(profileId: ProfileId): Promise<ValorCycleRound | null>;
  /** One approval for the whole round: trades, places of the team, pieces, pet and the transfers. */
  valorCycleGo(profileId: ProfileId, order: ValorCycleOrder): Promise<ViewerStateSnapshot>;
  /** Looks in the Market for who can take these places. Never buys. */
  valorCycleOffers(profileId: ProfileId, names: string[]): Promise<ViewerStateSnapshot>;
  valorEverything(profileId: ProfileId, targets: ValorRefineTarget[], limit: { fragments: number; gold: number }): Promise<ViewerStateSnapshot>;
  valorStopJob(profileId: ProfileId): Promise<ViewerStateSnapshot>;
  setValorFarm(profileId: ProfileId, enabled: boolean): Promise<ViewerStateSnapshot>;
  /** Whether this account gives things in the ALT analysis of the others. */
  setValorAltDonor(profileId: ProfileId, gives: boolean): Promise<ViewerStateSnapshot>;
  valorFarmNow(profileId: ProfileId): Promise<ViewerStateSnapshot>;
  valorFill(profileId: ProfileId): Promise<ViewerStateSnapshot>;
  valorPets(profileId: ProfileId, goal: ValorPetGoal): Promise<ViewerStateSnapshot>;
  setValorMarket(filters: ValorMarketFilters): Promise<ViewerStateSnapshot>;
  /** Shows a listing of the last Market analysis in the game: 'gone' when it was sold or expired. */
  valorListing(profileId: ProfileId, listing: string): Promise<'found' | 'gone' | 'unseen'>;
  hideToTray(): Promise<void>;
  setTheme(theme: AppTheme): Promise<ViewerStateSnapshot>;
  setPalette(palette: AppPalette): Promise<ViewerStateSnapshot>;
  setLook(look: AppLook): Promise<ViewerStateSnapshot>;
  setLanguage(language: AppLanguage): Promise<ViewerStateSnapshot>;
  openPanelDevTools(gameId: string, profileId: ProfileId): Promise<void>;
  focusPanelPopup(gameId: string, profileId: ProfileId): Promise<void>;
  recoverPanel(gameId: string, profileId: ProfileId): Promise<void>;
  /** Data URL of the picture shown in place of the page, or null. */
  panelPicture(gameId: string, profileId: ProfileId): Promise<string | null>;
  showPanelLive(gameId: string, profileId: ProfileId): Promise<void>;
  saveConfig(config: AppConfig): Promise<ViewerStateSnapshot>;
  addGame(game: GameConfig): Promise<ViewerStateSnapshot>;
  updateGame(game: GameConfig): Promise<ViewerStateSnapshot>;
  deleteGame(gameId: string, clearGameData?: boolean): Promise<ViewerStateSnapshot>;
  reorderGames(gameIds: string[]): Promise<ViewerStateSnapshot>;
  updateProfiles(profiles: ProfileConfig[]): Promise<ViewerStateSnapshot>;
  exportConfig(): Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }>;
  importConfig(): Promise<{ ok: boolean; state?: ViewerStateSnapshot; canceled?: boolean; error?: string }>;
  livesDiscover(force?: boolean): Promise<ViewerStateSnapshot>;
  livesLoadOnline(gameId?: string): Promise<LoadOnlineLivesResult>;
  /** Without an account, the main one. */
  livesOpenLogin(platform: LivePlatform, accountId?: string): Promise<ViewerStateSnapshot>;
  livesOpenChannel(
    input: string,
    fallbackPlatform?: LivePlatform,
    pin?: boolean,
    accountId?: string,
  ): Promise<ViewerStateSnapshot>;
  livesOpenChannelById(channelId: string, accountId?: string): Promise<ViewerStateSnapshot>;
  livesCloseChannel(channelId: string): Promise<ViewerStateSnapshot>;
  livesCloseAll(): Promise<ViewerStateSnapshot>;
  livesSetLayout(layoutMode: LiveLayoutMode): Promise<ViewerStateSnapshot>;
  livesToggleLowQuality(): Promise<ViewerStateSnapshot>;
  livesToggleEco(): Promise<ViewerStateSnapshot>;
  livesHibernateAll(): Promise<{ count: number; state: ViewerStateSnapshot }>;
  livesRestoreHibernated(): Promise<{ count: number; state: ViewerStateSnapshot }>;
  livesSetFocused(channelId: string | null): Promise<ViewerStateSnapshot>;
  livesSetCatalogOpen(open: boolean): Promise<ViewerStateSnapshot>;
  livesToggleMute(channelId: string): Promise<ViewerStateSnapshot>;
  livesMuteAll(): Promise<ViewerStateSnapshot>;
  livesReloadChannel(channelId: string): Promise<void>;
  livesTogglePin(channelId: string): Promise<ViewerStateSnapshot>;
  livesSetSessionProfile(profileId: ProfileId | null): Promise<ViewerStateSnapshot>;
  livesSetAutoClaim(enabled: boolean): Promise<ViewerStateSnapshot>;
  livesSetCheckMinutes(minutes: LiveCheckMinutes): Promise<ViewerStateSnapshot>;
  livesSetOpenOnStart(enabled: boolean): Promise<ViewerStateSnapshot>;
  livesCheckNow(): Promise<ViewerStateSnapshot>;
  livesSetMaxOpenStreams(maxOpenStreams: number): Promise<ViewerStateSnapshot>;
  /** How many streams another account keeps open; 0 turns it off. */
  livesSetAccount(profileId: string, count: number): Promise<ViewerStateSnapshot>;
  /** Bonuses an account buys by itself with its channel points; an empty list turns it off. */
  livesSetRedeem(accountId: string, platform: LivePlatform, bonuses: LiveBonus[]): Promise<ViewerStateSnapshot>;
  livesSetEnabledGames(gameIds: string[] | null): Promise<ViewerStateSnapshot>;
  livesOpenExternal(channelId: string): Promise<void>;
  checkForUpdates(manual?: boolean): Promise<UpdateSnapshot>;
  installUpdate(): Promise<UpdateSnapshot>;
  openUpdateReleasePage(): Promise<void>;
  installExtensionArchive(): Promise<InstalledExtensionInfo | null>;
  installExtensionFolder(): Promise<InstalledExtensionInfo | null>;
  toggleExtension(slug: string, enabled: boolean): Promise<ViewerStateSnapshot>;
  removeExtension(slug: string): Promise<ViewerStateSnapshot>;
  openExtensionPopup(slug: string, profileId: ProfileId): Promise<void>;
  hunteraToggleEco(profileId: ProfileId, enabled: boolean): Promise<ViewerStateSnapshot>;
  hunteraToggleAllEco(enabled: boolean): Promise<ViewerStateSnapshot>;
  hunteraSelectCharacter(profileId: ProfileId, characterId: string | number): Promise<ViewerStateSnapshot>;
  hunteraReconnectEco(profileId: ProfileId): Promise<ViewerStateSnapshot>;
  hunteraSetAlerts(enabled: boolean): Promise<ViewerStateSnapshot>;
  hunteraUpdateAlertsConfig(
    patch: Partial<HunteraEcoAlertsConfig>,
  ): Promise<ViewerStateSnapshot>;
  hunteraTestDiscordWebhook(
    webhookUrl?: string,
  ): Promise<{ ok: boolean; error?: string }>;
  setTabHidden(tab: OptionalTab, hidden: boolean): Promise<ViewerStateSnapshot>;
  misterfcToggleEco(profileId: ProfileId, enabled: boolean): Promise<ViewerStateSnapshot>;
  misterfcToggleAllEco(enabled: boolean): Promise<ViewerStateSnapshot>;
  misterfcReconnectEco(profileId: ProfileId): Promise<ViewerStateSnapshot>;
  getGameCatalog(): Promise<GameCatalog>;
  timersAdd(input: CreateReminderTimerInput): Promise<ViewerStateSnapshot>;
  timersToggle(id: string): Promise<ViewerStateSnapshot>;
  timersDelete(id: string): Promise<ViewerStateSnapshot>;
  getMetrics(includeDisk?: boolean): Promise<SystemMetricsSnapshot>;
  onMetricsChanged(listener: (metrics: SystemMetricsSnapshot) => void): () => void;
  /** Every hunt the account can enter; the state only carries a summary. */
  getHuntRanking(profileId: ProfileId): Promise<BestHuntReport | null>;
  /** Renames one profile without touching anything else. */
  setProfileLabel(profileId: ProfileId, label: string): Promise<ViewerStateSnapshot>;
  setAccountGoal(gameId: string, profileId: ProfileId, goal: AccountGoal): Promise<ViewerStateSnapshot>;
  setMapTips(gameId: string, profileId: ProfileId, enabled: boolean): Promise<ViewerStateSnapshot>;
  setAutoHunt(gameId: string, profileId: ProfileId, enabled: boolean): Promise<ViewerStateSnapshot>;
  getAutoHuntLog(profileId: ProfileId): Promise<AutoHuntEntry[]>;
  /** Takes the account to a hunt now, through the game's own address shortcut. */
  goToHunt(profileId: ProfileId, slug: string): Promise<ViewerStateSnapshot>;
  /** Null when the text is not a usable https link. */
  inspectGameLink(link: string): Promise<GameLinkInfo | null>;
  setPlayerName(name: string): Promise<ViewerStateSnapshot>;
  setFunAnimations(enabled: boolean): Promise<ViewerStateSnapshot>;
  setKeepAwake(enabled: boolean): Promise<ViewerStateSnapshot>;
  setHubSwitch(name: HubSwitch, enabled: boolean): Promise<ViewerStateSnapshot>;
}

declare global {
  interface Window {
    idleViewer?: IdleViewerApi;
  }
}
