import type { InstalledExtensionInfo } from './extensions';
import type { HunteraEcoAlertsConfig, HunteraEcoSnapshot } from './huntera';
import type { MisterFcEcoSnapshot } from './misterfc';
import type { Happening } from './happenings';
import type { HubAlert } from './hub-alerts';
import type { GoodNewsConfig } from './good-news';
import type { AccountTotals, ProgressHistory } from './history';
import type { PokeIdleViewSnapshot } from './pokeidle';
import type { AutoHuntStatus } from './pokeidle-autohunt';
import type { ValorMarketFilters } from './valor-market';
import type { ValorFixedChoice } from './valor-fixed';
import type { ValorMode } from './valor-cycle';
import type { ValorFuseGoals } from './valoridle-actions';
import type { ValorIdleSnapshot } from './valoridle';
import type { ValorFarmState } from './valoridle-farm';
import type { ValorJobState } from './valoridle-jobs';
import type { ReminderTimer } from './timers';
import type { AppLanguage } from './i18n';
import type { ActiveSection, LivesConfig, LivesSnapshot, OptionalTab } from './lives';
import type { AppLook } from './look';
import type { AppPalette } from './palette';
import type { UpdateSnapshot } from './updater';

export type { AppLanguage };
export type AppTheme = 'dark' | 'light';

/**
 * Local control server for other programs on this PC.
 * 'read' only looks at panels that are already open; 'full' can also open games, click and type.
 */
export const CONTROL_BRIDGE_MODES = ['off', 'read', 'full'] as const;
export type ControlBridgeMode = (typeof CONTROL_BRIDGE_MODES)[number];

export type GameLaunchMode = 'embedded' | 'external';

/** What an account plays for: XP shows levels and map tips, Shiny shows catches. */
export type AccountGoal = 'xp' | 'shiny' | 'outland';
export const ACCOUNT_GOALS: readonly AccountGoal[] = ['xp', 'shiny', 'outland'];

export interface ExternalBrowserLaunchSummary {
  launched: number;
  browserName: string;
  isolated: boolean;
  message: string;
}

export type DefaultProfileId =
  | 'profile-1'
  | 'profile-2'
  | 'profile-3'
  | 'profile-4';

export type ProfileId = DefaultProfileId | (string & {});

export interface ProfileConfig {
  id: ProfileId;
  label: string;
  partition: string;
  chromeProfileHint?: string;
}

export type LayoutMode =
  | 'grid-2x2'
  | 'three-wide'
  | 'three-centered'
  | 'single-full'
  | 'single-quadrant';

export const LAYOUT_MODES: readonly LayoutMode[] = [
  'grid-2x2',
  'three-wide',
  'three-centered',
  'single-full',
  'single-quadrant',
] as const;

export interface GameConfig {
  id: string;
  name: string;
  url: string;
  profileIds: ProfileId[];
  maxProfiles?: number;
  layoutMode: LayoutMode;
  accentColor?: string;
  /** Keep smooth background FPS (e.g. 30 FPS) for physics/canvas games like Farm Ricochet. */
  keepBackgroundFps?: boolean;
  /** 'embedded' runs inside Electron panels; 'external' launches isolated official Chrome/Edge windows. */
  launchMode?: GameLaunchMode;
  /** Automatically load this game in the background when the hub starts. */
  autoOpenOnStart?: boolean;
  /** Zoom chosen for all screens of this game. */
  zoomFactor?: number;
  /** Zoom of individual screens, when it differs from the whole game's. */
  zoomByProfile?: Record<string, number>;
  /** Opened once by accounts that never entered the game, to carry a friend's invite. Empty unless filled in. */
  inviteUrl?: string;
  /** Only accounts that are not 'xp', the default. */
  goalByProfile?: Record<string, AccountGoal>;
  /** Only accounts whose map suggestions were switched off. */
  mapTipsByProfile?: Record<string, boolean>;
  /** Accounts whose map the hub may change by itself; off unless turned on. */
  autoHuntByProfile?: Record<string, boolean>;
  /** ValorIdle accounts whose stage the hub may change by itself; off unless turned on. */
  valorFarmByProfile?: Record<string, boolean>;
  /** ValorIdle: accounts that give nothing in the ALT analysis. */
  valorAltOffByProfile?: Record<string, boolean>;
}

export const HUB_SWITCHES = ['returnToHunt', 'reloadStopped', 'autoSimple', 'valorLight', 'valorStill', 'valorLightNotice', 'firstSteps'] as const;
export type HubSwitch = (typeof HUB_SWITCHES)[number];

export interface AppConfig {
  version: 1;
  activeGameId: string;
  profiles: ProfileConfig[];
  games: GameConfig[];
  globalMuted: boolean;
  /** The player used the sound button, so a new default must not replace the choice. */
  globalMutedChosen?: boolean;
  minimizeToTray?: boolean;
  theme?: AppTheme;
  /** Colors of the dark theme; black unless another was picked. */
  palette?: AppPalette;
  /** Palco unless the other look was picked. */
  look?: AppLook;
  language?: AppLanguage;
  lives?: LivesConfig;
  /** Name shown in the Profile tab; stays on this PC. */
  playerName?: string;
  hunteraAlerts?: HunteraEcoAlertsConfig;
  autoRecoverCrashedTabs?: boolean;
  /** Off unless the user turns it on. */
  controlBridge?: ControlBridgeMode;
  /** Windows notifications (and Discord, when its webhook is on) about the accounts. On unless turned off. */
  hubAlerts?: boolean;
  /** Notifications of good things, each one on unless turned off. */
  goodNews?: GoodNewsConfig;
  /** Reloads by itself a PokeIdle or ValorIdle page that passed HEAVY_PAGE_MB. On unless turned off. */
  reloadHeavy?: boolean;
  launchAtLogin?: boolean;
  launchAtLoginMinimized?: boolean;
  timers?: ReminderTimer[];
  /** Games whose panels are replaced by the all-profiles summary. */
  summaryGameIds?: string[];
  /** Of those, the ones in Ultra Eco: the game also draws and is read less. None unless turned on. */
  ultraGameIds?: string[];
  /** Tabs switched off by the user; a hidden tab keeps nothing running. */
  hiddenTabs?: OptionalTab[];
  /** Short entrance movements on screen; on unless turned off. */
  funAnimations?: boolean;
  /**
   * What the hub does by itself in the games and on screen. On unless turned off, except in a new
   * installation, which starts with all of them written as off.
   */
  returnToHunt?: boolean;
  reloadStopped?: boolean;
  autoSimple?: boolean;
  /** ValorIdle accounts side by side use the game's own economy mode. On unless turned off. */
  valorLight?: boolean;
  /** ValorIdle accounts out of use show a picture taken from time to time. On unless turned off. */
  valorStill?: boolean;
  /** Last choice of what to look for in ValorIdle's Market, for every account. */
  valorMarket?: ValorMarketFilters;
  /** Last choice of up to which rarity to combine in ValorIdle, for every account. */
  valorFuseTo?: ValorFuseGoals;
  /** Heroes of each ValorIdle account that never turn into EXP. */
  valorFixed?: Record<ProfileId, ValorFixedChoice>;
  /** How each ValorIdle account is analyzed; only the ones that left the standard way are here. */
  valorMode?: Record<ProfileId, ValorMode>;
  /** The hub confirms, in the game, the trades between the person's own accounts that they approved. Off for who installs. */
  valorTradeAccept?: boolean;
  /** The home screen tells about it until it is closed. */
  valorLightNotice?: boolean;
  /** Shows the welcome on the home screen; only in a new installation, until it is closed. */
  firstSteps?: boolean;
  /** Windows does not put the PC to sleep while the hub is open; the screen may still turn off. */
  keepAwake?: boolean;
}

export interface PanelRect {
  profileId: ProfileId;
  x: number;
  y: number;
  width: number;
  height: number;
  headerHeight: number;
}

export interface PanelRuntimeState {
  gameId: string;
  profileId: ProfileId;
  title: string;
  url: string;
  isLoading: boolean;
  isCrashed: boolean;
  errorText: string | null;
  isMuted: boolean;
  zoomFactor: number;
  hasPopup: boolean;
  /** When the picture shown in place of the page was taken; absent while the page is live. */
  stillAt?: number;
}

export interface ViewerStateSnapshot {
  config: AppConfig;
  activeSection: ActiveSection;
  activeGameId: string;
  focusedProfileId: ProfileId | null;
  modalOpen: boolean;
  /** "Melhor mapa" is open beside the games. */
  sidePanelOpen: boolean;
  /** True while the all-profiles summary covers the active game's panels. */
  summaryActive: boolean;
  summaryAvailable: boolean;
  panelHeaderHeight: number;
  panelRects: PanelRect[];
  panels: Record<string, PanelRuntimeState>;
  lives: LivesSnapshot;
  update: UpdateSnapshot;
  extensions: InstalledExtensionInfo[];
  hunteraEco: HunteraEcoSnapshot;
  misterfcEco: MisterFcEcoSnapshot;
  pokeIdleSummary: PokeIdleViewSnapshot;
  valorIdle: ValorIdleSnapshot;
  /** By account: Forge and EXP transfer under way, and the automatic farm. */
  valorActions: { jobs: Record<string, ValorJobState>; farm: Record<string, ValorFarmState> };
  /** What needs the player right now. */
  /** A newer version built on this PC is waiting for a restart. */
  newVersionReady: boolean;
  attention: HubAlert[];
  /** Alerts, map moves and stream switches of the last days, newest first. */
  happenings: Happening[];
  /** Defaults this start changed for an existing install (shown once). */
  defaultsNotice: { lives: boolean; sound: boolean } | null;
  /** Auto XP of each PokeIdle account: on or off, and why it is not moving. */
  autoHunt: Record<string, AutoHuntStatus>;
  /** Recent days only. */
  history: ProgressHistory;
  /** Sums per account, keyed like `history`. */
  totals: Record<string, AccountTotals>;
  timers: ReminderTimer[];
}
