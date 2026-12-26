import type { GoodNewsConfig, GoodNewsKind } from '../shared/good-news.js';
import type { DetectedBrowserProfile } from '../shared/external-browser.js';
import type { HunteraEcoProfileSnapshot } from '../shared/huntera.js';
import type { MisterFcEcoProfileSnapshot } from '../shared/misterfc.js';
import type { IdleViewerApi } from '../shared/ipc.js';
import type {
  LiveLayoutMode,
  LivePanelRect,
  LivePlatform,
  LivesSnapshot,
  OptionalTab,
} from '../shared/lives.js';
import type { EntityMetrics, SystemMetricsSnapshot } from '../shared/metrics.js';
import type { AppLook } from '../shared/look.js';
import type { AppPalette } from '../shared/palette.js';
import type { UpdateSnapshot } from '../shared/updater.js';
import type {
  AppLanguage,
  ControlBridgeMode,
  GameConfig,
  GameLaunchMode,
  LayoutMode,
  PanelRect,
  PanelRuntimeState,
  ProfileConfig,
  ProfileId,
  ViewerStateSnapshot,
} from '../shared/types.js';
import { CatalogView } from './catalog-view.js';
import { describeAccount } from './account-line.js';
import { PanelStills } from './panel-stills.js';
import { SimpleView } from './simple-view.js';
import { ecoLevelOf, hasEcoLevels, sharedEcoLevel } from './economy.js';
import { EconomyPanel } from './economy-panel.js';
import { confirmRenamed, openRenameField } from './profile-rename.js';
import { autoXpAccounts, BestMapWindow } from './best-map-window.js';
import { VALOR_TOOLS, VALOR_TOOL_ICONS, valorToolName, ValorToolsWindow } from './valor-tools-window.js';
import { AddGameWindow } from './add-game-window.js';
import { HomeView } from './home-view.js';
import { livesPageShown, LivesView } from './lives-view.js';
import { ProfileView } from './profile-view.js';
import { getEcoTranslations } from './eco-i18n.js';
import {
  buildHunteraPanel,
  buildMisterFcPanel,
  buildProfileSummary,
  formatCompactNumber,
  formatDuration,
  hunteraLiveTotals,
  profileLabel,
  type EcoViewContext,
} from './eco-views.js';
import {
  applyStaticTranslations,
  getTranslations,
  type RendererTranslations,
} from './i18n.js';
import { icon, type IconName } from './icons.js';
import { L, setMessageLanguage, StaticTexts } from './messages.js';

function isHunteraGame(game: { id: string; url: string } | undefined | null): boolean {
  if (!game) return false;
  if (game.id === 'huntera') return true;
  try {
    const host = new URL(game.url).hostname.toLowerCase();
    return host === 'huntera.com.br' || host.endsWith('.huntera.com.br');
  } catch {
    return false;
  }
}

function isMisterFcGame(game: { id: string; url: string } | undefined | null): boolean {
  if (!game) return false;
  if (game.id === 'misterfc') return true;
  try {
    const host = new URL(game.url).hostname.toLowerCase();
    return host === 'misterfc.io' || host.endsWith('.misterfc.io');
  } catch {
    return false;
  }
}

/** Narrower than this, the column of the Palco look would leave too little for the cards. */
const STAGE_MIN = 1100;
const STAGE_WITH_PANEL_MIN = 1560;

const GAME_BADGE_LABELS: Record<string, string> = {
  pokeidle: 'PokeIdle',
  farmricochet: 'Farm',
  uoidle: 'UOIdle',
  pokeafk: 'PokeAFK',
  pokehunt: 'PokeHunt',
  pokeaway: 'Poke Away',
  misterfc: 'MisterFC',
  mineidle: 'MineIdle',
  valoridle: 'ValorIdle',
  huntera: 'Huntera',
  manual: 'Manual',
};

const GAME_BADGE_COLORS: Record<string, string> = {
  pokeidle: '#ef4444',
  farmricochet: '#10b981',
  uoidle: '#f59e0b',
  pokeafk: '#3b82f6',
  pokehunt: '#a855f7',
  pokeaway: '#06b6d4',
  misterfc: '#22c55e',
  mineidle: '#f97316',
  valoridle: '#f43f5e',
  huntera: '#eab308',
};

function createGameBadgePill(gid: string): HTMLSpanElement {
  const pill = document.createElement('span');
  pill.className = 'live-game-pill';
  const color = GAME_BADGE_COLORS[gid];
  if (color) {
    pill.style.setProperty('--game-pill-color', color);
    const dot = document.createElement('span');
    dot.className = 'live-game-pill-dot';
    pill.appendChild(dot);
  }
  const text = document.createElement('span');
  text.textContent = GAME_BADGE_LABELS[gid] ?? gid;
  pill.appendChild(text);
  return pill;
}

const ZOOM_MIN = 0.5;
const ZOOM_MAX = 2.0;
const ZOOM_STEP = 0.1;

const SETTINGS_TABS = ['look', 'auto', 'alerts', 'system', 'games', 'profiles', 'extensions'] as const;
type SettingsTab = (typeof SETTINGS_TABS)[number];

interface GameDraft {
  id: string | null;
  name: string;
  url: string;
  accentColor: string;
  layoutMode: LayoutMode;
  launchMode: GameLaunchMode;
  profileIds: ProfileId[];
  maxProfiles?: number;
  autoOpenOnStart: boolean;
}

function getRequiredElement<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(L`Elemento obrigatório não encontrado: #${id}`);
  }
  return el as T;
}

function getAllowedLayoutsForCount(count: number): LayoutMode[] {
  if (count <= 1) {
    return ['single-full', 'single-quadrant'];
  }
  if (count === 3) {
    return ['three-wide', 'three-centered', 'grid-2x2'];
  }
  return ['grid-2x2'];
}

function getDefaultLayoutForCount(count: number): LayoutMode {
  if (count <= 1) {
    return 'single-full';
  }
  if (count === 3) {
    return 'three-wide';
  }
  return 'grid-2x2';
}

function clampZoom(zoom: number): number {
  const clamped = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom));
  return Math.round(clamped * 100) / 100;
}

function formatZoomPercent(zoom: number): string {
  return `${Math.round(zoom * 100)}%`;
}

function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${Math.round(mb)} MB`;
  const gb = mb / 1024;
  return gb >= 100 ? `${Math.round(gb)} GB` : `${oneDecimal(gb)} GB`;
}

/** "3,6" in Portuguese and Spanish, "3.6" in English. */
function oneDecimal(value: number): string {
  return value.toLocaleString(document.documentElement.lang || 'pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

function formatCpuCompact(cpuPercent: number): string {
  if (!Number.isFinite(cpuPercent) || cpuPercent <= 0) return '0%';
  if (cpuPercent < 10) return `${oneDecimal(cpuPercent)}%`;
  return `${Math.round(cpuPercent)}%`;
}

function isValidHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function slugifyGameId(name: string, existingIds: Set<string>): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'custom-game';

  if (!existingIds.has(base)) {
    return base;
  }

  let suffix = 2;
  while (existingIds.has(`${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

function findActiveGame(state: ViewerStateSnapshot): GameConfig | undefined {
  return (
    state.config.games.find((game) => game.id === state.activeGameId) ??
    state.config.games[0]
  );
}

function findPanelState(
  state: ViewerStateSnapshot,
  gameId: string,
  profileId: ProfileId,
): PanelRuntimeState | undefined {
  const candidates = [
    state.panels[`${gameId}:${profileId}`],
    state.panels[`${gameId}::${profileId}`],
    state.panels[profileId],
  ];
  for (const candidate of candidates) {
    if (candidate && candidate.gameId === gameId && candidate.profileId === profileId) {
      return candidate;
    }
  }
  return Object.values(state.panels).find(
    (panel) => panel.gameId === gameId && panel.profileId === profileId,
  );
}

function getActiveGameZoom(state: ViewerStateSnapshot, gameId: string): number {
  const zoomValues: number[] = [];
  for (const rect of state.panelRects) {
    const panel = findPanelState(state, gameId, rect.profileId);
    if (panel && Number.isFinite(panel.zoomFactor)) {
      zoomValues.push(panel.zoomFactor);
    }
  }
  if (zoomValues.length === 0) {
    return 1;
  }
  const avg = zoomValues.reduce((sum, z) => sum + z, 0) / zoomValues.length;
  return clampZoom(avg);
}

function createPanelButton(
  label: string | SVGSVGElement,
  title: string,
  extraClass: string | null,
  onClick: () => void,
): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = extraClass ? `panel-btn ${extraClass}` : 'panel-btn';
  button.title = title;
  button.append(label);
  if (typeof label !== 'string') button.setAttribute('aria-label', title);
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick();
  });
  return button;
}

/** What the hub wrote for the user; Electron puts the channel name in front of it. */
function errorText(error: unknown, fallback: string): string {
  const text = error instanceof Error ? error.message.trim().replace(/^Error invoking remote method '[^']*':\s*(?:\w*Error:\s*)?/, '') : '';
  return text || fallback;
}

class IdleViewerController {
  private drawGoodNews(config: GoodNewsConfig | undefined): void {
    for (const [kind, inputs] of this.goodNewsSwitches) for (const input of inputs) input.checked = config?.[kind] !== false;
  }

  /** The memory guard now also looks after ValorIdle; index.html still has the PokeIdle-only text. */
  private labelReloadHeavy(): void {
    const text = this.toggleReloadHeavy.closest('label')?.querySelector('.set-text');
    const title = text?.querySelector('strong');
    const note = text?.querySelector('small');
    if (title) title.textContent = L`Recarregar o PokeIdle e o ValorIdle quando pesarem`;
    if (note) {
      note.textContent = L`Aberta por horas, a página do jogo passa de 2 GB de memória. O hub recarrega uma conta por vez, no máximo a cada 30 minutos. No PokeIdle a caça segue no servidor; no ValorIdle só logo depois de o jogo salvar, fora de luta e sem ninguém mexendo.`;
    }
  }

  private readonly api: IdleViewerApi;
  private state: ViewerStateSnapshot | null = null;
  private activeModalTab: SettingsTab = 'look';
  private extensionsSignature = '';
  private draggedGameId: string | null = null;
  private readonly catalogView: CatalogView;
  private readonly homeView: HomeView;
  private readonly profileView: ProfileView;
  private readonly livesView: LivesView;
  private readonly addGameWindow: AddGameWindow;
  /** Kept mounted across updates so the simple mode only changes what changed. */
  private simpleView: SimpleView | null = null;
  private panelHeadersSignature = '';
  private readonly bestMap: BestMapWindow;
  private readonly valorTools: ValorToolsWindow;
  private readonly valorToolBtns = VALOR_TOOLS.map((tool) => ({ tool, btn: document.createElement('button') }));
  private readonly btnAutoXp = document.createElement('button');
  private readonly btnBestMap = document.createElement('button');
  private gameTabsSignature = '';
  private readonly btnHomeTab = getRequiredElement<HTMLElement>('btn-home-tab');
  private readonly btnProfileTab = getRequiredElement<HTMLElement>('btn-profile-tab');
  private readonly toggleReloadHeavy = getRequiredElement<HTMLInputElement>('toggle-reload-heavy');
  private readonly toggleHubAlerts = getRequiredElement<HTMLInputElement>('toggle-hub-alerts');
  /** Captured before anything renders, while the document still holds its Portuguese source. */
  private readonly staticTexts = new StaticTexts(document.body);
  private gameDraft: GameDraft | null = null;
  private profileDrafts: ProfileConfig[] = [];
  private detectedBrowserProfiles: DetectedBrowserProfile[] = [];
  private toastEl: HTMLElement | null = null;
  private toastTimer: number | null = null;
  private timerClock: number | null = null;
  private defaultsNoticeShown = false;
  private defaultsNoticeWaiting = false;

  private readonly btnLivesTab = getRequiredElement<HTMLElement>('btn-lives-tab');
  private readonly btnCatalogTab = getRequiredElement<HTMLElement>('btn-catalog-tab');
  private readonly btnHideLives = getRequiredElement<HTMLButtonElement>('btn-hide-lives');
  private readonly btnHideCatalog = getRequiredElement<HTMLButtonElement>('btn-hide-catalog');
  private readonly toggleShowLives = getRequiredElement<HTMLInputElement>('toggle-show-lives');
  private readonly toggleShowCatalog = getRequiredElement<HTMLInputElement>('toggle-show-catalog');
  private confirmHideLivesUntil = 0;
  private readonly livesTabBadgeEl = getRequiredElement<HTMLElement>('lives-tab-badge');
  private readonly gameTabsEl = getRequiredElement<HTMLElement>('game-tabs');
  private readonly profileTogglesEl = getRequiredElement<HTMLElement>('profile-toggles');
  private readonly btnGameLoadLives = getRequiredElement<HTMLButtonElement>('btn-game-load-lives');
  private readonly gameLoadLivesLabelEl = getRequiredElement<HTMLElement>('game-load-lives-label');
  private readonly btnExitFocus = getRequiredElement<HTMLButtonElement>('btn-exit-focus');
  private readonly dividerGamesActionsEl = getRequiredElement<HTMLElement>('divider-games-actions');
  private readonly dividerGameLivesEl = getRequiredElement<HTMLElement>('divider-game-lives');
  private readonly bottomToastSlotEl = getRequiredElement<HTMLElement>('bottom-toast-slot');
  private readonly btnLayout = getRequiredElement<HTMLButtonElement>('btn-layout');
  private readonly layoutLabelEl = getRequiredElement<HTMLElement>('layout-label');
  private readonly btnReloadAll = getRequiredElement<HTMLButtonElement>('btn-reload-all');
  private readonly btnResourceMonitor = getRequiredElement<HTMLButtonElement>('btn-resource-monitor');
  private readonly metricsRamDotEl = getRequiredElement<HTMLElement>('metrics-ram-dot');
  private readonly metricsRamTextEl = getRequiredElement<HTMLElement>('metrics-ram-text');
  private readonly metricsModalEl = getRequiredElement<HTMLElement>('metrics-modal');
  private readonly metricsModalBackdropEl = getRequiredElement<HTMLElement>('metrics-modal-backdrop');
  private readonly metricsModalTitleEl = getRequiredElement<HTMLElement>('metrics-modal-title');
  private readonly metricsModalSubtitleEl = getRequiredElement<HTMLElement>('metrics-modal-subtitle');
  private readonly metricsModalSummaryEl = getRequiredElement<HTMLElement>('metrics-modal-summary');
  private readonly metricsModalByTabHeadingEl = getRequiredElement<HTMLElement>('metrics-modal-bytab-heading');
  private readonly metricsModalTabsListEl = getRequiredElement<HTMLElement>('metrics-modal-tabs-list');
  private readonly btnMetricsModalClose = getRequiredElement<HTMLButtonElement>('btn-metrics-modal-close');
  private readonly btnMetricsModalRefresh = getRequiredElement<HTMLButtonElement>('btn-metrics-modal-refresh');
  private readonly btnMetricsModalClearCache = getRequiredElement<HTMLButtonElement>('btn-metrics-modal-clear-cache');
  private readonly btnMetricsModalDone = getRequiredElement<HTMLButtonElement>('btn-metrics-modal-done');
  private metricsModalOpen = false;
  private lastMetrics: SystemMetricsSnapshot | null = null;
  private readonly btnHideTray = getRequiredElement<HTMLButtonElement>('btn-hide-tray');
  private readonly btnZoomOut = getRequiredElement<HTMLButtonElement>('btn-zoom-out');
  private readonly zoomLabelEl = getRequiredElement<HTMLButtonElement>('zoom-label');
  private readonly btnZoomIn = getRequiredElement<HTMLButtonElement>('btn-zoom-in');
  private readonly btnGlobalMute = getRequiredElement<HTMLButtonElement>('btn-global-mute');
  private readonly globalMuteIconEl = getRequiredElement<HTMLElement>('global-mute-icon');
  private readonly globalMuteLabelEl = getRequiredElement<HTMLElement>('global-mute-label');
  private readonly btnNewVersion = getRequiredElement<HTMLButtonElement>('btn-new-version');
  private readonly btnTopUpdate = getRequiredElement<HTMLButtonElement>('btn-top-update');
  private readonly topUpdateLabelEl = getRequiredElement<HTMLElement>('top-update-label');
  private readonly btnUpdateApp = getRequiredElement<HTMLButtonElement>('btn-update-app');
  private readonly updateAppLabelEl = getRequiredElement<HTMLElement>('update-app-label');
  private lastNotifiedUpdateVersion: string | null = null;
  private lastAppliedLang: AppLanguage | null = null;
  private pendingDeleteGame: GameConfig | null = null;
  private readonly modalLangSwitcherEl = getRequiredElement<HTMLElement>('modal-lang-switcher');
  private readonly confirmDeleteModalEl = getRequiredElement<HTMLElement>('confirm-delete-modal');
  private readonly confirmDeleteBackdropEl = getRequiredElement<HTMLElement>('confirm-delete-backdrop');
  private readonly confirmDeleteTitleEl = getRequiredElement<HTMLElement>('confirm-delete-title');
  private readonly confirmDeleteMessageEl = getRequiredElement<HTMLElement>('confirm-delete-message');
  private readonly confirmDeleteClearCheckbox = getRequiredElement<HTMLInputElement>('confirm-delete-clear-data');
  private readonly confirmDeleteClearLabelEl = getRequiredElement<HTMLElement>('confirm-delete-clear-label');
  private readonly btnConfirmDeleteClose = getRequiredElement<HTMLButtonElement>('btn-confirm-delete-close');
  private readonly btnConfirmDeleteCancel = getRequiredElement<HTMLButtonElement>('btn-confirm-delete-cancel');
  private readonly btnConfirmDeleteOk = getRequiredElement<HTMLButtonElement>('btn-confirm-delete-ok');
  private readonly btnHunteraEcoAll = getRequiredElement<HTMLButtonElement>('btn-huntera-eco-all');
  private readonly btnGameSummary = getRequiredElement<HTMLButtonElement>('btn-game-summary');
  private readonly hunteraEcoAllLabelEl = getRequiredElement<HTMLElement>('huntera-eco-all-label');
  private readonly btnHunteraAlertsCfg = getRequiredElement<HTMLButtonElement>('btn-huntera-alerts-cfg');
  private readonly btnGlobalAlerts = getRequiredElement<HTMLButtonElement>('btn-global-alerts');
  private readonly goodNewsBox = getRequiredElement<HTMLElement>('ha-good');
  private readonly goodNewsSwitches = new Map<GoodNewsKind, HTMLInputElement[]>();
  private readonly goodNewsSettings = getRequiredElement<HTMLElement>('set-good-news');
  private readonly hunteraAlertsCfgLabelEl = getRequiredElement<HTMLElement>('huntera-alerts-cfg-label');
  private readonly hunteraMultiSummaryEl = getRequiredElement<HTMLElement>('huntera-multi-summary');
  private readonly hunteraAlertsModalEl = getRequiredElement<HTMLElement>('huntera-alerts-modal');
  private readonly hunteraAlertsBackdropEl = getRequiredElement<HTMLElement>('huntera-alerts-backdrop');
  private readonly btnHunteraAlertsClose = getRequiredElement<HTMLButtonElement>('btn-huntera-alerts-close');
  private readonly hunteraAlertsFormEl = getRequiredElement<HTMLFormElement>('huntera-alerts-form');
  private readonly haEnabledInput = getRequiredElement<HTMLInputElement>('ha-enabled');
  private readonly haLevelUpInput = getRequiredElement<HTMLInputElement>('ha-levelup');
  private readonly haStaminaInput = getRequiredElement<HTMLInputElement>('ha-stamina');
  private readonly haPreyInput = getRequiredElement<HTMLInputElement>('ha-prey');
  private readonly haImbInput = getRequiredElement<HTMLInputElement>('ha-imb');
  private readonly haSupplyInput = getRequiredElement<HTMLInputElement>('ha-supply');
  private readonly haRareInput = getRequiredElement<HTMLInputElement>('ha-rare');
  private readonly haDiscordEnabledInput = getRequiredElement<HTMLInputElement>('ha-discord-enabled');
  private readonly haDiscordUrlInput = getRequiredElement<HTMLInputElement>('ha-discord-url');
  private readonly haDiscordDigestSelect = getRequiredElement<HTMLSelectElement>('ha-discord-digest');
  private readonly haDiscordCrashInput = getRequiredElement<HTMLInputElement>('ha-discord-crash');
  private readonly haDiscordGameNotifInput = getRequiredElement<HTMLInputElement>('ha-discord-game-notif');
  private readonly btnHaDiscordToggleVis = getRequiredElement<HTMLButtonElement>('btn-ha-discord-toggle-vis');
  private readonly btnHaDiscordTest = getRequiredElement<HTMLButtonElement>('btn-ha-discord-test');
  private readonly haFormErrorEl = getRequiredElement<HTMLElement>('ha-form-error');
  private readonly btnHaCancel = getRequiredElement<HTMLButtonElement>('btn-ha-cancel');
  private hunteraAlertsModalOpen = false;
  private readonly btnTimers = getRequiredElement<HTMLButtonElement>('btn-timers');
  private readonly timersBtnLabelEl = getRequiredElement<HTMLElement>('timers-btn-label');
  private readonly timersModalEl = getRequiredElement<HTMLElement>('timers-modal');
  private readonly timersModalBackdropEl = getRequiredElement<HTMLElement>('timers-modal-backdrop');
  private readonly btnTimersModalClose = getRequiredElement<HTMLButtonElement>('btn-timers-modal-close');
  private readonly timersAddFormEl = getRequiredElement<HTMLFormElement>('timers-add-form');
  private readonly timerLabelInput = getRequiredElement<HTMLInputElement>('timer-label-input');
  private readonly timerGameSelect = getRequiredElement<HTMLSelectElement>('timer-game-select');
  private readonly timerMinutesInput = getRequiredElement<HTMLInputElement>('timer-minutes-input');
  private readonly timersPresetBtnsEl = getRequiredElement<HTMLElement>('timers-preset-btns');
  private readonly timerRecurringInput = getRequiredElement<HTMLInputElement>('timer-recurring-input');
  private readonly timerDiscordInput = getRequiredElement<HTMLInputElement>('timer-discord-input');
  private readonly timersListEl = getRequiredElement<HTMLElement>('timers-list');
  private timersModalOpen = false;
  private readonly btnThemeToggle = getRequiredElement<HTMLButtonElement>('btn-theme-toggle');
  private readonly themeToggleIconEl = getRequiredElement<HTMLElement>('theme-toggle-icon');
  private readonly btnSettings = getRequiredElement<HTMLButtonElement>('btn-settings');
  private readonly panelLayerEl = getRequiredElement<HTMLElement>('panel-headers-layer');
  private readonly externalGamePanelEl = getRequiredElement<HTMLElement>('external-game-panel');
  private readonly externalGameNameEl = getRequiredElement<HTMLElement>('external-game-name');
  private readonly externalGameUrlEl = getRequiredElement<HTMLElement>('external-game-url');
  private readonly externalGameDescEl = getRequiredElement<HTMLElement>('external-game-desc');
  private readonly btnExternalLaunchGrid = getRequiredElement<HTMLButtonElement>('btn-external-launch-grid');
  private readonly btnExternalLaunchNormal = getRequiredElement<HTMLButtonElement>('btn-external-launch-normal');
  private readonly btnExternalConfigProfiles = getRequiredElement<HTMLButtonElement>('btn-external-config-profiles');
  private readonly externalGameProfilesEl = getRequiredElement<HTMLElement>('external-game-profiles');
  private readonly btnExternalSwitchEmbedded = getRequiredElement<HTMLButtonElement>('btn-external-switch-embedded');
  private readonly zoomGroupEl = this.btnZoomOut.parentElement as HTMLElement;

  private readonly livesToolbarEl = getRequiredElement<HTMLElement>('lives-toolbar');
  private readonly btnLivesChannels = getRequiredElement<HTMLButtonElement>('btn-lives-channels');
  private readonly livesModeButtons = document.querySelectorAll<HTMLButtonElement>('#lives-toolbar [data-live-mode]');
  private readonly btnLivesMuteAll = getRequiredElement<HTMLButtonElement>('btn-lives-mute-all');
  private readonly btnLivesCloseAll = getRequiredElement<HTMLButtonElement>('btn-lives-close-all');
  private isLoadingOnlineLives = false;
  private lastSeenLiveNotificationId = 0;
  private lastRenderedGameId: string | null = null;

  private readonly modalEl = getRequiredElement<HTMLElement>('settings-modal');
  private readonly stills: PanelStills;
  private readonly behindModalEls = document.querySelectorAll<HTMLElement>('#top-bar, #panel-stills-layer, #panel-headers-layer, #bottom-bar > .bar-group');
  private readonly modalBackdropEl = getRequiredElement<HTMLElement>('modal-backdrop');
  private readonly modalAppVersionEl = getRequiredElement<HTMLElement>('modal-app-version');
  private readonly btnCheckUpdates = getRequiredElement<HTMLButtonElement>('btn-check-updates');
  private readonly btnModalClose = getRequiredElement<HTMLButtonElement>('btn-modal-close');
  private readonly modalTabs = SETTINGS_TABS.map((id) => ({
    id,
    tab: getRequiredElement<HTMLButtonElement>(`modal-tab-${id}`),
    panel: getRequiredElement<HTMLElement>(`tab-${id}`),
  }));
  private readonly appColorInputs = [...document.querySelectorAll<HTMLInputElement>('input[name="app-color"]')];
  private readonly appLookInputs = [...document.querySelectorAll<HTMLInputElement>('input[name="app-look"]')];
  private readonly toggleMotion = getRequiredElement<HTMLInputElement>('toggle-motion');
  private readonly toggleKeepAwake = getRequiredElement<HTMLInputElement>('toggle-keep-awake');
  private readonly hubSwitches = {
    returnToHunt: getRequiredElement<HTMLInputElement>('toggle-return-hunt'),
    reloadStopped: getRequiredElement<HTMLInputElement>('toggle-reload-stopped'),
    autoSimple: getRequiredElement<HTMLInputElement>('toggle-auto-simple'),
    valorLight: getRequiredElement<HTMLInputElement>('toggle-valor-light'),
    valorStill: getRequiredElement<HTMLInputElement>('toggle-valor-still'),
  };
  private readonly toggleMinimizeTray = getRequiredElement<HTMLInputElement>('toggle-minimize-tray');
  private readonly toggleLaunchLogin = getRequiredElement<HTMLInputElement>('toggle-launch-login');
  private readonly selectControlBridge = getRequiredElement<HTMLSelectElement>('select-control-bridge');
  private readonly toggleAutoRecover = getRequiredElement<HTMLInputElement>('toggle-auto-recover');
  private readonly btnExtInstallArchive = getRequiredElement<HTMLButtonElement>('btn-ext-install-archive');
  private readonly btnExtInstallFolder = getRequiredElement<HTMLButtonElement>('btn-ext-install-folder');
  private readonly extensionsListEl = getRequiredElement<HTMLElement>('extensions-list');

  private readonly gamesListEl = getRequiredElement<HTMLElement>('games-list');
  private readonly btnAddGame = getRequiredElement<HTMLButtonElement>('btn-add-game');
  private readonly gameEditorForm = getRequiredElement<HTMLFormElement>('game-editor-form');
  private readonly gameNameInput = getRequiredElement<HTMLInputElement>('game-name-input');
  private readonly gameColorInput = getRequiredElement<HTMLInputElement>('game-color-input');
  private readonly gameColorHexEl = getRequiredElement<HTMLElement>('game-color-hex');
  private readonly gameUrlInput = getRequiredElement<HTMLInputElement>('game-url-input');
  private readonly gameInviteInput = getRequiredElement<HTMLInputElement>('game-invite-input');
  private readonly gameLayoutSelect = getRequiredElement<HTMLSelectElement>('game-layout-select');
  private readonly gameLaunchModeSelect = getRequiredElement<HTMLSelectElement>('game-launch-mode-select');
  private readonly gameAutoOpenInput = getRequiredElement<HTMLInputElement>('game-auto-open-input');
  private readonly gameMaxProfilesWarningEl = getRequiredElement<HTMLElement>(
    'game-max-profiles-warning',
  );
  private readonly gameProfilesCheckboxesEl = getRequiredElement<HTMLElement>(
    'game-profiles-checkboxes',
  );
  private readonly gameFormErrorEl = getRequiredElement<HTMLElement>('game-form-error');
  private readonly btnDeleteGame = getRequiredElement<HTMLButtonElement>('btn-delete-game');
  private readonly btnCancelGames = getRequiredElement<HTMLButtonElement>('btn-cancel-games');

  private readonly profilesEditorForm = getRequiredElement<HTMLFormElement>('profiles-editor-form');
  private readonly profilesListEl = getRequiredElement<HTMLElement>('profiles-list');
  private readonly btnAddProfile = getRequiredElement<HTMLButtonElement>('btn-add-profile');
  private readonly btnExportConfig = getRequiredElement<HTMLButtonElement>('btn-export-config');
  private readonly btnImportConfig = getRequiredElement<HTMLButtonElement>('btn-import-config');
  private readonly profilesFormErrorEl = getRequiredElement<HTMLElement>('profiles-form-error');
  private readonly btnCancelProfiles = getRequiredElement<HTMLButtonElement>('btn-cancel-profiles');

  constructor(api: IdleViewerApi) {
    this.api = api;
    this.stills = new PanelStills(getRequiredElement('panel-stills-layer'), api, (action) => this.runAction(action));
    this.catalogView = new CatalogView(
      getRequiredElement('catalog-view'),
      this.btnCatalogTab,
      api,
      (action) => this.runAction(action),
      (message, kind) => this.showToast(message, kind),
    );
    this.homeView = new HomeView(getRequiredElement('home-view'), this.btnHomeTab, api, (action) =>
      this.runAction(action),
    );
    this.profileView = new ProfileView(getRequiredElement('profile-view'), this.btnProfileTab, api, (action) => this.runAction(action));
    this.livesView = new LivesView(getRequiredElement('lives-view'), {
      api,
      run: (action, errorMessage) => this.runAction(action, errorMessage),
      loadOnline: () => this.loadOnlineLives(),
      metricsPill: (id, name) => this.createPanelMetricsPill(name, this.lastMetrics?.byLive[id], 'data-live-metrics', id),
    });
    this.addGameWindow = new AddGameWindow(api, (action) => this.runAction(action), slugifyGameId);
    getRequiredElement('btn-add-by-link').addEventListener('click', () => {
      if (this.state) this.runAction(this.addGameWindow.show(this.state));
    });
    this.bestMap = new BestMapWindow(api, (action) => this.runAction(action));
    this.valorTools = new ValorToolsWindow(api, (action) => this.runAction(action));
    this.mountPokeIdleButtons();
    this.mountValorButtons();
    for (const [el, name] of [[this.btnHomeTab, 'home'], [this.btnProfileTab, 'person'], [this.btnCatalogTab, 'grid'], [this.btnLivesTab, 'live'], [getRequiredElement('btn-add-by-link'), 'plus'], [this.btnSettings, 'gear']] as const) {
      const tile = document.createElement('span');
      tile.className = 'nav-icon';
      tile.append(icon(name));
      el.prepend(tile);
    }
    window.addEventListener('resize', () => {
      if (this.state) this.arrangeLook(this.state, findActiveGame(this.state));
    });
    this.bindEvents();
  }

  /** "Melhor mapa" in the sidebar and "Auto XP" first at the left of the bottom bar, only for PokeIdle. */
  private mountPokeIdleButtons(): void {
    this.btnAutoXp.type = this.btnBestMap.type = 'button';
    this.btnAutoXp.id = 'btn-auto-xp';
    this.btnAutoXp.className = 'ctrl-btn ctrl-btn--flat hidden';
    this.btnBestMap.id = 'btn-best-map';
    this.btnBestMap.className = 'game-tab hidden';
    this.gameToolsEl.append(this.btnBestMap);
    this.btnBestMap.addEventListener('click', () => {
      const state = this.state;
      if (!state) return;
      if (state.activeSection !== 'games' || state.activeGameId !== 'pokeidle') {
        // The panel sits beside the game, so the game comes first.
        this.runAction(this.api.switchGame('pokeidle').then((next) => this.bestMap.show(next, next.focusedProfileId)));
      } else if (this.bestMap.isOpen) {
        this.bestMap.close();
      } else {
        this.runAction(this.bestMap.show(state, state.focusedProfileId));
      }
    });
    this.btnAutoXp.addEventListener('click', () => {
      const state = this.state;
      const game = state?.config.games.find((g) => g.id === 'pokeidle');
      if (!state || !game) return;
      const focused = state.focusedProfileId;
      // With one account on screen the button switches it; with the grid it opens the window.
      if (focused && game.profileIds.includes(focused)) {
        this.runAction(this.api.setAutoHunt(game.id, focused, game.autoHuntByProfile?.[focused] !== true));
      } else {
        this.runAction(this.bestMap.show(state, null));
      }
    });
    this.arrangeBottomBar();
  }

  /** ValorIdle's tools in the sidebar; they open one at a time in the panel beside the game. */
  private mountValorButtons(): void {
    for (const { tool, btn } of this.valorToolBtns) {
      btn.type = 'button';
      btn.className = 'game-tab hidden';
      btn.addEventListener('click', () => {
        if (!this.state) return;
        if (this.valorTools.isShowing(tool)) this.valorTools.close();
        else this.runAction(this.valorTools.show(this.state, tool));
        this.renderGameTools(this.state);
      });
      this.gameToolsEl.append(btn);
    }
  }

  // Kept here because they move: while the numbers are not mounted, the document does not have them.
  private readonly gameToolsEl = getRequiredElement<HTMLElement>('game-tools');
  private readonly gameToolsTitleEl = getRequiredElement<HTMLElement>('game-tools-title');
  private readonly stageHeadEl = getRequiredElement<HTMLElement>('stage-head');
  private readonly railToolsEl = getRequiredElement<HTMLElement>('rail-tools');

  /**
   * Chooses between the thin menu and the wide column of the Palco look. The column only appears when no
   * game page or stream is drawn: those are placed from the thin menu, whatever the look.
   */
  private arrangeLook(state: ViewerStateSnapshot, activeGame: GameConfig | undefined): void {
    const look = state.config.look ?? 'palco';
    const games = state.activeSection === 'games';
    const eco = games && this.showsNumbers(state, activeGame);
    const free = games ? eco || activeGame?.launchMode === 'external' : state.activeSection !== 'lives' || (livesPageShown(state) && state.lives.panelRects.length === 0);
    const stage = look === 'palco' && free && window.innerWidth >= (state.sidePanelOpen ? STAGE_WITH_PANEL_MIN : STAGE_MIN);
    const { body } = document;
    document.documentElement.dataset.look = look;
    body.classList.toggle('stage', stage);
    body.classList.toggle('is-eco', eco);
    body.dataset.game = activeGame?.id ?? '';
    body.style.setProperty('--game-own', activeGame?.accentColor ?? 'var(--accent)');
    const art = activeGame && /^[a-z0-9]+$/.test(activeGame.id) ? `url("./covers/${activeGame.id}.webp")` : 'none';
    if (body.dataset.art !== art) {
      body.dataset.art = art;
      body.style.setProperty('--game-art', art);
    }
    const view = eco ? this.ensureSimpleView() : null;
    this.moveKeepingFocus(this.gameToolsEl, view?.toolSlot ?? this.railToolsEl);
    if (this.viewSegEl) {
      if (view) this.moveKeepingFocus(this.viewSegEl, view.levelSlot);
      else if (this.viewSegEl.parentElement !== this.btnAutoXp.parentElement) this.keepFocus(this.viewSegEl, (el) => this.btnAutoXp.after(el));
    }
    view?.placeHead(stage ? this.stageHeadEl : null);
    // Another screen: the column goes back to the name of the hub.
    if (!view) this.simpleView?.placeHead(null);
  }

  private keepFocus(el: HTMLElement, move: (el: HTMLElement) => void): void {
    const focused = el.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
    move(el);
    focused?.focus({ preventScroll: true });
  }

  private moveKeepingFocus(el: HTMLElement, parent: HTMLElement): void {
    if (el.parentElement !== parent) this.keepFocus(el, () => parent.append(el));
  }

  private showsNumbers(state: ViewerStateSnapshot, game: GameConfig | undefined): boolean {
    return Boolean(game && state.summaryActive && (game.id === 'pokeidle' || game.id === 'valoridle') && state.panelRects.length > 0);
  }

  /** A tool's row: its icon in a tile, then the name. */
  private labelTool(btn: HTMLButtonElement, name: IconName, text: string): void {
    const label = btn.querySelector('.game-tool-name');
    if (label) {
      if (label.textContent !== text) label.textContent = text;
      return;
    }
    const tile = document.createElement('span');
    tile.className = 'game-tool-icon';
    tile.append(icon(name));
    const span = document.createElement('span');
    span.className = 'game-tool-name';
    span.textContent = text;
    btn.replaceChildren(tile, span);
  }

  /** The sidebar shows only the tools of the game on screen. */
  private renderGameTools(state: ViewerStateSnapshot): void {
    const game = state.activeSection === 'games' ? findActiveGame(state) : undefined;
    const poke = game?.id === 'pokeidle';
    const valor = game?.id === 'valoridle';
    this.gameToolsEl.classList.toggle('hidden', !poke && !valor);
    if (game) this.gameToolsTitleEl.textContent = L`Ferramentas do ${game.name}`;
    this.btnBestMap.classList.toggle('hidden', !poke);
    this.btnBestMap.classList.toggle('active', poke && this.bestMap.isOpen);
    for (const { tool, btn } of this.valorToolBtns) {
      btn.classList.toggle('hidden', !valor);
      btn.classList.toggle('active', this.valorTools.isShowing(tool));
      this.labelTool(btn, VALOR_TOOL_ICONS[tool], valorToolName(tool));
    }
  }

  private readonly btnViewGames = document.createElement('button');
  private readonly btnUltraEco = document.createElement('button');
  private readonly btnAccounts = document.createElement('button');
  private viewSegEl: HTMLElement | null = null;
  private economyPanel: EconomyPanel | null = null;

  /**
   * Left of the bar, always in the same order: PokeIdle tools, Jogos | Simples, reload, sound, lives;
   * layout and zoom only while a game is drawn. P1–P4, language and cache moved to Configurar and Consumo.
   */
  private arrangeBottomBar(): void {
    const seg = document.createElement('div');
    seg.className = 'view-seg hidden';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', L`Como ver o jogo`);
    this.btnViewGames.type = 'button';
    this.btnViewGames.className = 'view-seg-btn';
    this.btnViewGames.addEventListener('click', () => {
      const state = this.state;
      if (state && (state.summaryActive || ecoLevelOf(state.config, state.activeGameId) === 'ultra')) this.runAction(this.api.setEcoLevel('off'));
    });
    this.btnGameSummary.className = 'view-seg-btn';
    this.btnUltraEco.type = 'button';
    this.btnUltraEco.className = 'view-seg-btn';
    this.btnUltraEco.addEventListener('click', () => {
      const state = this.state;
      if (state && !(state.summaryActive && ecoLevelOf(state.config, state.activeGameId) === 'ultra')) this.runAction(this.api.setEcoLevel('ultra'));
    });
    seg.append(this.btnViewGames, this.btnGameSummary, this.btnUltraEco);
    this.viewSegEl = seg;

    this.btnAccounts.type = 'button';
    this.btnAccounts.className = 'ctrl-btn ctrl-btn--flat hidden';
    this.btnAccounts.addEventListener('click', () => this.runAction(this.openModal('games')));

    const left = this.profileTogglesEl.parentElement as HTMLElement;
    left.prepend(
      this.btnAutoXp,
      seg,
      this.btnReloadAll,
      this.btnGlobalMute,
      this.btnGameLoadLives,
      this.dividerGamesActionsEl,
      this.btnExitFocus,
      this.btnLayout,
      this.zoomGroupEl,
      this.btnAccounts,
      this.profileTogglesEl,
      this.dividerGameLivesEl,
    );
  }

  private renderPokeIdleButtons(state: ViewerStateSnapshot, activeGame: GameConfig | undefined): void {
    const show = state.activeSection === 'games' && activeGame?.id === 'pokeidle';
    this.labelTool(this.btnBestMap, 'map', L`Melhor mapa`);
    this.btnBestMap.title = L`Mapa atual e os melhores de cada conta`;
    const focused = state.focusedProfileId;
    const single = Boolean(show && activeGame && focused && activeGame.profileIds.includes(focused));
    const eligible = activeGame ? autoXpAccounts(activeGame) : [];
    const hideAuto = !show || (single ? !eligible.includes(focused!) : eligible.length === 0);
    this.btnAutoXp.classList.toggle('hidden', hideAuto);
    if (hideAuto || !activeGame) return;
    let active: boolean;
    if (single) {
      const on = activeGame.autoHuntByProfile?.[focused!] === true;
      active = on;
      this.btnAutoXp.textContent = on ? L`Auto XP ligado` : L`Auto XP desligado`;
      this.btnAutoXp.setAttribute('aria-pressed', String(on));
      this.btnAutoXp.title = L`Troca o mapa desta conta sozinho quando outro render 10% mais XP`;
    } else {
      const on = eligible.filter((id) => activeGame.autoHuntByProfile?.[id] === true).length;
      active = on > 0;
      this.btnAutoXp.textContent = L`Auto XP ${on}/${eligible.length}`;
      this.btnAutoXp.removeAttribute('aria-pressed');
      this.btnAutoXp.title = L`Abre a janela Melhor mapa para ligar ou desligar por conta`;
    }
    this.btnAutoXp.classList.toggle('ctrl-btn--live-soft', active);
  }

  async init(): Promise<void> {
    this.api.onStateChanged((nextState) => {
      this.render(nextState);
    });
    this.api.onMetricsChanged((metrics) => {
      this.renderMetrics(metrics);
    });
    const [initialState, initialMetrics] = await Promise.all([
      this.api.getState(),
      this.api.getMetrics(false).catch(() => null),
    ]);
    this.render(initialState);
    if (initialMetrics) {
      this.renderMetrics(initialMetrics);
    }
  }

  private renderMetrics(metrics: SystemMetricsSnapshot): void {
    this.lastMetrics = metrics;
    const tr = this.tr();
    const appCpu = `${Math.round(metrics.appCpuPercent)}%`;
    const appRam = formatBytesCompact(metrics.appRamBytes);
    const hubDisk = formatBytesCompact(metrics.hubDiskBytes);
    const sysUsed = formatBytesCompact(metrics.systemRamUsedBytes);
    const sysTotal = formatBytesCompact(metrics.systemRamTotalBytes);
    const sysPct =
      metrics.systemRamTotalBytes > 0
        ? Math.round((metrics.systemRamUsedBytes / metrics.systemRamTotalBytes) * 100)
        : 0;
    const diskFree =
      metrics.diskFreeBytes !== null ? formatBytesCompact(metrics.diskFreeBytes) : null;

    // One short button for the whole hub: memory · processor.
    this.metricsRamTextEl.textContent = `${appRam} · ${appCpu}`;

    const appGb = metrics.appRamBytes / (1024 * 1024 * 1024);
    const sysCpu = metrics.systemCpuPercent;
    const isHigh = appGb >= 3.5 || sysPct >= 93 || (sysCpu !== null && sysCpu >= 90);
    const isWarn = !isHigh && (appGb >= 2.0 || sysPct >= 85 || (sysCpu !== null && sysCpu >= 75));
    this.metricsRamDotEl.classList.toggle('is-high', isHigh);
    this.metricsRamDotEl.classList.toggle('is-warn', isWarn);

    this.btnResourceMonitor.title = tr.metricsTooltip({
      appCpu,
      sysCpu,
      appRam,
      procs: metrics.appProcessCount,
      sysUsed,
      sysTotal,
      sysPct,
      hubDisk: metrics.hubDiskBytes > 0 ? hubDisk : '…',
      diskFree,
    });

    this.updatePerTabMetricsUI(metrics);
    this.economyPanel?.addSample(metrics);
    if (this.metricsModalOpen) {
      this.renderMetricsModal(metrics);
    }
  }

  private applyEntityMetricsToPill(
    pill: HTMLElement,
    label: string,
    entity: EntityMetrics | undefined,
  ): void {
    const tr = this.tr();
    const dot = pill.querySelector<HTMLElement>('.panel-metrics-dot');
    const text = pill.querySelector<HTMLElement>('.panel-metrics-text');
    const ramBytes = entity?.ramBytes ?? 0;
    const cpuPercent = entity?.cpuPercent ?? 0;
    const active = Boolean(entity && (entity.processCount > 0 || ramBytes > 0));
    const ramStr = formatBytesCompact(ramBytes);
    const cpuStr = formatCpuCompact(cpuPercent);

    pill.classList.toggle('is-idle', !active);
    if (text) {
      text.textContent = active ? `${ramStr} · ${cpuStr}` : '—';
    }
    if (dot) {
      const mb = ramBytes / (1024 * 1024);
      const high = mb >= 800 || cpuPercent >= 35;
      const warn = !high && (mb >= 400 || cpuPercent >= 15);
      dot.classList.toggle('is-high', high);
      dot.classList.toggle('is-warn', warn);
    }
    pill.title = active
      ? tr.panelMetricsTooltip(label, cpuStr, ramStr)
      : `${label} — ${tr.tabMetricsIdleSuffix}`;
  }

  private createPanelMetricsPill(
    label: string,
    entity: EntityMetrics | undefined,
    attrName: 'data-panel-metrics' | 'data-live-metrics',
    attrKey: string,
  ): HTMLSpanElement {
    const pill = document.createElement('span');
    pill.className = 'panel-metrics-pill';
    pill.setAttribute(attrName, attrKey);
    pill.dataset.metricsLabel = label;

    const dot = document.createElement('span');
    dot.className = 'panel-metrics-dot';
    dot.setAttribute('aria-hidden', 'true');

    const text = document.createElement('span');
    text.className = 'panel-metrics-text';

    pill.append(dot, text);
    this.applyEntityMetricsToPill(pill, label, entity);
    return pill;
  }

  private updatePerTabMetricsUI(metrics: SystemMetricsSnapshot): void {
    const state = this.state;
    if (!state) return;
    const tr = this.tr();

    // Sidebar tooltips (Lives + every game tab)
    const openLivesCount = state.lives.openChannelIds.length;
    const livesBaseTip =
      openLivesCount > 0
        ? tr.livesTabTooltipOpen(openLivesCount)
        : tr.livesTabTooltipIdle;
    const livesHasProc = metrics.lives.processCount > 0 || metrics.lives.ramBytes > 0;
    this.btnLivesTab.title = livesHasProc
      ? `${livesBaseTip}\nCPU ${formatCpuCompact(metrics.lives.cpuPercent)} · RAM ${formatBytesCompact(metrics.lives.ramBytes)}`
      : livesBaseTip;

    const tabEls = this.gameTabsEl.querySelectorAll<HTMLElement>('[data-game-tab]');
    tabEls.forEach((tabEl) => {
      const gid = tabEl.dataset.gameTab;
      if (!gid) return;
      const baseTip = tabEl.dataset.baseTitle ?? '';
      const gm = metrics.byGame[gid];
      const hasProc = Boolean(gm && (gm.processCount > 0 || gm.ramBytes > 0));
      tabEl.title = hasProc && gm
        ? `${baseTip}\nCPU ${formatCpuCompact(gm.cpuPercent)} · RAM ${formatBytesCompact(gm.ramBytes)}`
        : `${baseTip}\n${tr.tabMetricsIdleSuffix}`;
    });

    // In-place update of per-panel and per-live pills
    const panelPills = this.panelLayerEl.querySelectorAll<HTMLElement>('[data-panel-metrics]');
    panelPills.forEach((pill) => {
      const key = pill.dataset.panelMetrics;
      if (!key) return;
      this.applyEntityMetricsToPill(
        pill,
        pill.dataset.metricsLabel ?? key,
        metrics.byPanel[key],
      );
    });

    const livePills = document.querySelectorAll<HTMLElement>('[data-live-metrics]');
    livePills.forEach((pill) => {
      const cid = pill.dataset.liveMetrics;
      if (!cid) return;
      this.applyEntityMetricsToPill(
        pill,
        pill.dataset.metricsLabel ?? cid,
        metrics.byLive[cid],
      );
    });
  }

  private async openMetricsModal(): Promise<void> {
    if (!this.state) return;
    this.metricsModalOpen = true;
    this.metricsModalEl.classList.remove('hidden');
    if (this.lastMetrics) {
      this.renderMetricsModal(this.lastMetrics);
    }
    await this.api.setModalOpen(true);
    try {
      const fresh = await this.api.getMetrics(true);
      this.renderMetrics(fresh);
    } catch {
      // keep last cached snapshot if refresh fails
    }
  }

  private async closeMetricsModal(): Promise<void> {
    this.metricsModalOpen = false;
    this.metricsModalEl.classList.add('hidden');
    if (this.state?.modalOpen) {
      await this.api.setModalOpen(false);
    }
  }

  private async openHunteraAlertsModal(): Promise<void> {
    if (!this.state) return;
    const cfg = this.state.hunteraEco?.alerts;
    if (cfg) {
      this.haEnabledInput.checked = cfg.enabled;
      this.haLevelUpInput.checked = cfg.notifyLevelUp;
      this.haStaminaInput.value = String(cfg.staminaThresholdMin);
      this.haPreyInput.value = String(cfg.preyThresholdMin);
      this.haImbInput.value = String(cfg.imbuementThresholdMin);
      this.haSupplyInput.value = String(cfg.lowSupplyThreshold);
      this.haRareInput.value = String(cfg.rareLootMinValue);
      this.haDiscordEnabledInput.checked = cfg.discordWebhookEnabled;
      this.haDiscordUrlInput.value = cfg.discordWebhookUrl;
      this.haDiscordDigestSelect.value = String(cfg.discordDigestIntervalMin ?? 0);
      this.haDiscordCrashInput.checked = cfg.universalCrashDiscord !== false;
      this.haDiscordGameNotifInput.checked = cfg.universalNotificationsDiscord === true;
    }
    const hasHuntera = this.state.config.games.some(isHunteraGame);
    getRequiredElement('ha-huntera').classList.toggle('hidden', !hasHuntera);
    this.haDiscordDigestSelect.parentElement?.classList.toggle('hidden', !hasHuntera);
    this.haDiscordUrlInput.type = 'password';
    this.haFormErrorEl.classList.add('hidden');
    this.haFormErrorEl.textContent = '';
    this.hunteraAlertsModalOpen = true;
    this.hunteraAlertsModalEl.classList.remove('hidden');
    await this.api.setModalOpen(true);
  }

  private async closeHunteraAlertsModal(): Promise<void> {
    this.hunteraAlertsModalOpen = false;
    this.hunteraAlertsModalEl.classList.add('hidden');
    if (this.state?.modalOpen) {
      await this.api.setModalOpen(false);
    }
  }

  private async openTimersModal(): Promise<void> {
    if (!this.state) return;
    this.timersModalOpen = true;
    this.syncTimerClock(this.state);
    this.populateTimerGamesSelect(this.state);
    this.renderTimersList(this.state);
    this.timersModalEl.classList.remove('hidden');
    await this.api.setModalOpen(true);
    this.timerLabelInput.focus();
  }

  private async closeTimersModal(): Promise<void> {
    this.timersModalOpen = false;
    this.timersModalEl.classList.add('hidden');
    if (this.state?.modalOpen) {
      await this.api.setModalOpen(false);
    }
  }

  private populateTimerGamesSelect(state: ViewerStateSnapshot): void {
    const prev = this.timerGameSelect.value;
    this.timerGameSelect.textContent = '';
    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = L`Geral (sem jogo vinculado)`;
    this.timerGameSelect.appendChild(noneOpt);
    for (const g of state.config.games) {
      const opt = document.createElement('option');
      opt.value = g.id;
      opt.textContent = g.name;
      this.timerGameSelect.appendChild(opt);
    }
    this.timerGameSelect.value = prev || (state.activeSection === 'games' ? state.activeGameId : '');
  }

  /** The countdown ticks every second only while a reminder is running or its window is open. */
  private syncTimerClock(state: ViewerStateSnapshot): void {
    const needed = this.timersModalOpen || (state.timers ?? []).some((t) => t.enabled);
    if (needed && this.timerClock === null) {
      this.timerClock = window.setInterval(() => {
        // Minimized, nobody reads the countdown; it is right again within a second of coming back.
        if (!this.state || document.hidden) return;
        this.renderTimersButton(this.state);
        if (this.timersModalOpen) {
          this.renderTimersList(this.state);
        }
      }, 1000);
    } else if (!needed && this.timerClock !== null) {
      window.clearInterval(this.timerClock);
      this.timerClock = null;
    }
  }

  private renderTimersButton(state: ViewerStateSnapshot): void {
    this.syncTimerClock(state);
    const active = (state.timers ?? []).filter((t) => t.enabled);
    if (active.length === 0) {
      this.timersBtnLabelEl.textContent = '';
      this.timersBtnLabelEl.classList.add('hidden');
      this.btnTimers.classList.remove('timers-btn--active');
      return;
    }
    const soonest = active.reduce((best, cur) => (cur.nextFireAt < best.nextFireAt ? cur : best), active[0]);
    const remMs = Math.max(0, soonest.nextFireAt - Date.now());
    const left = formatDuration(remMs);
    if (this.timersBtnLabelEl.textContent !== left) this.timersBtnLabelEl.textContent = left;
    this.timersBtnLabelEl.classList.remove('hidden');
    this.btnTimers.classList.add('timers-btn--active');
  }

  private timersSignature = '';

  /** Each second only the time left changes: the rows and their buttons stay, with the focus in them. */
  private renderTimersList(state: ViewerStateSnapshot): void {
    const items = state.timers ?? [];
    const signature = JSON.stringify([document.documentElement.lang, items.map(({ nextFireAt: _at, ...timer }) => timer), state.config.games.map(({ id, name }) => [id, name])]);
    if (signature === this.timersSignature) {
      const lefts = this.timersListEl.querySelectorAll<HTMLElement>('[data-left]');
      items.filter(({ enabled }) => enabled).forEach((timer, i) => {
        const left = L`faltam ${formatDuration(Math.max(0, timer.nextFireAt - Date.now()))}`;
        if (lefts[i] && lefts[i].textContent !== left) lefts[i].textContent = left;
      });
      return;
    }
    this.timersSignature = signature;
    this.timersListEl.textContent = '';
    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'eco-empty';
      empty.textContent = L`Nenhum lembrete criado ainda. Use os atalhos acima pra criar alertas de boss, colheita ou drops.`;
      this.timersListEl.appendChild(empty);
      return;
    }
    const gameNameById = new Map(state.config.games.map((g) => [g.id, g.name]));
    const now = Date.now();
    for (const timer of items) {
      const row = document.createElement('div');
      row.className = `timer-item${timer.enabled ? '' : ' timer-item--paused'}`;

      const info = document.createElement('div');
      info.className = 'timer-item-info';
      const title = document.createElement('strong');
      title.textContent = timer.label;
      const meta = document.createElement('span');
      meta.className = 'timer-item-meta';
      const parts: string[] = [];
      if (timer.gameId && gameNameById.has(timer.gameId)) {
        parts.push(gameNameById.get(timer.gameId)!);
      }
      parts.push(timer.recurring ? L`a cada ${timer.intervalMinutes} min` : `${timer.intervalMinutes} min`);
      if (timer.sendToDiscord) parts.push('Discord');
      const left = document.createElement('span');
      left.textContent = timer.enabled ? L`faltam ${formatDuration(Math.max(0, timer.nextFireAt - now))}` : L`pausado / concluído`;
      if (timer.enabled) left.dataset.left = '';
      meta.append(`${parts.join(' · ')} · `, left);
      info.append(title, meta);

      const actions = document.createElement('div');
      actions.className = 'timer-item-actions';
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'btn btn-ghost btn-sm';
      toggleBtn.append(icon(timer.enabled ? 'pause' : 'play'));
      toggleBtn.title = timer.enabled ? L`Pausar` : L`Reiniciar contagem`;
      toggleBtn.setAttribute('aria-label', toggleBtn.title);
      toggleBtn.addEventListener('click', () => {
        this.runAction(this.api.timersToggle(timer.id));
      });
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-ghost btn-sm';
      delBtn.append(icon('close'));
      delBtn.title = L`Remover lembrete`;
      delBtn.setAttribute('aria-label', delBtn.title);
      delBtn.addEventListener('click', () => {
        this.runAction(this.api.timersDelete(timer.id));
      });
      actions.append(toggleBtn, delBtn);

      row.append(info, actions);
      this.timersListEl.appendChild(row);
    }
  }

  private renderMetricsModal(metrics: SystemMetricsSnapshot): void {
    const state = this.state;
    if (!state) return;
    const tr = this.tr();

    if (!this.economyPanel) {
      this.economyPanel = new EconomyPanel(this.api, (action) => this.runAction(action));
      this.metricsModalSummaryEl.before(this.economyPanel.root);
    }
    this.economyPanel.update(state, metrics);
    this.economyPanel.weigh(metrics);

    this.metricsModalTitleEl.textContent = tr.metricsModalTitle;
    this.metricsModalSubtitleEl.textContent = tr.metricsModalSubtitle;
    this.metricsModalByTabHeadingEl.textContent = tr.metricsModalByTabHeading;
    this.btnMetricsModalRefresh.textContent = tr.metricsModalRefresh;
    this.btnMetricsModalClearCache.textContent = tr.ramLabel;
    this.btnMetricsModalDone.textContent = tr.metricsModalClose;

    const appCpu = formatCpuCompact(metrics.appCpuPercent);
    const appRam = formatBytesCompact(metrics.appRamBytes);
    const hubDisk = metrics.hubDiskBytes > 0 ? formatBytesCompact(metrics.hubDiskBytes) : '…';
    const sysUsed = formatBytesCompact(metrics.systemRamUsedBytes);
    const sysTotal = formatBytesCompact(metrics.systemRamTotalBytes);
    const sysPct =
      metrics.systemRamTotalBytes > 0
        ? Math.round((metrics.systemRamUsedBytes / metrics.systemRamTotalBytes) * 100)
        : 0;
    const diskFree =
      metrics.diskFreeBytes !== null ? formatBytesCompact(metrics.diskFreeBytes) : null;

    this.metricsModalSummaryEl.textContent = '';
    const summaryCards = [
      {
        label: tr.metricsModalSummaryHub,
        value: `${appRam} · CPU ${appCpu}`,
        sub: tr.metricsModalProcesses(metrics.appProcessCount),
      },
      {
        label: tr.metricsModalSummarySystem,
        value: `${sysUsed} / ${sysTotal} (${sysPct}%)`,
        sub: metrics.systemCpuPercent !== null ? `CPU ${metrics.systemCpuPercent}%` : '—',
      },
      {
        label: tr.metricsModalSummaryDisk,
        value: hubDisk,
        sub: diskFree ? L`${diskFree} livres` : '—',
      },
    ];
    for (const card of summaryCards) {
      const el = document.createElement('div');
      el.className = 'metrics-summary-card';
      const lbl = document.createElement('span');
      lbl.className = 'metrics-summary-label';
      lbl.textContent = card.label;
      const val = document.createElement('strong');
      val.className = 'metrics-summary-value';
      val.textContent = card.value;
      const sub = document.createElement('span');
      sub.className = 'metrics-summary-sub';
      sub.textContent = card.sub;
      el.append(lbl, val, sub);
      this.metricsModalSummaryEl.appendChild(el);
    }

    const profileMap = new Map(state.config.profiles.map((p) => [p.id, p]));

    interface TabRowItem {
      id: string;
      name: string;
      isCurrent: boolean;
      ramBytes: number;
      cpuPercent: number;
      processCount: number;
      statusTag: string | null;
      children: Array<{ label: string; ramBytes: number; cpuPercent: number }>;
    }

    const rows: TabRowItem[] = [];

    // Lives tab row
    const liveChildren = state.lives.openChannelIds.map((cid) => {
      const panel = state.lives.panels[cid];
      const lm = metrics.byLive[cid];
      return {
        label: panel?.name ?? cid,
        ramBytes: lm?.ramBytes ?? 0,
        cpuPercent: lm?.cpuPercent ?? 0,
      };
    });
    rows.push({
      id: '__lives__',
      name: tr.livesTabName,
      isCurrent: state.activeSection === 'lives',
      ramBytes: metrics.lives.ramBytes,
      cpuPercent: metrics.lives.cpuPercent,
      processCount: metrics.lives.processCount,
      statusTag:
        state.lives.openChannelIds.length === 0 ? tr.metricsModalUnloaded : null,
      children: liveChildren,
    });

    // Game tabs rows
    for (const game of state.config.games) {
      const gm = metrics.byGame[game.id];
      const children: Array<{ label: string; ramBytes: number; cpuPercent: number }> = [];
      for (const pid of game.profileIds) {
        const key = `${game.id}:${pid}`;
        const pm = metrics.byPanel[key];
        if (!pm || (pm.processCount === 0 && pm.ramBytes === 0)) continue;
        const prof = profileMap.get(pid);
        const shortLabel = prof?.label
          ? prof.label.replace(/\s*\([^)]*\)$/, '')
          : pid.replace('profile-', 'P');
        children.push({
          label: shortLabel,
          ramBytes: pm.ramBytes,
          cpuPercent: pm.cpuPercent,
        });
      }
      const isExternal = game.launchMode === 'external';
      const hasProc = Boolean(gm && (gm.processCount > 0 || gm.ramBytes > 0));
      rows.push({
        id: game.id,
        name: game.name,
        isCurrent: state.activeSection === 'games' && state.activeGameId === game.id,
        ramBytes: gm?.ramBytes ?? 0,
        cpuPercent: gm?.cpuPercent ?? 0,
        processCount: gm?.processCount ?? 0,
        statusTag: isExternal
          ? tr.metricsModalExternal
          : !hasProc
            ? tr.metricsModalUnloaded
            : null,
        children,
      });
    }

    rows.sort((a, b) => {
      if (b.ramBytes !== a.ramBytes) return b.ramBytes - a.ramBytes;
      if (b.cpuPercent !== a.cpuPercent) return b.cpuPercent - a.cpuPercent;
      return a.name.localeCompare(b.name);
    });

    const maxRam = Math.max(
      1,
      metrics.appRamBytes,
      ...rows.map((r) => r.ramBytes),
    );

    this.metricsModalTabsListEl.textContent = '';
    for (const row of rows) {
      const item = document.createElement('div');
      item.className = 'metrics-tab-row';
      if (row.isCurrent) item.classList.add('is-current');
      if (row.ramBytes === 0 && row.processCount === 0) item.classList.add('is-idle');

      const top = document.createElement('div');
      top.className = 'metrics-tab-row-top';

      const left = document.createElement('div');
      left.className = 'metrics-tab-row-left';

      const nameEl = document.createElement('span');
      nameEl.className = 'metrics-tab-name';
      nameEl.textContent = row.name;

      left.append(nameEl);

      if (row.statusTag) {
        const tag = document.createElement('span');
        tag.className = 'metrics-tab-status';
        tag.textContent = row.statusTag;
        left.appendChild(tag);
      } else if (row.processCount > 0) {
        const procs = document.createElement('span');
        procs.className = 'metrics-tab-status';
        procs.textContent = tr.metricsModalProcesses(row.processCount);
        left.appendChild(procs);
      }

      const right = document.createElement('div');
      right.className = 'metrics-tab-row-stats';
      right.textContent =
        row.ramBytes > 0 || row.processCount > 0
          ? `${formatBytesCompact(row.ramBytes)} · CPU ${formatCpuCompact(row.cpuPercent)}`
          : '0 MB · 0%';

      top.append(left, right);
      item.appendChild(top);

      if (row.ramBytes > 0) {
        const barWrap = document.createElement('div');
        barWrap.className = 'metrics-tab-bar-track';
        const barFill = document.createElement('div');
        barFill.className = 'metrics-tab-bar-fill';
        const pct = Math.min(100, Math.max(2, Math.round((row.ramBytes / maxRam) * 100)));
        barFill.style.width = `${pct}%`;
        barWrap.appendChild(barFill);
        item.appendChild(barWrap);
      }

      if (row.children.length > 0) {
        const chips = document.createElement('div');
        chips.className = 'metrics-tab-children';
        for (const child of row.children) {
          const chip = document.createElement('span');
          chip.className = 'metrics-child-chip';
          chip.textContent = `${child.label}: ${formatBytesCompact(child.ramBytes)} · ${formatCpuCompact(child.cpuPercent)}`;
          chips.appendChild(chip);
        }
        item.appendChild(chips);
      }

      this.metricsModalTabsListEl.appendChild(item);
    }
  }

  private runAction(promise: Promise<unknown>, fallbackMessage = L`Erro ao executar ação.`): void {
    void promise.catch((error: unknown) => {
      const message = errorText(error, fallbackMessage);
      this.showToast(message);
    });
  }

  private showToast(
    message: string,
    kind: 'info' | 'error' = 'error',
    durationMs = 4500,
  ): void {
    if (!this.toastEl) {
      const toast = document.createElement('div');
      toast.className = 'action-toast hidden';
      toast.setAttribute('role', 'status');
      toast.setAttribute('aria-live', 'polite');
      toast.addEventListener('click', () => {
        this.hideToast();
      });
      this.bottomToastSlotEl.appendChild(toast);
      this.toastEl = toast;
    }

    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }

    this.toastEl.classList.toggle('action-toast--info', kind === 'info');
    const text = document.createElement('span');
    text.textContent = message;
    this.toastEl.replaceChildren(icon(kind === 'info' ? 'check' : 'alert'), text);
    this.toastEl.title = L`${message} (clique para dispensar)`;
    this.toastEl.classList.remove('hidden');

    this.toastTimer = window.setTimeout(() => {
      this.hideToast();
    }, durationMs);
  }

  private setTabVisible(tab: OptionalTab, visible: boolean): void {
    const name = tab === 'lives' ? L`Lives` : L`Catálogo`;
    this.runAction(
      this.api.setTabHidden(tab, !visible).then((next) => {
        this.render(next);
        this.showToast(
          visible
            ? L`Aba ${name} de volta na lateral.`
            : L`Aba ${name} escondida. Para trazer de volta: Configurar, aba Aparência.`,
          'info',
        );
      }),
    );
  }

  private tellUpdate(info: UpdateSnapshot): void {
    if (info.status === 'available' && info.latestVersion) {
      this.showToast(
        info.canInstall
          ? L`Saiu a v${info.latestVersion} do MithHub. Clique em Atualizar quando quiser.`
          : L`O projeto original lançou a v${info.latestVersion}. Clique de novo para ver as novidades no GitHub.`,
        'info',
      );
    } else if (info.status === 'up-to-date') {
      this.showToast(L`Você já está na última versão (v${info.currentVersion}).`, 'info');
    } else if (info.status === 'error' && info.error) {
      this.showToast(info.error, 'error');
    }
  }

  private hideToast(): void {
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.toastEl) {
      this.toastEl.classList.add('hidden');
      this.toastEl.textContent = '';
    }
  }

  private bindEvents(): void {
    this.btnExitFocus.addEventListener('click', () => {
      if (this.state?.activeSection === 'lives') {
        this.runAction(this.api.livesSetFocused(null));
      } else {
        this.runAction(this.api.setFocusedProfile(null));
      }
    });

    this.btnLayout.addEventListener('click', () => {
      if (!this.state) return;
      const activeGame = findActiveGame(this.state);
      if (!activeGame) return;
      const allowed = getAllowedLayoutsForCount(activeGame.profileIds.length);
      if (allowed.length <= 1) return;
      const currentIndex = allowed.indexOf(activeGame.layoutMode);
      const nextLayout = allowed[(currentIndex + 1) % allowed.length];
      this.runAction(this.api.setGameLayout(activeGame.id, nextLayout));
    });

    this.btnReloadAll.addEventListener('click', () => {
      const game = this.state ? findActiveGame(this.state) : undefined;
      const count = game?.profileIds.length ?? 0;
      if (count >= 2 && !window.confirm(L`Recarregar as ${count} contas? Cada jogo abre de novo.`)) return;
      this.runAction(this.api.reloadActiveGame());
    });

    this.btnZoomOut.addEventListener('click', () => {
      this.adjustActiveGameZoom(-ZOOM_STEP);
    });

    this.btnZoomIn.addEventListener('click', () => {
      this.adjustActiveGameZoom(ZOOM_STEP);
    });

    this.zoomLabelEl.addEventListener('click', () => {
      if (!this.state) return;
      const activeGame = findActiveGame(this.state);
      if (!activeGame) return;
      this.runAction(this.api.setGameZoom(activeGame.id, null));
    });

    this.btnGlobalMute.addEventListener('click', () => {
      this.runAction(this.api.toggleGlobalMute());
    });

    this.btnResourceMonitor.addEventListener('click', () => {
      this.runAction(this.openMetricsModal());
    });

    this.metricsModalBackdropEl.addEventListener('click', () => {
      this.runAction(this.closeMetricsModal());
    });
    this.btnMetricsModalClose.addEventListener('click', () => {
      this.runAction(this.closeMetricsModal());
    });
    this.btnMetricsModalDone.addEventListener('click', () => {
      this.runAction(this.closeMetricsModal());
    });
    this.btnMetricsModalRefresh.addEventListener('click', () => {
      this.runAction(
        this.api.getMetrics(true).then((metrics) => {
          this.renderMetrics(metrics);
        }),
      );
    });
    this.btnMetricsModalClearCache.addEventListener('click', () => {
      this.runAction(
        this.api.hibernateInactiveGames().then(async (count) => {
          const metrics = await this.api.getMetrics(true);
          this.renderMetrics(metrics);
          const tr = this.tr();
          this.showToast(
            count > 0 ? tr.toastRamHibernated(count) : tr.toastRamNone,
            'info',
          );
        }),
      );
    });

    this.btnTimers.addEventListener('click', () => {
      this.runAction(this.openTimersModal());
    });
    this.timersModalBackdropEl.addEventListener('click', () => {
      this.runAction(this.closeTimersModal());
    });
    this.btnTimersModalClose.addEventListener('click', () => {
      this.runAction(this.closeTimersModal());
    });
    this.timersPresetBtnsEl.addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('button[data-min]');
      if (!btn?.dataset.min) return;
      this.timerMinutesInput.value = btn.dataset.min;
    });
    this.timersAddFormEl.addEventListener('submit', (event) => {
      event.preventDefault();
      const label = this.timerLabelInput.value.trim();
      // The app keeps whole minutes, up to a day (timers.ts): the message says what was kept.
      const mins = Math.min(1440, Math.round(Number(this.timerMinutesInput.value)));
      if (!label || !Number.isFinite(mins) || mins < 1) {
        this.showToast(L`Informe o nome e os minutos do lembrete.`, 'error');
        return;
      }
      this.runAction(
        this.api
          .timersAdd({
            label,
            gameId: this.timerGameSelect.value || null,
            intervalMinutes: mins,
            recurring: this.timerRecurringInput.checked,
            sendToDiscord: this.timerDiscordInput.checked,
          })
          .then((next) => {
            this.timerLabelInput.value = '';
            this.render(next);
            this.showToast(L`Lembrete "${label}" criado (${mins} min).`, 'info');
          }),
      );
    });

    this.btnHunteraEcoAll.addEventListener('click', () => {
      const state = this.state;
      const activeGame = state?.config.games.find((g) => g.id === state.activeGameId);
      if (!state || !activeGame) return;
      if (isHunteraGame(activeGame)) {
        const allEco = activeGame.profileIds.every(
          (pid) => state.hunteraEco?.profiles[pid]?.enabled === true,
        );
        this.runAction(this.api.hunteraToggleAllEco(!allEco));
      } else if (isMisterFcGame(activeGame)) {
        const allEco = activeGame.profileIds.every(
          (pid) => state.misterfcEco?.profiles[pid]?.enabled === true,
        );
        this.runAction(this.api.misterfcToggleAllEco(!allEco));
      }
    });

    this.btnGameSummary.addEventListener('click', () => {
      const state = this.state;
      if (!state || (state.summaryActive && ecoLevelOf(state.config, state.activeGameId) === 'eco')) return;
      this.runAction(this.api.setEcoLevel('eco'));
    });

    this.btnHunteraAlertsCfg.addEventListener('click', () => {
      this.runAction(this.openHunteraAlertsModal());
    });
    this.btnGlobalAlerts.addEventListener('click', () => {
      this.runAction(this.openHunteraAlertsModal());
    });

    this.hunteraAlertsBackdropEl.addEventListener('click', () => {
      this.runAction(this.closeHunteraAlertsModal());
    });
    this.btnHunteraAlertsClose.addEventListener('click', () => {
      this.runAction(this.closeHunteraAlertsModal());
    });
    this.btnHaCancel.addEventListener('click', () => {
      this.runAction(this.closeHunteraAlertsModal());
    });
    this.btnHaDiscordToggleVis.addEventListener('click', () => {
      this.haDiscordUrlInput.type =
        this.haDiscordUrlInput.type === 'password' ? 'text' : 'password';
    });
    this.btnHaDiscordTest.addEventListener('click', () => {
      const url = this.haDiscordUrlInput.value.trim();
      this.btnHaDiscordTest.disabled = true;
      this.runAction(
        this.api
          .hunteraTestDiscordWebhook(url)
          .then((res) => {
            if (res.ok) {
              this.showToast(L`Mensagem de teste enviada pro Discord!`, 'info');
            } else {
              this.haFormErrorEl.textContent = res.error ?? L`Falha ao testar Webhook.`;
              this.haFormErrorEl.classList.remove('hidden');
            }
          })
          .finally(() => {
            this.btnHaDiscordTest.disabled = false;
          }),
      );
    });
    this.hunteraAlertsFormEl.addEventListener('submit', (event) => {
      event.preventDefault();
      this.haFormErrorEl.classList.add('hidden');
      const discordUrl = this.haDiscordUrlInput.value.trim();
      const discordEnabled = this.haDiscordEnabledInput.checked;
      if (discordEnabled && !discordUrl) {
        this.haFormErrorEl.textContent = L`Cole a URL do Webhook do Discord antes de ativar.`;
        this.haFormErrorEl.classList.remove('hidden');
        return;
      }
      this.runAction(
        this.api
          .hunteraUpdateAlertsConfig({
            enabled: this.haEnabledInput.checked,
            notifyLevelUp: this.haLevelUpInput.checked,
            staminaThresholdMin: Number(this.haStaminaInput.value) || 60,
            preyThresholdMin: Number(this.haPreyInput.value) || 10,
            imbuementThresholdMin: Number(this.haImbInput.value) || 15,
            lowSupplyThreshold: Number(this.haSupplyInput.value) || 0,
            rareLootMinValue: Number(this.haRareInput.value) || 0,
            discordWebhookEnabled: discordEnabled,
            discordWebhookUrl: discordUrl,
            discordDigestIntervalMin: Number(this.haDiscordDigestSelect.value) || 0,
            universalCrashDiscord: this.haDiscordCrashInput.checked,
            universalNotificationsDiscord: this.haDiscordGameNotifInput.checked,
          })
          .then(async (next) => {
            this.render(next);
            await this.closeHunteraAlertsModal();
            this.showToast(L`Avisos salvos.`, 'info');
          })
          .catch((err) => {
            this.haFormErrorEl.textContent =
              errorText(err, L`Erro ao salvar alertas.`);
            this.haFormErrorEl.classList.remove('hidden');
          }),
      );
    });

    this.btnHideTray.addEventListener('click', () => {
      this.runAction(this.api.hideToTray(), L`Erro ao minimizar para a bandeja.`);
    });

    this.toggleMinimizeTray.addEventListener('change', () => {
      this.runAction(
        this.api.setMinimizeToTray(this.toggleMinimizeTray.checked).then(() => {
          this.showToast(
            this.toggleMinimizeTray.checked
              ? L`Fechar janela (X) agora minimiza para a bandeja.`
              : L`Fechar janela (X) agora encerra o aplicativo.`,
            'info',
          );
        }),
      );
    });
    this.toggleLaunchLogin.addEventListener('change', () => {
      this.runAction(
        this.api.setLaunchAtLogin(this.toggleLaunchLogin.checked, true).then(() => {
          this.showToast(
            this.toggleLaunchLogin.checked
              ? L`Hub configurado para iniciar com o sistema (minimizado na bandeja).`
              : L`Inicialização automática com o sistema desativada.`,
            'info',
          );
        }),
      );
    });
    this.selectControlBridge.addEventListener('change', () => {
      const mode = this.selectControlBridge.value as ControlBridgeMode;
      this.runAction(
        this.api.setControlBridge(mode).then(() => {
          this.showToast(
            mode === 'off'
              ? L`Acesso de programas locais desligado.`
              : mode === 'read'
                ? L`Programas locais podem ver as telas abertas, sem mexer nelas.`
                : L`Programas locais podem clicar e digitar nos jogos.`,
            'info',
          );
        }),
      );
    });
    this.toggleReloadHeavy.addEventListener('change', () => this.runAction(this.api.setReloadHeavy(this.toggleReloadHeavy.checked)));
    const names: Record<GoodNewsKind, string> = {
      shiny: L`Shiny capturado no PokeIdle`,
      analysis: L`Análises prontas no ValorIdle (um aviso só, quando todas as contas terminam)`,
      sale: L`Venda no Mercado do ValorIdle`,
      boss: L`Passou do chefe em que estava travado`,
    };
    // The same switches in the bell window and in Settings.
    for (const box of [this.goodNewsBox, this.goodNewsSettings]) {
      box.replaceChildren();
      const title = document.createElement('h3');
      if (box === this.goodNewsBox) title.id = 'ha-good-title';
      title.textContent = L`Notificações boas`;
      const hint = document.createElement('p');
      hint.className = 'huntera-discord-hint';
      hint.textContent = L`Uma notificação do Windows quando algo bom acontece. Toque nela para abrir a conta.`;
      box.append(title, hint);
      for (const kind of Object.keys(names) as GoodNewsKind[]) {
        const row = document.createElement('label');
        row.className = 'set-row';
        const text = document.createElement('span');
        text.textContent = names[kind];
        const input = document.createElement('input');
        Object.assign(input, { type: 'checkbox', className: 'switch' });
        input.setAttribute('role', 'switch');
        input.addEventListener('change', () => this.runAction(this.api.setGoodNews(kind, input.checked)));
        row.append(text, input);
        box.append(row);
        this.goodNewsSwitches.set(kind, [...(this.goodNewsSwitches.get(kind) ?? []), input]);
      }
    }
    this.toggleHubAlerts.addEventListener('change', () => {
      const enabled = this.toggleHubAlerts.checked;
      this.runAction(
        this.api.setHubAlerts(enabled).then(() => {
          this.showToast(enabled ? L`Avisos das contas ligados.` : L`Avisos das contas desligados.`, 'info');
        }),
      );
    });
    this.toggleAutoRecover.addEventListener('change', () => {
      this.runAction(
        this.api.setAutoRecoverCrashedTabs(this.toggleAutoRecover.checked).then(() => {
          this.showToast(
            this.toggleAutoRecover.checked
              ? L`Reabrir tela que travar: ligado.`
              : L`Reabrir tela que travar: desligado.`,
            'info',
          );
        }),
      );
    });

    this.btnExtInstallArchive.addEventListener('click', () => {
      this.runAction(
        this.api.installExtensionArchive().then((installed) => {
          if (installed) {
            this.showToast(L`Extensão "${installed.name}" instalada nos perfis!`, 'info');
          }
        }),
        L`Erro ao instalar extensão (.crx / .zip).`,
      );
    });

    this.btnExtInstallFolder.addEventListener('click', () => {
      this.runAction(
        this.api.installExtensionFolder().then((installed) => {
          if (installed) {
            this.showToast(L`Extensão "${installed.name}" instalada nos perfis!`, 'info');
          }
        }),
        L`Erro ao instalar pasta de extensão.`,
      );
    });

    this.btnNewVersion.addEventListener('click', () => {
      this.btnNewVersion.disabled = true;
      this.runAction(this.api.restartToNewVersion());
      // Still here after a while: it did not restart, so it can be asked again.
      setTimeout(() => (this.btnNewVersion.disabled = false), 20_000);
    });

    this.btnTopUpdate.addEventListener('click', () => {
      this.runAction(this.api.installUpdate(), L`Erro ao iniciar atualização.`);
    });

    this.btnUpdateApp.addEventListener('click', () => {
      const st = this.state?.update.status;
      if (st === 'available' || st === 'ready') {
        this.runAction(this.api.installUpdate(), L`Erro ao iniciar atualização.`);
        return;
      }
      this.runAction(
        this.api.checkForUpdates(true).then((info) => this.tellUpdate(info)),
        L`Erro ao verificar atualizações.`,
      );
    });

    this.btnCheckUpdates.addEventListener('click', () => {
      if (this.state?.update.status === 'available' || this.state?.update.status === 'ready') {
        this.runAction(this.api.installUpdate(), L`Erro ao iniciar atualização.`);
        return;
      }
      this.runAction(
        this.api.checkForUpdates(true).then((info) => this.tellUpdate(info)),
        L`Erro ao verificar atualizações.`,
      );
    });

    this.btnThemeToggle.addEventListener('click', () => {
      const currentTheme = this.state?.config.theme === 'light' ? 'light' : 'dark';
      const nextTheme = currentTheme === 'light' ? 'dark' : 'light';
      this.runAction(this.api.setTheme(nextTheme), this.tr().errThemeToggle);
    });

    this.modalLangSwitcherEl
      .querySelectorAll<HTMLButtonElement>('[data-lang-choice]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const choice = btn.dataset.langChoice as AppLanguage | undefined;
          if (choice === 'pt-BR' || choice === 'en' || choice === 'es') {
            this.changeLanguage(choice);
          }
        });
      });

    const cancelDelete = () => {
      this.runAction(this.closeDeleteGameConfirm());
    };
    this.confirmDeleteBackdropEl.addEventListener('click', cancelDelete);
    this.btnConfirmDeleteClose.addEventListener('click', cancelDelete);
    this.btnConfirmDeleteCancel.addEventListener('click', cancelDelete);
    this.btnConfirmDeleteOk.addEventListener('click', () => {
      this.runAction(this.confirmDeletePendingGame());
    });

    for (const tab of [this.btnHomeTab, this.btnProfileTab, this.btnLivesTab, this.btnCatalogTab]) {
      tab.addEventListener('keydown', (event) => {
        if (event.target !== tab || (event.key !== 'Enter' && event.key !== ' ')) return;
        event.preventDefault();
        tab.click();
      });
    }
    this.btnHideCatalog.addEventListener('click', (event) => {
      event.stopPropagation();
      this.setTabVisible('catalog', false);
    });
    this.btnHideLives.addEventListener('click', (event) => {
      event.stopPropagation();
      const openCount = this.state?.lives.openChannelIds.length ?? 0;
      if (openCount > 0 && Date.now() > this.confirmHideLivesUntil) {
        this.confirmHideLivesUntil = Date.now() + 6_000;
        this.showToast(
          L`Lives abertas: ${openCount}. Clique no × de novo para fechar tudo e esconder a aba.`,
          'error',
          6_000,
        );
        return;
      }
      this.confirmHideLivesUntil = 0;
      this.setTabVisible('lives', false);
    });
    this.toggleShowCatalog.addEventListener('change', () => {
      this.setTabVisible('catalog', this.toggleShowCatalog.checked);
    });
    this.toggleShowLives.addEventListener('change', () => {
      this.setTabVisible('lives', this.toggleShowLives.checked);
    });

    this.btnLivesTab.addEventListener('click', () => {
      const firstOpen = this.state?.lives.lastDiscoveredAt === null;
      this.runAction(
        this.api.setActiveSection('lives').then(() => {
          if (firstOpen) {
            return this.api.livesDiscover(false);
          }
          return undefined;
        }),
      );
    });

    this.btnSettings.addEventListener('click', () => {
      this.runAction(this.openModal());
    });

    this.btnExternalLaunchGrid.addEventListener('click', () => {
      if (!this.state) return;
      const activeGame = findActiveGame(this.state);
      if (!activeGame) return;
      this.runAction(
        this.api.openGameInExternalBrowser(activeGame.id, null, false).then((res) => {
          this.showToast(res.message, res.isolated ? 'info' : 'error');
        }),
      );
    });

    this.btnExternalLaunchNormal.addEventListener('click', () => {
      if (!this.state) return;
      const activeGame = findActiveGame(this.state);
      if (!activeGame) return;
      const firstProfile = activeGame.profileIds[0] ?? null;
      this.runAction(
        this.api.openGameInExternalBrowser(activeGame.id, firstProfile, true).then((res) => {
          this.showToast(res.message, res.isolated ? 'info' : 'error');
        }),
      );
    });

    this.btnExternalConfigProfiles.addEventListener('click', () => {
      this.runAction(this.openModal('profiles'));
    });

    this.btnExternalSwitchEmbedded.addEventListener('click', () => {
      if (!this.state) return;
      const activeGame = findActiveGame(this.state);
      if (!activeGame) return;
      this.runAction(this.api.setGameLaunchMode(activeGame.id, 'embedded'));
    });

    this.gameLaunchModeSelect.addEventListener('change', () => {
      if (!this.gameDraft) return;
      this.gameDraft.launchMode =
        this.gameLaunchModeSelect.value === 'external' ? 'external' : 'embedded';
    });
    this.gameAutoOpenInput.addEventListener('change', () => {
      if (!this.gameDraft) return;
      this.gameDraft.autoOpenOnStart = this.gameAutoOpenInput.checked;
    });

    this.btnGameLoadLives.addEventListener('click', () => {
      const activeGame = this.state && findActiveGame(this.state);
      if (activeGame) this.loadOnlineLives(activeGame.id);
    });
    this.btnLivesChannels.addEventListener('click', () => {
      this.runAction(this.api.livesSetCatalogOpen(true).then(() => this.api.livesDiscover(false)));
    });
    for (const btn of this.livesModeButtons) {
      btn.addEventListener('click', () => this.runAction(this.api.livesSetLayout(btn.dataset.liveMode as LiveLayoutMode)));
    }
    this.btnLivesMuteAll.addEventListener('click', () => this.runAction(this.api.livesMuteAll()));
    this.btnLivesCloseAll.addEventListener('click', () => this.runAction(this.api.livesCloseAll()));

    this.modalBackdropEl.addEventListener('click', () => {
      this.runAction(this.closeModal());
    });

    this.btnModalClose.addEventListener('click', () => {
      this.runAction(this.closeModal());
    });

    this.btnCancelGames.addEventListener('click', () => {
      this.runAction(this.closeModal());
    });

    this.btnCancelProfiles.addEventListener('click', () => {
      this.runAction(this.closeModal());
    });

    for (const [index, { id, tab }] of this.modalTabs.entries()) {
      tab.addEventListener('click', () => this.switchModalTab(id));
      tab.addEventListener('keydown', (event) => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (step === 0) return;
        event.preventDefault();
        const next = this.modalTabs[(index + step + this.modalTabs.length) % this.modalTabs.length];
        this.switchModalTab(next.id);
        next.tab.focus();
      });
    }

    for (const input of this.appColorInputs) {
      input.addEventListener('change', () => {
        const choice = input.value as AppPalette | 'light';
        this.runAction(choice === 'light' ? this.api.setTheme('light') : this.api.setPalette(choice));
      });
    }
    for (const input of this.appLookInputs) input.addEventListener('change', () => this.runAction(this.api.setLook(input.value as AppLook)));
    this.toggleMotion.addEventListener('change', () => {
      this.runAction(this.api.setFunAnimations(this.toggleMotion.checked));
    });
    this.toggleKeepAwake.addEventListener('change', () => {
      this.runAction(this.api.setKeepAwake(this.toggleKeepAwake.checked));
    });
    for (const name of ['returnToHunt', 'reloadStopped', 'autoSimple', 'valorLight', 'valorStill'] as const) {
      const input = this.hubSwitches[name];
      input.addEventListener('change', () => this.runAction(this.api.setHubSwitch(name, input.checked)));
    }

    this.btnAddGame.addEventListener('click', () => {
      this.startNewGameDraft();
    });

    this.gameNameInput.addEventListener('input', () => {
      if (this.gameDraft) {
        this.gameDraft.name = this.gameNameInput.value;
      }
    });

    this.gameUrlInput.addEventListener('input', () => {
      if (this.gameDraft) {
        this.gameDraft.url = this.gameUrlInput.value;
      }
    });

    this.gameColorInput.addEventListener('input', () => {
      if (this.gameDraft) {
        this.gameDraft.accentColor = this.gameColorInput.value;
        this.gameColorHexEl.textContent = this.gameColorInput.value;
      }
    });

    this.gameLayoutSelect.addEventListener('change', () => {
      if (this.gameDraft) {
        this.gameDraft.layoutMode = this.gameLayoutSelect.value as LayoutMode;
      }
    });

    this.gameEditorForm.addEventListener('submit', (event) => {
      event.preventDefault();
      this.runAction(this.handleSaveGame());
    });

    this.btnDeleteGame.addEventListener('click', () => {
      this.runAction(this.handleDeleteGame());
    });

    this.profilesEditorForm.addEventListener('submit', (event) => {
      event.preventDefault();
      this.runAction(this.handleSaveProfiles());
    });

    this.btnAddProfile.addEventListener('click', () => {
      if (this.profileDrafts.length >= 8) {
        this.showToast(L`Limite máximo de 8 perfis atingido.`, 'info');
        return;
      }
      let nextNum = this.profileDrafts.length + 1;
      const usedIds = new Set(this.profileDrafts.map((p) => p.id));
      while (usedIds.has(`profile-${nextNum}`)) nextNum += 1;
      this.profileDrafts.push({
        id: `profile-${nextNum}`,
        label: L`Perfil ${nextNum}`,
        partition: `persist:profile-${nextNum}`,
      });
      this.renderProfilesEditor();
    });

    this.btnExportConfig.addEventListener('click', () => {
      this.runAction(
        this.api.exportConfig().then((res) => {
          if (res.canceled) return;
          if (res.ok) {
            this.showToast(L`Configuração exportada com sucesso (sem cookies/webhook).`, 'info');
          } else {
            this.showToast(res.error ?? L`Erro ao exportar configuração.`, 'error');
          }
        }),
      );
    });

    this.btnImportConfig.addEventListener('click', () => {
      this.runAction(
        this.api.importConfig().then((res) => {
          if (res.canceled) return;
          if (res.ok && res.state) {
            this.render(res.state);
            this.initModalDrafts(res.state);
            this.showToast(L`Configuração importada e aplicada!`, 'info');
          } else {
            this.showToast(res.error ?? L`Arquivo de configuração inválido.`, 'error');
          }
        }),
      );
    });

    window.addEventListener('keydown', (event) => {
      this.handleKeyDown(event);
    });
  }

  private adjustActiveGameZoom(delta: number): void {
    if (!this.state) return;
    const activeGame = findActiveGame(this.state);
    if (!activeGame) return;
    const current = getActiveGameZoom(this.state, activeGame.id);
    const next = clampZoom(current + delta);
    this.runAction(this.api.setGameZoom(activeGame.id, next));
  }

  private handleKeyDown(event: KeyboardEvent): void {
    if (!this.state) return;

    if (event.key === 'F2' && !event.ctrlKey && !event.altKey && !this.state.modalOpen) {
      const target = event.target as HTMLElement | null;
      if (!target?.closest('input, textarea, select') && this.renameWithF2()) {
        event.preventDefault();
        return;
      }
    }

    if (event.key === 'Escape') {
      if (this.addGameWindow.isOpen) {
        event.preventDefault();
        this.addGameWindow.close();
      } else if (this.pendingDeleteGame) {
        event.preventDefault();
        this.runAction(this.closeDeleteGameConfirm());
      } else if (this.timersModalOpen) {
        event.preventDefault();
        this.runAction(this.closeTimersModal());
      } else if (this.hunteraAlertsModalOpen) {
        event.preventDefault();
        this.runAction(this.closeHunteraAlertsModal());
      } else if (this.metricsModalOpen) {
        event.preventDefault();
        this.runAction(this.closeMetricsModal());
      } else if (this.state.modalOpen) {
        event.preventDefault();
        this.runAction(this.closeModal());
      } else if (this.valorTools.isOpen) {
        event.preventDefault();
        this.valorTools.close();
      } else if (this.bestMap.isOpen) {
        event.preventDefault();
        this.bestMap.close();
      } else if (this.state.activeSection === 'lives' && this.state.lives.catalogOpen) {
        event.preventDefault();
        this.runAction(this.api.livesSetCatalogOpen(false));
      } else if (this.state.activeSection === 'lives' && this.state.lives.focusedChannelId !== null) {
        event.preventDefault();
        this.runAction(this.api.livesSetFocused(null));
      } else if (this.state.focusedProfileId !== null) {
        event.preventDefault();
        this.runAction(this.api.setFocusedProfile(null));
      }
      return;
    }

    if (this.state.modalOpen) {
      return;
    }

    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT')
    ) {
      return;
    }

    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key === '0') {
      event.preventDefault();
      this.runAction(this.api.setActiveSection('lives'));
      return;
    }

    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && /^[1-9]$/.test(event.key)) {
      const index = Number(event.key) - 1;
      const game = this.state.config.games[index];
      if (game) {
        event.preventDefault();
        this.runAction(this.api.switchGame(game.id));
      }
    }
  }

  private get currentLanguage(): AppLanguage {
    const lang = this.state?.config.language;
    return lang === 'en' || lang === 'es' || lang === 'pt-BR' ? lang : 'pt-BR';
  }

  private tr(): RendererTranslations {
    return getTranslations(this.currentLanguage);
  }

  private changeLanguage(nextLang: AppLanguage): void {
    if (nextLang === this.currentLanguage) return;
    const targetTr = getTranslations(nextLang);
    this.runAction(
      this.api.setLanguage(nextLang).then(() => {
        this.showToast(targetTr.toastLanguageChanged(targetTr.langNative), 'info');
      }),
      this.tr().errLanguageToggle,
    );
  }

  private populateDeleteConfirmModal(game: GameConfig): void {
    const tr = this.tr();
    let host = game.url;
    try {
      host = new URL(game.url).hostname;
    } catch {
      // keep raw url fallback
    }
    this.confirmDeleteTitleEl.textContent = tr.confirmDeleteTitle(game.name);
    this.confirmDeleteMessageEl.innerHTML = tr.confirmDeleteBodyHtml(
      game.name,
      game.profileIds.length,
    );
    this.confirmDeleteClearLabelEl.innerHTML = tr.confirmDeleteClearDataHtml(host);
  }

  private async openDeleteGameConfirm(game: GameConfig): Promise<void> {
    if (!this.state) return;
    if (this.state.config.games.length <= 1) {
      this.showToast(this.tr().deleteGameKeepOne);
      return;
    }
    this.metricsModalOpen = false;
    this.metricsModalEl.classList.add('hidden');
    this.pendingDeleteGame = game;
    this.confirmDeleteClearCheckbox.checked = false;
    this.populateDeleteConfirmModal(game);
    this.confirmDeleteModalEl.classList.remove('hidden');
    await this.api.setModalOpen(true);
  }

  private async closeDeleteGameConfirm(): Promise<void> {
    this.pendingDeleteGame = null;
    this.confirmDeleteClearCheckbox.checked = false;
    this.confirmDeleteModalEl.classList.add('hidden');
    if (this.state?.modalOpen) {
      await this.api.setModalOpen(false);
    }
  }

  private async confirmDeletePendingGame(): Promise<void> {
    const target = this.pendingDeleteGame;
    if (!target) return;
    const clearData = this.confirmDeleteClearCheckbox.checked;
    this.pendingDeleteGame = null;
    this.confirmDeleteClearCheckbox.checked = false;
    this.confirmDeleteModalEl.classList.add('hidden');
    try {
      await this.api.deleteGame(target.id, clearData);
      this.showToast(
        clearData
          ? this.tr().toastGameRemovedAndCleared(target.name)
          : this.tr().toastGameRemoved(target.name),
        'info',
      );
    } finally {
      if (this.state?.modalOpen) {
        await this.api.setModalOpen(false);
      }
    }
  }

  /** Settings was asked for: another window that closes leaves nothing behind it. */
  private settingsOpen = false;

  private async openModal(initialTab: SettingsTab = 'look'): Promise<void> {
    if (!this.state) return;
    this.metricsModalOpen = false;
    this.metricsModalEl.classList.add('hidden');
    this.activeModalTab = initialTab;
    this.settingsOpen = true;
    this.initModalDrafts(this.state);
    this.detectedBrowserProfiles = await this.api.listBrowserProfiles().catch(() => []);
    this.switchModalTab(initialTab);
    this.renderProfilesEditor();
    this.renderExtensionsEditor();
    await this.api.setModalOpen(true);
  }

  private async closeModal(): Promise<void> {
    this.settingsOpen = false;
    this.gameDraft = null;
    this.profileDrafts = [];
    this.hideError(this.gameFormErrorEl);
    this.hideError(this.profilesFormErrorEl);
    this.render(await this.api.setModalOpen(false));
    this.btnSettings.focus();
  }

  private initModalDrafts(state: ViewerStateSnapshot): void {
    const activeGame = findActiveGame(state);
    if (activeGame) {
      this.loadGameDraft(activeGame);
    } else {
      this.startNewGameDraft();
    }
    this.profileDrafts = state.config.profiles.map((profile) => ({ ...profile }));
    this.renderModalContent();
  }

  private loadGameDraft(game: GameConfig): void {
    this.gameDraft = {
      id: game.id,
      name: game.name,
      url: game.url,
      accentColor: game.accentColor ?? '#3b82f6',
      layoutMode: game.layoutMode,
      launchMode: game.launchMode === 'external' ? 'external' : 'embedded',
      profileIds: [...game.profileIds],
      maxProfiles: game.maxProfiles,
      autoOpenOnStart: game.autoOpenOnStart === true,
    };
    this.hideError(this.gameFormErrorEl);
  }

  private startNewGameDraft(): void {
    const defaultProfile = this.state?.config.profiles[0]?.id ?? 'profile-1';
    this.gameDraft = {
      id: null,
      name: '',
      url: 'https://',
      accentColor: '#3b82f6',
      layoutMode: 'single-full',
      launchMode: 'embedded',
      profileIds: [defaultProfile],
      autoOpenOnStart: false,
    };
    this.hideError(this.gameFormErrorEl);
    this.renderGamesEditor();
    this.gameNameInput.focus();
  }

  private switchModalTab(tab: SettingsTab): void {
    this.activeModalTab = tab;
    for (const entry of this.modalTabs) {
      const active = entry.id === tab;
      entry.tab.classList.toggle('active', active);
      entry.tab.setAttribute('aria-selected', String(active));
      entry.tab.tabIndex = active ? 0 : -1;
      entry.panel.classList.toggle('hidden', !active);
    }
  }

  private render(nextState: ViewerStateSnapshot): void {
    const wasModalOpen = this.state?.modalOpen ?? false;
    this.state = nextState;

    if (
      nextState.lives.lastNotification &&
      nextState.lives.lastNotification.id > this.lastSeenLiveNotificationId
    ) {
      this.lastSeenLiveNotificationId = nextState.lives.lastNotification.id;
      this.showToast(
        nextState.lives.lastNotification.message,
        nextState.lives.lastNotification.kind,
      );
    }

    this.showDefaultsNotice(nextState);

    const isLivesSection = nextState.activeSection === 'lives';
    const isGamesSection = nextState.activeSection === 'games';
    const activeGame = findActiveGame(nextState);
    const activeTheme = nextState.config.theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = activeTheme;
    document.documentElement.dataset.palette = nextState.config.palette ?? 'black';
    // Ultra Eco of the game on screen, or of every game in the other tabs: nothing moves, whatever the choice for the entrance movements.
    const ultra = (isGamesSection ? ecoLevelOf(nextState.config, nextState.activeGameId) : sharedEcoLevel(nextState.config)) === 'ultra';
    document.documentElement.dataset.motion = nextState.config.funAnimations === false || ultra ? 'off' : 'on';
    document.body.classList.toggle('ultra-eco', ultra);

    const activeLang = this.currentLanguage;
    setMessageLanguage(activeLang);
    if (this.lastAppliedLang !== activeLang) {
      this.lastAppliedLang = activeLang;
      this.staticTexts.apply();
      applyStaticTranslations(document, activeLang);
      this.labelReloadHeavy();
      if (this.lastMetrics) {
        this.renderMetrics(this.lastMetrics);
      }
      if (this.pendingDeleteGame) {
        this.populateDeleteConfirmModal(this.pendingDeleteGame);
      }
      if (nextState.modalOpen && !this.pendingDeleteGame) {
        this.renderGamesEditor();
        this.renderProfilesEditor();
      }
    }

    this.arrangeLook(nextState, activeGame);
    this.renderGameTabs(nextState, activeGame);
    this.renderGlobalControls(nextState, activeGame);
    this.renderLivesToolbar(nextState);
    this.catalogView.render(nextState);
    this.homeView.render(nextState);
    this.profileView.render(nextState);
    this.livesView.render(nextState);
    this.renderPokeIdleButtons(nextState, findActiveGame(nextState));
    this.bestMap.update(nextState);
    this.valorTools.update(nextState);
    this.renderGameTools(nextState);

    // On every page, Lives too: outside the games it only takes the pictures away.
    this.stills.render(nextState);
    if (isLivesSection) {
      this.externalGamePanelEl.classList.add('hidden');
      this.renderLivesWorkspace(nextState);
    } else {
      const isExternalGame =
        isGamesSection && activeGame?.launchMode === 'external' && !nextState.modalOpen;
      this.externalGamePanelEl.classList.toggle('hidden', !isExternalGame);
      if (isExternalGame && activeGame) {
        this.renderExternalGameCard(nextState, activeGame);
      }
      this.renderPanelHeaders(nextState, isGamesSection ? activeGame : undefined);
    }

    const appColor = activeTheme === 'light' ? 'light' : (nextState.config.palette ?? 'black');
    for (const input of this.appColorInputs) input.checked = input.value === appColor;
    for (const input of this.appLookInputs) input.checked = input.value === (nextState.config.look ?? 'palco');
    this.toggleMotion.checked = nextState.config.funAnimations !== false;
    this.toggleKeepAwake.checked = nextState.config.keepAwake === true;
    for (const name of ['returnToHunt', 'reloadStopped', 'autoSimple'] as const) this.hubSwitches[name].checked = nextState.config[name] !== false;
    this.hubSwitches.valorLight.checked = nextState.config.valorLight !== false;
    this.hubSwitches.valorStill.checked = nextState.config.valorStill !== false;
    this.toggleMinimizeTray.checked = nextState.config.minimizeToTray !== false;
    this.toggleLaunchLogin.checked = nextState.config.launchAtLogin === true;
    this.toggleAutoRecover.checked = nextState.config.autoRecoverCrashedTabs !== false;
    this.toggleReloadHeavy.checked = nextState.config.reloadHeavy !== false;
    this.toggleHubAlerts.checked = nextState.config.hubAlerts !== false;
    this.drawGoodNews(nextState.config.goodNews);
    this.selectControlBridge.value = nextState.config.controlBridge ?? 'off';
    const showSettingsModal =
      nextState.modalOpen &&
      this.settingsOpen &&
      !this.pendingDeleteGame &&
      !this.metricsModalOpen &&
      !this.hunteraAlertsModalOpen &&
      !this.timersModalOpen &&
      !this.addGameWindow.isOpen;
    this.renderTimersButton(nextState);
    if (this.timersModalOpen) {
      this.renderTimersList(nextState);
    }
    if (showSettingsModal && !wasModalOpen) {
      if (!this.gameDraft || this.profileDrafts.length === 0) {
        this.initModalDrafts(nextState);
      }
      this.renderExtensionsEditor();
      this.modalEl.classList.remove('hidden');
      this.modalTabs.find(({ id }) => id === this.activeModalTab)?.tab.focus();
    } else if (!showSettingsModal && wasModalOpen) {
      this.modalEl.classList.add('hidden');
      if (!this.pendingDeleteGame && !this.metricsModalOpen) {
        this.gameDraft = null;
        this.profileDrafts = [];
      }
    } else if (showSettingsModal) {
      this.renderExtensionsEditor();
      this.modalEl.classList.remove('hidden');
    } else {
      this.modalEl.classList.add('hidden');
    }
    // Keeps Tab inside the open window.
    for (const el of this.behindModalEls) el.inert = nextState.modalOpen;
    this.confirmDeleteModalEl.classList.toggle('hidden', !this.pendingDeleteGame);
    this.metricsModalEl.classList.toggle('hidden', !this.metricsModalOpen);
    if (this.lastMetrics) {
      this.updatePerTabMetricsUI(this.lastMetrics);
      if (this.metricsModalOpen) {
        this.renderMetricsModal(this.lastMetrics);
      }
    }
  }

  private renderGameTabs(
    state: ViewerStateSnapshot,
    activeGame: GameConfig | undefined,
  ): void {
    const tr = this.tr();
    // Fixed Lives tab pinned on the left outside the scrollable games strip
    const openLivesCount = state.lives.openChannelIds.length;
    const hiddenTabs = state.config.hiddenTabs ?? [];
    const livesHidden = hiddenTabs.includes('lives');
    const catalogHidden = hiddenTabs.includes('catalog');
    this.btnLivesTab.classList.toggle('hidden', livesHidden);
    this.btnCatalogTab.classList.toggle('hidden', catalogHidden);
    this.toggleShowLives.checked = !livesHidden;
    this.toggleShowCatalog.checked = !catalogHidden;
    this.btnLivesTab.classList.toggle('active', state.activeSection === 'lives');
    for (const [section, tab] of [['home', this.btnHomeTab], ['profile', this.btnProfileTab], ['catalog', this.btnCatalogTab], ['lives', this.btnLivesTab]] as const) {
      if (state.activeSection === section) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    }
    this.btnLivesTab.title =
      openLivesCount > 0
        ? tr.livesTabTooltipOpen(openLivesCount)
        : tr.livesTabTooltipIdle;
    this.livesTabBadgeEl.textContent = String(openLivesCount);
    this.livesTabBadgeEl.classList.toggle('hidden', openLivesCount === 0);

    this.refreshGameTabs(state, activeGame);
  }

  /** State arrives many times a minute: rebuild only on real changes, so a click never lands on a replaced row. */
  private refreshGameTabs(state: ViewerStateSnapshot, activeGame: GameConfig | undefined): void {
    const signature = JSON.stringify([
      state.config.language,
      state.config.games.map((g) => [g.id, g.name, g.profileIds]),
      state.config.profiles.map((p) => [p.id, p.label]),
      state.activeSection,
      activeGame?.id,
      state.focusedProfileId,
    ]);
    // Never rebuilt while a name is being typed in it.
    if (signature !== this.gameTabsSignature && !this.sidebarRenaming) {
      this.gameTabsSignature = signature;
      this.buildGameTabs(state, activeGame);
    }
    for (const row of this.gameTabsEl.querySelectorAll<HTMLElement>('.account-tab')) {
      const game = state.config.games.find((g) => g.id === row.dataset.accountGame);
      if (!game) continue;
      const line = describeAccount(state, game, row.dataset.accountProfile as ProfileId);
      if (row.dataset.tone !== line.tone) row.dataset.tone = line.tone;
      const title = [line.status, ...line.facts].join(' · ');
      if (row.title !== title) row.title = title;
      const rate = row.querySelector('.account-tab-rate');
      // A stopped account says so in place of a number: the color is never the only sign.
      const rateText = line.tone === 'danger' || line.tone === 'warn' ? line.status.toLocaleLowerCase() : line.rate;
      if (rate && rate.textContent !== rateText) rate.textContent = rateText;
    }
  }

  /** The game row shows every account side by side; an account row opens that one in full. */
  private openGame(gameId: string, profileId: ProfileId | null): void {
    this.runAction(this.api.switchGame(gameId, profileId));
  }

  /** The game's own logo; a game added by link, or one without a logo here, gets its first letter. */
  private gameLogo(game: GameConfig): HTMLElement {
    const letter = document.createElement('span');
    letter.className = 'game-tab-logo';
    letter.setAttribute('aria-hidden', 'true');
    letter.textContent = game.name.trim().charAt(0).toLocaleUpperCase();
    if (/^[a-z0-9]+$/.test(game.id)) {
      const img = document.createElement('img');
      img.alt = '';
      img.draggable = false;
      img.addEventListener('load', () => {
        letter.textContent = '';
        letter.classList.add('has-image');
        letter.append(img);
      });
      img.src = `./logos/${game.id}.webp`;
    }
    return letter;
  }

  /** An account row holds two buttons: open the account, and rename it (pencil or F2). */
  private createAccountTab(state: ViewerStateSnapshot, game: GameConfig, profileId: ProfileId, gameActive: boolean): HTMLElement {
    const row = document.createElement('div');
    row.className = `account-tab${game.id === state.activeGameId ? ' of-active' : ''}`;
    row.dataset.accountGame = game.id;
    row.dataset.accountProfile = profileId;
    row.classList.toggle('active', gameActive && state.focusedProfileId === profileId);
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'account-tab-open';
    const name = document.createElement('span');
    name.className = 'account-tab-name';
    name.textContent = profileLabel(state, profileId);
    const rate = document.createElement('span');
    rate.className = 'account-tab-rate';
    open.append(name, rate);
    open.addEventListener('click', () => this.openGame(game.id, profileId));
    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'account-tab-edit';
    edit.append(icon('edit'));
    edit.title = L`Mudar nome (F2)`;
    edit.setAttribute('aria-label', `${L`Mudar nome (F2)`}: ${profileLabel(state, profileId)}`);
    edit.addEventListener('click', () => this.renameFromSidebar(row));
    row.append(open, edit);
    return row;
  }

  private sidebarRenaming = false;

  private renameFromSidebar(row: HTMLElement): void {
    const state = this.state;
    const open = row.querySelector<HTMLElement>('.account-tab-open');
    const profileId = row.dataset.accountProfile as ProfileId | undefined;
    if (!state || !open || !profileId || this.sidebarRenaming) return;
    this.sidebarRenaming = true;
    const nick = row.dataset.accountGame === 'pokeidle' ? (state.pokeIdleSummary.profiles[profileId]?.nick ?? null) : null;
    openRenameField({
      anchor: open,
      state,
      profileId,
      nick,
      api: this.api,
      run: (action) => this.runAction(action),
      onClose: (saved) => {
        this.sidebarRenaming = false;
        if (saved) confirmRenamed(open);
        else open.focus();
        if (this.state) this.refreshGameTabs(this.state, findActiveGame(this.state));
      },
    });
  }

  /** F2 renames the account whose sidebar row has the focus, or the one on screen. */
  private renameWithF2(): boolean {
    const state = this.state;
    if (!state) return false;
    const fromFocus = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.account-tab');
    const game = findActiveGame(state);
    const row =
      fromFocus ??
      (state.focusedProfileId && game
        ? this.gameTabsEl.querySelector<HTMLElement>(`.account-tab[data-account-game="${game.id}"][data-account-profile="${state.focusedProfileId}"]`)
        : null);
    if (!row) return false;
    this.renameFromSidebar(row);
    return true;
  }

  private buildGameTabs(state: ViewerStateSnapshot, activeGame: GameConfig | undefined): void {
    const tr = this.tr();
    const prevScrollTop = this.gameTabsEl.scrollTop;
    this.gameTabsEl.textContent = '';

    const canRemoveTab = state.config.games.length > 1;
    let activeTabEl: HTMLElement | null = null;
    state.config.games.forEach((game, index) => {
      const tab = document.createElement('div');
      tab.className = 'game-tab';
      tab.setAttribute('role', 'button');
      tab.tabIndex = 0;
      tab.dataset.gameTab = game.id;
      const isActive = state.activeSection === 'games' && game.id === activeGame?.id;
      if (isActive) {
        tab.classList.add('active');
        tab.setAttribute('aria-current', 'page');
        activeTabEl = tab;
      }
      const shortcutHint = index < 9 ? ` (Ctrl+${index + 1})` : '';
      const baseTitle = tr.gameTabTitle(game.name, game.profileIds.length, shortcutHint);
      tab.dataset.baseTitle = baseTitle;
      tab.title = baseTitle;

      const name = document.createElement('span');
      name.className = 'game-tab-name';
      name.textContent = game.name;

      const endSlot = document.createElement('span');
      endSlot.className = 'game-tab-end';

      const badge = document.createElement('span');
      badge.className = 'game-tab-badge';
      badge.textContent = String(game.profileIds.length);
      endSlot.appendChild(badge);

      if (canRemoveTab) {
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'game-tab-close';
        closeBtn.append(icon('close'));
        closeBtn.title = tr.tabRemoveTitle(game.name);
        closeBtn.setAttribute('aria-label', tr.tabRemoveTitle(game.name));
        closeBtn.addEventListener('click', (event) => {
          event.stopPropagation();
          this.runAction(this.openDeleteGameConfirm(game));
        });
        endSlot.appendChild(closeBtn);
      }

      tab.append(this.gameLogo(game), name, endSlot);

      tab.addEventListener('click', () => {
        this.openGame(game.id, null);
      });
      tab.addEventListener('keydown', (event) => {
        // The "×" inside has its own key press.
        if (event.target === tab && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          this.openGame(game.id, null);
        }
      });

      // Drag-and-drop tab reordering
      tab.draggable = true;
      tab.addEventListener('dragstart', (event) => {
        this.draggedGameId = game.id;
        tab.classList.add('is-dragging');
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', game.id);
        }
      });
      tab.addEventListener('dragover', (event) => {
        if (!this.draggedGameId || this.draggedGameId === game.id) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
        tab.classList.add('is-drop-target');
      });
      tab.addEventListener('dragleave', () => {
        tab.classList.remove('is-drop-target');
      });
      tab.addEventListener('drop', (event) => {
        event.preventDefault();
        tab.classList.remove('is-drop-target');
        const sourceId = this.draggedGameId;
        this.draggedGameId = null;
        if (!sourceId || sourceId === game.id || !this.state) return;
        const ids = this.state.config.games.map((g) => g.id);
        const fromIdx = ids.indexOf(sourceId);
        const toIdx = ids.indexOf(game.id);
        if (fromIdx < 0 || toIdx < 0) return;
        ids.splice(fromIdx, 1);
        ids.splice(toIdx, 0, sourceId);
        this.runAction(this.api.reorderGames(ids));
      });
      tab.addEventListener('dragend', () => {
        this.draggedGameId = null;
        tab.classList.remove('is-dragging');
        for (const el of this.gameTabsEl.querySelectorAll('.is-drop-target')) {
          el.classList.remove('is-drop-target');
        }
      });

      this.gameTabsEl.appendChild(tab);
      if (game.launchMode !== 'external' && game.profileIds.length > 1) {
        this.gameTabsEl.append(...game.profileIds.map((id) => this.createAccountTab(state, game, id, isActive)));
      }
    });

    this.gameTabsEl.scrollTop = prevScrollTop;
    const currentGameKey = state.activeSection === 'games' ? (activeGame?.id ?? null) : null;
    if (currentGameKey !== this.lastRenderedGameId) {
      this.lastRenderedGameId = currentGameKey;
      if (activeTabEl) {
        const targetTab = activeTabEl as HTMLElement;
        requestAnimationFrame(() => {
          targetTab.scrollIntoView({
            block: 'nearest',
            inline: 'nearest',
          });
        });
      }
    }
  }

  private renderGlobalControls(
    state: ViewerStateSnapshot,
    activeGame: GameConfig | undefined,
  ): void {
    const tr = this.tr();
    const isLives = state.activeSection === 'lives';
    const isGames = state.activeSection === 'games';
    const isLight = state.config.theme === 'light';
    const sunIcon = this.themeToggleIconEl.querySelector('.icon-theme-sun');
    const moonIcon = this.themeToggleIconEl.querySelector('.icon-theme-moon');
    sunIcon?.classList.toggle('hidden', isLight);
    moonIcon?.classList.toggle('hidden', !isLight);
    this.btnThemeToggle.title = isLight
      ? tr.themeToDarkTitle
      : tr.themeToLightTitle;

    const update = state.update;
    this.modalAppVersionEl.textContent = `v${update.currentVersion}`;
    const hasUpdate =
      update.status === 'available' ||
      update.status === 'downloading' ||
      update.status === 'ready';
    this.btnUpdateApp.classList.remove('hidden');
    this.btnUpdateApp.classList.toggle('ctrl-btn--update', hasUpdate);
    this.btnUpdateApp.classList.toggle('ctrl-btn--version', !hasUpdate);
    this.btnUpdateApp.disabled = update.status === 'downloading' || update.status === 'checking';

    this.btnNewVersion.classList.toggle('hidden', !state.newVersionReady);
    this.btnTopUpdate.classList.toggle('hidden', !hasUpdate);
    this.btnTopUpdate.disabled = update.status === 'downloading';

    if (update.status === 'checking') {
      this.updateAppLabelEl.textContent = tr.updateChecking;
      this.btnUpdateApp.title = tr.updateCheckingTitle;
    } else if (update.status === 'downloading') {
      this.updateAppLabelEl.textContent = `${update.downloadPercent}%`;
      this.topUpdateLabelEl.textContent = tr.topUpdateDownloading(update.downloadPercent);
      const downloadingTitle = tr.updateDownloadingTitle(
        update.latestVersion ?? '',
        update.downloadPercent,
      );
      this.btnUpdateApp.title = downloadingTitle;
      this.btnTopUpdate.title = downloadingTitle;
    } else if (update.status === 'ready') {
      const ver = update.latestVersion ?? '';
      this.updateAppLabelEl.textContent = tr.updateInstall(ver);
      this.topUpdateLabelEl.textContent = tr.topUpdateInstall(ver);
      this.btnUpdateApp.title = tr.updateInstallTitle;
      this.btnTopUpdate.title = tr.updateInstallTitle;
    } else if (update.status === 'available' && update.latestVersion) {
      const own = update.canInstall;
      this.updateAppLabelEl.textContent = own ? L`Atualizar` : tr.updateAvailable(update.latestVersion);
      this.topUpdateLabelEl.textContent = own ? L`Atualizar` : tr.topUpdateAvailable(update.latestVersion);
      const availableTitle = own ? L`Baixa a v${update.latestVersion} e reabre o MithHub. Contas e logins continuam.` : tr.updateAvailableTitle(update.latestVersion);
      this.btnUpdateApp.title = availableTitle;
      this.btnTopUpdate.title = availableTitle;
      if (this.lastNotifiedUpdateVersion !== update.latestVersion) {
        this.lastNotifiedUpdateVersion = update.latestVersion;
        this.showToast(own ? L`Saiu a v${update.latestVersion} do MithHub. Clique em Atualizar quando quiser.` : tr.updateAvailableToast(update.latestVersion), 'info', 9000);
      }
    } else {
      this.updateAppLabelEl.textContent = `v${update.currentVersion}`;
      this.btnUpdateApp.title = tr.updateCurrentTitle(update.currentVersion);
    }
    this.btnCheckUpdates.disabled = update.status === 'checking' || update.status === 'downloading';
    this.btnCheckUpdates.textContent =
      update.status === 'checking'
        ? tr.checkUpdatesChecking
        : update.status === 'downloading'
          ? tr.checkUpdatesDownloading(update.downloadPercent)
          : update.status === 'available' && update.latestVersion
            ? update.canInstall ? L`Atualizar` : tr.checkUpdatesAvailable(update.latestVersion)
            : tr.checkUpdatesBtn;

    const supportsGameLives =
      isGames &&
      !state.config.hiddenTabs?.includes('lives') &&
      activeGame !== undefined &&
      (activeGame.id === 'pokeidle' ||
        activeGame.id === 'farmricochet' ||
        activeGame.id === 'uoidle' ||
        activeGame.id === 'pokeaway' ||
        activeGame.id === 'misterfc' ||
        activeGame.id === 'mineidle');
    const isHunteraActive = isGames && isHunteraGame(activeGame);
    const isMisterFcActive = isGames && isMisterFcGame(activeGame);
    const supportsNativeEco = isHunteraActive || isMisterFcActive;
    this.viewSegEl?.classList.toggle('hidden', !isGames || !state.summaryAvailable);
    this.btnViewGames.textContent = L`Jogos`;
    this.btnGameSummary.textContent = L`Eco`;
    this.btnUltraEco.textContent = L`Ultra Eco`;
    this.btnUltraEco.title = L`O nível mais leve, só para este jogo: os números, sem animações e com leituras mais espaçadas. No PokeIdle, liga a ULTRA Economia do jogo depois de 2 minutos, recarregando uma conta por vez. Ao sair, volta como estava.`;
    this.btnGameSummary.title = L`Só para este jogo: mostra os resultados e para de desenhar as contas. No PokeIdle, liga a ULTRA Economia do jogo depois de 2 minutos, recarregando uma conta por vez. Ao sair, volta como estava.`;
    this.btnUltraEco.classList.toggle('hidden', !hasEcoLevels(activeGame));
    this.btnViewGames.setAttribute('aria-pressed', String(!state.summaryActive));
    const ultra = ecoLevelOf(state.config, state.activeGameId) === 'ultra';
    this.btnGameSummary.setAttribute('aria-pressed', String(state.summaryActive && !ultra));
    this.btnUltraEco.setAttribute('aria-pressed', String(state.summaryActive && ultra));
    this.btnAccounts.textContent = L`Contas`;
    this.btnAccounts.title = L`Escolher as contas deste jogo em Configurar`;
    this.btnAccounts.classList.toggle('hidden', !isGames || !activeGame);
    this.profileTogglesEl.classList.toggle('hidden', !isGames);
    this.btnGameLoadLives.classList.toggle('hidden', !supportsGameLives);
    this.btnHunteraEcoAll.classList.toggle('hidden', !supportsNativeEco);
    const globalDiscordOn = Boolean(state.hunteraEco?.alerts?.discordWebhookEnabled);
    this.btnGlobalAlerts.classList.toggle('ctrl-btn--discord-on', globalDiscordOn);
    this.btnHunteraAlertsCfg.classList.toggle('hidden', !isHunteraActive);
    this.dividerGameLivesEl.classList.toggle('hidden', !supportsNativeEco);
    if (supportsGameLives && activeGame) {
      this.btnGameLoadLives.title = tr.gameLivesBtnTitle(activeGame.name);
    }
    if (isHunteraActive && activeGame) {
      const allEco =
        activeGame.profileIds.length > 0 &&
        activeGame.profileIds.every((pid) => state.hunteraEco?.profiles[pid]?.enabled === true);
      this.hunteraEcoAllLabelEl.textContent = allEco
        ? tr.hunteraEcoAllExitBtn
        : tr.hunteraEcoAllBtn;
      this.btnHunteraEcoAll.classList.toggle('ctrl-btn--eco-active', allEco);

      const discordOn = state.hunteraEco?.alerts.discordWebhookEnabled === true;
      this.hunteraAlertsCfgLabelEl.textContent = discordOn
        ? L`Discord ligado`
        : tr.hunteraEcoAlertsCfgBtn;
      this.btnHunteraAlertsCfg.classList.toggle('ctrl-btn--discord-on', discordOn);

      const ecoConnected = activeGame.profileIds
        .map((pid) => state.hunteraEco?.profiles[pid])
        .filter((p): p is HunteraEcoProfileSnapshot => Boolean(p && p.enabled && p.status === 'connected'));
      if (ecoConnected.length >= 2) {
        const totals = hunteraLiveTotals(ecoConnected);
        const sign = totals.profitPerHour >= 0 ? '+' : '';
        this.hunteraMultiSummaryEl.textContent = `${totals.hunting}/${ecoConnected.length} · ${formatCompactNumber(totals.xpPerHour)} XP/h · ${sign}${formatCompactNumber(totals.profitPerHour)} gp/h`;
        this.hunteraMultiSummaryEl.classList.remove('hidden');
      } else {
        this.hunteraMultiSummaryEl.classList.add('hidden');
      }
    } else if (isMisterFcActive && activeGame) {
      const allEco =
        activeGame.profileIds.length > 0 &&
        activeGame.profileIds.every((pid) => state.misterfcEco?.profiles[pid]?.enabled === true);
      this.hunteraEcoAllLabelEl.textContent = allEco
        ? tr.hunteraEcoAllExitBtn
        : tr.hunteraEcoAllBtn;
      this.btnHunteraEcoAll.classList.toggle('ctrl-btn--eco-active', allEco);

      const mfcConnected = activeGame.profileIds
        .map((pid) => state.misterfcEco?.profiles[pid])
        .filter((p): p is MisterFcEcoProfileSnapshot => Boolean(p && p.enabled && p.status === 'connected'));
      if (mfcConnected.length >= 2) {
        const totalCoins = mfcConnected.reduce((s, p) => s + p.wallet.coins, 0);
        const totalTrain = mfcConnected.reduce((s, p) => s + p.training.used, 0);
        this.hunteraMultiSummaryEl.textContent = `${mfcConnected.length}× Eco · ${formatCompactNumber(totalCoins)} Coins · ${L`${totalTrain} em treino`}`;
        this.hunteraMultiSummaryEl.classList.remove('hidden');
      } else {
        this.hunteraMultiSummaryEl.classList.add('hidden');
      }
    } else {
      this.hunteraMultiSummaryEl.classList.add('hidden');
    }
    const hasFocus = isLives
      ? state.lives.focusedChannelId !== null
      : state.focusedProfileId !== null;
    this.btnExitFocus.classList.toggle('hidden', !hasFocus);
    this.dividerGamesActionsEl.classList.toggle('hidden', !isGames);
    const isExternalGame = isGames && activeGame?.launchMode === 'external';
    const gameDrawn = isGames && !isExternalGame && !state.summaryActive;
    this.btnLayout.classList.toggle('hidden', !gameDrawn || hasFocus);
    this.btnReloadAll.classList.toggle('hidden', !isGames || isExternalGame);
    this.zoomGroupEl.classList.toggle('hidden', !gameDrawn);
    this.btnGlobalMute.classList.toggle('hidden', !isGames);

    if (!isGames) return;

    this.renderProfileToggles(state, activeGame);

    if (activeGame) {
      const allowedLayouts = getAllowedLayoutsForCount(activeGame.profileIds.length);
      const layoutInfo = tr.layouts[activeGame.layoutMode] ?? {
        short: activeGame.layoutMode,
        full: activeGame.layoutMode,
      };
      this.layoutLabelEl.textContent = layoutInfo.short;
      this.btnLayout.disabled = allowedLayouts.length <= 1;
      this.btnLayout.title =
        allowedLayouts.length > 1
          ? tr.layoutTitleSwitch(layoutInfo.full)
          : tr.layoutTitleFixed(layoutInfo.full);

      const zoom = getActiveGameZoom(state, activeGame.id);
      this.zoomLabelEl.textContent = formatZoomPercent(zoom);
      this.btnZoomOut.disabled = zoom <= ZOOM_MIN;
      this.btnZoomIn.disabled = zoom >= ZOOM_MAX;
    } else {
      this.btnLayout.disabled = true;
      this.zoomLabelEl.textContent = '100%';
    }

    const muted = state.config.globalMuted;
    const soundOnIcon = this.globalMuteIconEl.querySelector('.icon-sound-on');
    const soundOffIcon = this.globalMuteIconEl.querySelector('.icon-sound-off');
    soundOnIcon?.classList.toggle('hidden', muted);
    soundOffIcon?.classList.toggle('hidden', !muted);
    this.globalMuteLabelEl.textContent = muted ? tr.mutedLabel : tr.soundLabel;
    this.btnGlobalMute.title = muted
      ? tr.globalMuteTitleOn
      : tr.globalMuteTitleOff;
  }

  private renderProfileToggles(
    state: ViewerStateSnapshot,
    activeGame: GameConfig | undefined,
  ): void {
    this.profileTogglesEl.textContent = '';
    if (!activeGame) return;

    // Accounts are chosen in Configurar (button "Contas"); only the rules warning stays here.
    const used = activeGame.profileIds.length;
    if (activeGame.maxProfiles !== undefined && used > activeGame.maxProfiles) {
      const warning = document.createElement('span');
      warning.className = 'profile-limit-warning';
      warning.textContent = L`${used} contas, limite ${activeGame.maxProfiles}`;
      warning.title = L`Limite de contas por pessoa em ${activeGame.name}: ${activeGame.maxProfiles}. Você usa ${used}. Desligue as extras para não arriscar suas contas.`;
      this.profileTogglesEl.appendChild(warning);
    }
  }

  private toggleProfileInActiveGame(game: GameConfig, profileId: ProfileId): void {
    if (!this.state) return;
    const isCurrentlyOn = game.profileIds.includes(profileId);
    let nextProfileIds: ProfileId[];

    if (isCurrentlyOn) {
      if (game.profileIds.length <= 1) {
        this.showToast(this.tr().toastKeepOneProfile);
        return;
      }
      nextProfileIds = game.profileIds.filter((id) => id !== profileId);
    } else {
      const maxAllowed = game.maxProfiles ?? 4;
      if (game.profileIds.length >= maxAllowed) {
        this.showToast(this.tr().toastMaxProfiles(maxAllowed));
        return;
      }
      const order = new Map(this.state.config.profiles.map((p, idx) => [p.id, idx]));
      nextProfileIds = [...game.profileIds, profileId].sort(
        (a, b) => (order.get(a) ?? 99) - (order.get(b) ?? 99),
      );
    }

    const allowedLayouts = getAllowedLayoutsForCount(nextProfileIds.length);
    const nextLayout = allowedLayouts.includes(game.layoutMode)
      ? game.layoutMode
      : getDefaultLayoutForCount(nextProfileIds.length);

    this.runAction(
      this.api.updateGame({
        ...game,
        profileIds: nextProfileIds,
        layoutMode: nextLayout,
      }),
    );
  }

  /** Finds who is live and opens up to the chosen limit; with a game, only its partners. */
  private loadOnlineLives(gameId?: string): void {
    if (this.isLoadingOnlineLives) return;
    this.isLoadingOnlineLives = true;
    this.updateLivesLoadButtonState();
    this.runAction(
      this.api
        .livesLoadOnline(gameId)
        .then((result) => {
          if (result.message) {
            this.showToast(result.message, result.openedCount > 0 || result.liveFoundCount > 0 ? 'info' : 'error');
          }
        })
        .finally(() => {
          this.isLoadingOnlineLives = false;
          this.updateLivesLoadButtonState();
        }),
      L`Erro ao carregar lives online.`,
    );
  }

  private updateLivesLoadButtonState(): void {
    const tr = this.tr();
    const busy = this.isLoadingOnlineLives || Boolean(this.state?.lives.isDiscovering);
    this.btnGameLoadLives.disabled = busy;
    this.gameLoadLivesLabelEl.textContent = busy ? tr.gameLivesSearching : tr.gameLivesBtn;
    this.livesView.setSearching(busy);
  }

  /** Over the videos: the page has all of this and more, so the bar steps aside when the page is up. */
  private renderLivesToolbar(state: ViewerStateSnapshot): void {
    this.updateLivesLoadButtonState();
    this.livesToolbarEl.classList.toggle('hidden', state.activeSection !== 'lives' || livesPageShown(state));
    for (const btn of this.livesModeButtons) {
      btn.setAttribute('aria-pressed', String(btn.dataset.liveMode === state.lives.layoutMode));
    }
  }

  private renderLivesWorkspace(state: ViewerStateSnapshot): void {
    const { lives } = state;
    const rects = state.modalOpen || lives.catalogOpen ? [] : lives.panelRects;
    // Redrawn only when something in the headers changes, so a button keeps the keyboard between updates.
    const signature = `lives:${JSON.stringify([rects, lives.focusedChannelId, rects.map((rect) => ({ ...lives.panels[rect.channelId], title: null })), this.currentLanguage])}`;
    if (signature === this.panelHeadersSignature) return;
    this.panelHeadersSignature = signature;
    this.panelLayerEl.replaceChildren(...rects.map((rect) => this.buildLivePanelCell(lives, rect)));
  }

  private buildLivePanelCell(lives: LivesSnapshot, rect: LivePanelRect): HTMLElement {
    const panel = lives.panels[rect.channelId];
    const isFocused = lives.focusedChannelId === rect.channelId;
    const hasError = Boolean(panel?.isCrashed || panel?.errorText);
    const platform: LivePlatform = panel?.platform ?? 'twitch';

    const cell = document.createElement('div');
    cell.className = 'panel-cell';
    if (isFocused) cell.classList.add('panel-cell--focused');
    if (hasError) cell.classList.add('panel-cell--error');
    if (rect.width < 420) cell.classList.add('panel-cell--compact-live');
    cell.style.setProperty('--panel-accent', platform === 'twitch' ? '#9146ff' : '#53fc18');
    cell.style.left = `${rect.x}px`;
    cell.style.top = `${rect.y}px`;
    cell.style.width = `${rect.width}px`;
    cell.style.height = `${rect.height}px`;

    const header = document.createElement('div');
    header.className = hasError ? 'panel-header panel-header--error' : 'panel-header';
    header.style.height = `${rect.headerHeight}px`;

    const left = document.createElement('div');
    left.className = 'panel-header-left';

    const platPill = document.createElement('span');
    platPill.className = `live-platform-pill live-platform-pill--${platform}`;
    platPill.textContent = platform === 'twitch' ? 'Twitch' : 'Kick';

    const nameEl = document.createElement('span');
    nameEl.className = 'panel-profile-name';
    nameEl.textContent = panel?.name ?? rect.channelId;
    nameEl.title = panel?.url ?? '';

    left.append(platPill, nameEl);

    for (const gid of (panel?.gameIds ?? []).filter((id) => id !== 'manual')) {
      left.appendChild(createGameBadgePill(gid));
    }

    if (panel?.playerStatus === 'paused' || panel?.playerStatus === 'player-muted') {
      const warnPill = document.createElement('span');
      warnPill.className = 'panel-muted-pill';
      warnPill.textContent = panel.playerStatus === 'paused' ? L`Parada` : L`Muda no site`;
      warnPill.title = L`Abra a live na tela inteira para conferir o player`;
      left.appendChild(warnPill);
    }

    const actions = document.createElement('div');
    actions.className = 'panel-actions';

    actions.appendChild(
      this.createPanelMetricsPill(
        panel?.name ?? rect.channelId,
        this.lastMetrics?.byLive[rect.channelId],
        'data-live-metrics',
        rect.channelId,
      ),
    );

    if (!isFocused) {
      actions.appendChild(
        createPanelButton(
          panel?.points != null ? L`${formatCompactNumber(panel.points)} pontos` : L`Ver com chat`,
          L`Abre a live com o chat ao lado, para assistir ou trocar pontos`,
          'panel-btn--eco',
          () => this.runAction(this.api.livesSetFocused(rect.channelId)),
        ),
      );
    }

    actions.appendChild(
      createPanelButton(
        icon('pin'),
        panel?.pinned ? L`Tirar dos favoritos` : L`Fixar nos favoritos`,
        panel?.pinned ? 'panel-btn--pin panel-btn--secondary is-pinned' : 'panel-btn--pin panel-btn--secondary',
        () => {
          this.runAction(this.api.livesTogglePin(rect.channelId));
        },
      ),
    );

    actions.appendChild(
      createPanelButton(
        icon(panel?.isMuted ? 'soundOff' : 'sound'),
        panel?.isMuted ? L`Ligar o som` : L`Silenciar`,
        panel?.isMuted ? 'panel-btn--muted' : null,
        () => {
          this.runAction(this.api.livesToggleMute(rect.channelId));
        },
      ),
    );

    actions.appendChild(
      createPanelButton(icon('reload'), L`Recarregar`, 'panel-btn--secondary', () => {
        this.runAction(this.api.livesReloadChannel(rect.channelId));
      }),
    );

    actions.appendChild(
      createPanelButton(icon('external'), L`Abrir no navegador`, 'panel-btn--secondary', () => {
        this.runAction(this.api.livesOpenExternal(rect.channelId), L`Erro ao abrir no navegador.`);
      }),
    );

    actions.appendChild(
      createPanelButton(
        icon(isFocused ? 'restore' : 'expand'),
        isFocused ? L`Sair da tela inteira (Esc)` : L`Ver na tela inteira, com chat`,
        isFocused ? 'panel-btn--active' : null,
        () => {
          this.runAction(this.api.livesSetFocused(isFocused ? null : rect.channelId));
        },
      ),
    );

    actions.appendChild(
      createPanelButton(icon('close'), L`Fechar live`, 'panel-btn--close', () => {
        this.runAction(this.api.livesCloseChannel(rect.channelId));
      }),
    );

    header.append(left, actions);
    cell.appendChild(header);
    return cell;
  }

  private externalSignature = '';

  private renderExternalGameCard(state: ViewerStateSnapshot, game: GameConfig): void {
    const signature = JSON.stringify([document.documentElement.lang, game, state.config.profiles]);
    if (signature === this.externalSignature) return;
    this.externalSignature = signature;
    const tr = this.tr();
    this.externalGameNameEl.textContent = game.name;
    this.externalGameUrlEl.textContent = game.url;
    this.externalGameDescEl.textContent =
      game.id === 'farmricochet'
        ? tr.externalDescFarm
        : tr.externalDescGeneric;

    const count = game.profileIds.length;
    const layoutInfo = tr.layouts[game.layoutMode]?.short ?? game.layoutMode;
    this.btnExternalLaunchGrid.textContent =
      count <= 1
        ? tr.externalLaunchSingle(this.state?.config.profiles.find((p) => p.id === game.profileIds[0])?.label ?? game.name)
        : tr.externalLaunchGrid(layoutInfo, count);

    const profileMap = new Map(state.config.profiles.map((p) => [p.id, p]));
    this.externalGameProfilesEl.textContent = '';
    this.externalGameProfilesEl.classList.toggle('hidden', count <= 1);
    for (const pid of game.profileIds) {
      const prof = profileMap.get(pid);
      const shortTag = prof?.label ?? pid;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-sm';
      const browserHint = prof?.chromeProfileHint ? ` · ${prof.chromeProfileHint}` : '';
      btn.textContent = tr.externalOpenOnly(shortTag, browserHint);
      btn.title = prof
        ? tr.externalOpenOnlyTitle(game.name, prof.label, prof.chromeProfileHint ?? '')
        : tr.externalOpenOnly(shortTag, '');
      btn.addEventListener('click', () => {
        this.runAction(
          this.api.openGameInExternalBrowser(game.id, pid, false).then((res) => {
            this.showToast(res.message, res.isolated ? 'info' : 'error');
          }),
        );
      });
      this.externalGameProfilesEl.appendChild(btn);
    }
  }

  private renderPanelHeaders(
    state: ViewerStateSnapshot,
    activeGame: GameConfig | undefined,
  ): void {
    const savedScrolls = new Map<string, number>();
    this.panelLayerEl
      .querySelectorAll<HTMLElement>('[data-eco-scroll]')
      .forEach((el) => {
        const pid = el.dataset.ecoScroll;
        if (pid) savedScrolls.set(pid, el.scrollTop);
      });

    const simple = this.showsNumbers(state, activeGame);
    if (simple && activeGame) {
      const view = this.ensureSimpleView();
      const rects = state.panelRects;
      const y = Math.min(...rects.map((r) => r.y));
      const style = getComputedStyle(document.body);
      const size = (name: string): number => parseFloat(style.getPropertyValue(name)) || 0;
      // The cards use everything beside the menu and the panel, also when the layout leaves cells empty.
      const x = size('--sidebar-width');
      const area = {
        x,
        y,
        width: this.panelLayerEl.clientWidth - x - (state.sidePanelOpen ? size('--side-panel-width') : 0),
        height: Math.max(Math.max(...rects.map((r) => r.y + r.height)) - y, this.panelLayerEl.clientHeight - y - size('--bottom-bar-height')),
      };
      if (this.panelLayerEl.firstChild !== view.root || this.panelLayerEl.childNodes.length !== 1) {
        this.panelLayerEl.replaceChildren(view.root);
      }
      this.panelHeadersSignature = '';
      view.render(state, activeGame, area);
      return;
    }

    // Rebuilding the headers under the pointer loses clicks: only redo them when something they show
    // changed. Account numbers, history and alerts are not drawn here. The economy panels count time, so
    // any news redraws them; plain headers ignore what they do not show, and a page title changes in place.
    const counting = state.summaryActive || isHunteraGame(activeGame) || isMisterFcGame(activeGame);
    const signature = JSON.stringify([
      activeGame?.id ?? null,
      {
        ...state,
        pokeIdleSummary: null,
        valorIdle: null,
        valorActions: null,
        history: null,
        attention: null,
        happenings: null,
        ...(counting
          ? {}
          : {
              totals: null,
              timers: null,
              autoHunt: null,
              lives: null,
              panels: Object.values(state.panels).flatMap((p) => (p.gameId === activeGame?.id ? [{ ...p, title: null, stillAt: null }] : [])),
            }),
      },
    ]);
    if (signature === this.panelHeadersSignature) {
      for (const el of this.panelLayerEl.querySelectorAll<HTMLElement>('[data-page-title]')) {
        const title = (activeGame && findPanelState(state, activeGame.id, el.dataset.pageTitle as ProfileId)?.title) || activeGame?.url || '';
        if (el.textContent !== title) el.textContent = title;
      }
      return;
    }
    this.panelHeadersSignature = signature;

    this.panelLayerEl.textContent = '';
    if (!activeGame) return;

    const profilesById = new Map(
      state.config.profiles.map((profile) => [profile.id, profile]),
    );

    const summaryCell = state.summaryActive ? this.buildSummaryCell(state, activeGame) : null;
    if (summaryCell) {
      this.panelLayerEl.appendChild(summaryCell);
    } else {
      for (const rect of state.panelRects) {
        this.panelLayerEl.appendChild(this.buildPanelCell(state, activeGame, rect, profilesById));
      }
    }

    if (savedScrolls.size > 0) {
      this.panelLayerEl
        .querySelectorAll<HTMLElement>('[data-eco-scroll]')
        .forEach((el) => {
          const pid = el.dataset.ecoScroll;
          if (pid && savedScrolls.has(pid)) {
            el.scrollTop = savedScrolls.get(pid) ?? 0;
          }
        });
    }
  }

  /**
   * The note about the new defaults is shown once, and only when someone can see it: the app may
   * start hidden in the tray. Reloading the panel does not show it again (kept in sessionStorage).
   */
  private showDefaultsNotice(state: ViewerStateSnapshot): void {
    const notice = state.defaultsNotice;
    if (!notice || this.defaultsNoticeShown) return;
    if (sessionStorage.getItem('defaults-notice-shown') === '1') {
      this.defaultsNoticeShown = true;
      return;
    }
    if (document.visibilityState !== 'visible') {
      if (!this.defaultsNoticeWaiting) {
        this.defaultsNoticeWaiting = true;
        document.addEventListener('visibilitychange', () => {
          if (this.state) this.showDefaultsNotice(this.state);
        });
      }
      return;
    }
    this.defaultsNoticeShown = true;
    sessionStorage.setItem('defaults-notice-shown', '1');
    const notes = [
      notice.lives ? L`O padrão agora é 2 lives. Para mudar: Lives, em "Lives ao mesmo tempo".` : null,
      notice.sound ? L`Os jogos agora começam sem som. Ligue no botão de som da barra de baixo.` : null,
    ].filter(Boolean);
    this.showToast(notes.join(' '), 'info', 9000);
  }

  private ensureSimpleView(): SimpleView {
    this.simpleView ??= new SimpleView({
      api: this.api,
      run: (action) => this.runAction(action),
      openUsage: () => this.runAction(this.openMetricsModal()),
      livesRamBytes: () => this.lastMetrics?.lives.ramBytes ?? null,
      openHome: () => this.runAction(this.api.setActiveSection('home')),
    });
    return this.simpleView;
  }

  private ecoContext(state: ViewerStateSnapshot): EcoViewContext {
    return {
      state,
      api: this.api,
      tr: this.tr(),
      eco: getEcoTranslations(this.currentLanguage),
      run: (action) => this.runAction(action),
      openAlertsModal: () => this.runAction(this.openHunteraAlertsModal()),
    };
  }

  /** `scrollKey` lets the scroll position survive the full re-render on each state update. */
  private mountEcoBody(body: HTMLElement, scrollKey: string, height: number): HTMLElement {
    body.dataset.ecoScroll = scrollKey;
    body.style.height = `${Math.max(0, height)}px`;
    return body;
  }

  /** One cell over the whole panel area, replacing the per-profile grid. */
  private buildSummaryCell(state: ViewerStateSnapshot, game: GameConfig): HTMLElement | null {
    const rects = state.panelRects;
    if (rects.length === 0) return null;
    const left = Math.min(...rects.map((r) => r.x));
    const top = Math.min(...rects.map((r) => r.y));
    const width = Math.max(...rects.map((r) => r.x + r.width)) - left;
    const height = Math.max(...rects.map((r) => r.y + r.height)) - top;
    const cell = document.createElement('div');
    cell.className = 'panel-cell';
    cell.style.left = `${left}px`;
    cell.style.top = `${top}px`;
    cell.style.width = `${width}px`;
    cell.style.height = `${height}px`;
    cell.appendChild(
      this.mountEcoBody(
        buildProfileSummary(this.ecoContext(state), game),
        `summary:${game.id}`,
        height,
      ),
    );
    return cell;
  }

  private buildPanelCell(
    state: ViewerStateSnapshot,
    activeGame: GameConfig,
    rect: PanelRect,
    profilesById: Map<ProfileId, ProfileConfig>,
  ): HTMLElement {
    const panel = findPanelState(state, activeGame.id, rect.profileId);
    const profile = profilesById.get(rect.profileId);
    const isFocused = state.focusedProfileId === rect.profileId;
    const isHuntera = isHunteraGame(activeGame);
    const isMisterFc = isMisterFcGame(activeGame);
    const eco = isHuntera ? state.hunteraEco?.profiles[rect.profileId] : undefined;
    const mfcEco = isMisterFc ? state.misterfcEco?.profiles[rect.profileId] : undefined;
    const isEcoActive = Boolean(eco?.enabled || mfcEco?.enabled);
    const ecoError =
      (Boolean(eco?.enabled) &&
        (eco?.status === 'error' ||
          eco?.status === 'auth-required' ||
          eco?.status === 'challenge-required' ||
          eco?.status === 'superseded')) ||
      (Boolean(mfcEco?.enabled) &&
        (mfcEco?.status === 'error' ||
          mfcEco?.status === 'auth-required' ||
          mfcEco?.status === 'superseded'));
    const hasError = isEcoActive ? ecoError : Boolean(panel?.isCrashed || panel?.errorText);

    const cell = document.createElement('div');
    cell.className = 'panel-cell';
    if (isFocused) {
      cell.classList.add('panel-cell--focused');
    }
    if (hasError) {
      cell.classList.add('panel-cell--error');
    }
    if (isEcoActive) {
      cell.classList.add('panel-cell--eco');
    }
    if (activeGame.accentColor) {
      cell.style.setProperty('--panel-accent', activeGame.accentColor);
    }
    cell.style.left = `${rect.x}px`;
    cell.style.top = `${rect.y}px`;
    cell.style.width = `${rect.width}px`;
    cell.style.height = `${rect.height}px`;

    const header = document.createElement('div');
    header.className = hasError ? 'panel-header panel-header--error' : 'panel-header';
    header.style.height = `${rect.headerHeight}px`;

    const left = document.createElement('div');
    left.className = 'panel-header-left';

    const tr = this.tr();
    const dot = document.createElement('span');
    dot.className = 'status-dot';
    if (isEcoActive) {
      if (ecoError) {
        dot.classList.add('status-dot--error');
        dot.title = eco?.errorMessage ?? mfcEco?.errorMessage ?? tr.hunteraEcoError;
      } else if (
        eco?.status === 'connecting' ||
        eco?.status === 'select-character' ||
        mfcEco?.status === 'connecting'
      ) {
        dot.classList.add('status-dot--loading');
        dot.title = tr.hunteraEcoConnecting;
      } else {
        dot.classList.add('status-dot--ok');
        dot.title = tr.hunteraEcoConnected;
      }
    } else if (hasError) {
      dot.classList.add('status-dot--error');
      dot.title = panel?.errorText ?? tr.panelStatusError;
    } else if (panel?.isLoading) {
      dot.classList.add('status-dot--loading');
      dot.title = tr.panelStatusLoading;
    } else {
      dot.classList.add('status-dot--ok');
      dot.title = tr.panelStatusConnected;
    }

    const profileLabel = document.createElement('span');
    profileLabel.className = 'panel-profile-name';
    profileLabel.textContent = profile?.label ?? rect.profileId;
    profileLabel.title = profile?.chromeProfileHint
      ? `${profile.label} (${profile.chromeProfileHint})`
      : profile?.label ?? rect.profileId;

    left.append(dot, profileLabel);

    if (isEcoActive && eco) {
      const title = document.createElement('span');
      title.className = 'panel-title';
      const parts: string[] = [];
      if (eco.characterName) {
        parts.push(eco.level ? `${eco.characterName} (Lv ${eco.level})` : eco.characterName);
      } else {
        parts.push('Huntera Eco');
      }
      if (eco.huntName) parts.push(eco.huntName);
      if (eco.latencyMs !== null) parts.push(`${eco.latencyMs}ms`);
      title.textContent = parts.join(' · ');
      title.title = title.textContent;
      left.append(title);
    } else if (isEcoActive && mfcEco) {
      const title = document.createElement('span');
      title.className = 'panel-title';
      const parts: string[] = [];
      if (mfcEco.clubName) {
        parts.push(mfcEco.clubTag ? `${mfcEco.clubName} [${mfcEco.clubTag}]` : mfcEco.clubName);
      } else {
        parts.push('MisterFC Eco');
      }
      if (mfcEco.trial.active && mfcEco.trial.area) parts.push(L`Várzea: ${mfcEco.trial.area}`);
      if (mfcEco.latencyMs !== null) parts.push(`${mfcEco.latencyMs}ms`);
      title.textContent = parts.join(' · ');
      title.title = title.textContent;
      left.append(title);
    } else if (hasError) {
      const errorBadge = document.createElement('span');
      errorBadge.className = 'panel-error-badge';
      errorBadge.textContent =
        panel?.errorText ?? (panel?.isCrashed ? tr.panelCrashed : tr.panelLoadError);
      errorBadge.title = errorBadge.textContent;
      left.appendChild(errorBadge);
    } else {
      const title = document.createElement('span');
      title.className = 'panel-title';
      title.dataset.pageTitle = rect.profileId;
      title.textContent = panel?.title || activeGame.url;
      title.title = panel?.url || activeGame.url;

      left.append(title);
    }

    const actions = document.createElement('div');
    actions.className = 'panel-actions';

    if (isHuntera) {
      actions.appendChild(
        createPanelButton(
          isEcoActive ? tr.hunteraEcoExitBtn : tr.hunteraEcoBtn,
          isEcoActive ? tr.hunteraEcoExitBtnTitle : tr.hunteraEcoBtnTitle,
          isEcoActive ? 'panel-btn--eco-on' : 'panel-btn--eco',
          () => {
            this.runAction(this.api.hunteraToggleEco(rect.profileId, !isEcoActive));
          },
        ),
      );
    } else if (isMisterFc) {
      actions.appendChild(
        createPanelButton(
          isEcoActive ? tr.hunteraEcoExitBtn : tr.hunteraEcoBtn,
          isEcoActive
            ? L`Sair do Modo Economia e reabrir o navegador completo do MisterFC`
            : L`Fecha a página do jogo e mostra só os números do clube`,
          isEcoActive ? 'panel-btn--eco-on' : 'panel-btn--eco',
          () => {
            this.runAction(this.api.misterfcToggleEco(rect.profileId, !isEcoActive));
          },
        ),
      );
    }

    if (!isEcoActive) {
      const panelKey = `${activeGame.id}:${rect.profileId}`;
      const panelMetricsLabel = `${profile?.label ?? rect.profileId} (${activeGame.name})`;
      actions.appendChild(
        this.createPanelMetricsPill(
          panelMetricsLabel,
          this.lastMetrics?.byPanel[panelKey],
          'data-panel-metrics',
          panelKey,
        ),
      );

      if (hasError) {
        actions.appendChild(
          createPanelButton(
            tr.panelRecover,
            tr.panelRecoverTitle,
            'panel-btn--recover',
            () => {
              this.runAction(this.api.recoverPanel(activeGame.id, rect.profileId));
            },
          ),
        );
      }

      if (panel?.hasPopup) {
        actions.appendChild(
          createPanelButton(
            tr.panelPopup,
            tr.panelPopupTitle,
            'panel-btn--popup',
            () => {
              this.runAction(this.api.focusPanelPopup(activeGame.id, rect.profileId));
            },
          ),
        );
      }

      const panelZoom = clampZoom(panel?.zoomFactor ?? 1);
      const zoomGroup = document.createElement('div');
      zoomGroup.className = 'panel-zoom-group';

      const zoomOutBtn = createPanelButton('−', tr.panelZoomOutTitle, null, () => {
        this.runAction(
          this.api.setPanelZoom(
            activeGame.id,
            rect.profileId,
            clampZoom(panelZoom - ZOOM_STEP),
          ),
        );
      });
      const zoomPctBtn = createPanelButton(
        formatZoomPercent(panelZoom),
        tr.panelZoomResetTitle,
        'panel-zoom-pct',
        () => {
          this.runAction(this.api.setPanelZoom(activeGame.id, rect.profileId, null));
        },
      );
      const zoomInBtn = createPanelButton('+', tr.panelZoomInTitle, null, () => {
        this.runAction(
          this.api.setPanelZoom(
            activeGame.id,
            rect.profileId,
            clampZoom(panelZoom + ZOOM_STEP),
          ),
        );
      });
      zoomGroup.append(zoomOutBtn, zoomPctBtn, zoomInBtn);
      actions.appendChild(zoomGroup);

      const isPanelMuted = Boolean(panel?.isMuted);
      const isEffectivelyMuted = isPanelMuted || state.config.globalMuted;
      actions.appendChild(
        createPanelButton(
          icon(isEffectivelyMuted ? 'soundOff' : 'sound'),
          isPanelMuted
            ? tr.panelUnmuteTitle
            : state.config.globalMuted
              ? tr.panelMuteGlobalTitle
              : tr.panelMuteTitle,
          isEffectivelyMuted ? 'panel-btn--muted' : null,
          () => {
            if (this.state?.config.globalMuted) {
              this.showToast(L`O som geral está desligado. Ligue na barra de baixo.`, 'info');
              return;
            }
            this.runAction(this.api.togglePanelMute(activeGame.id, rect.profileId));
          },
        ),
      );

      actions.appendChild(
        createPanelButton(icon('reload'), tr.panelReloadTitle, null, () => {
          this.runAction(this.api.reloadPanel(activeGame.id, rect.profileId));
        }),
      );

      actions.appendChild(
        createPanelButton(
          icon('external'),
          tr.panelOpenExternalTitle,
          null,
          () => {
            this.runAction(
              this.api.openProfileAccounts(rect.profileId).then((res) => {
                this.showToast(res.message, res.isolated ? 'info' : 'error');
              }),
            );
          },
        ),
      );
    }

    actions.appendChild(
      createPanelButton(
        icon(isFocused ? 'restore' : 'expand'),
        isFocused ? tr.panelRestoreGridTitle : tr.panelMaximizeTitle,
        isFocused ? 'panel-btn--active' : null,
        () => {
          this.runAction(
            this.api.setFocusedProfile(isFocused ? null : rect.profileId),
          );
        },
      ),
    );

    if (!isEcoActive && isFocused) {
      actions.appendChild(
        createPanelButton(icon('code'), tr.panelDevToolsTitle, null, () => {
          this.runAction(this.api.openPanelDevTools(activeGame.id, rect.profileId));
        }),
      );
    }

    if (activeGame.profileIds.length > 1) {
      actions.appendChild(
        createPanelButton(
          icon('close'),
          tr.panelCloseProfileTitle(profile?.label ?? rect.profileId),
          'panel-btn--close',
          () => {
            const label = profile?.label ?? rect.profileId;
            if (!window.confirm(L`Fechar ${label} em ${activeGame.name}? O jogo desta conta fecha no hub. O login continua salvo.`)) return;
            this.toggleProfileInActiveGame(activeGame, rect.profileId);
          },
        ),
      );
    }

    header.append(left, actions);
    cell.appendChild(header);

    if (isEcoActive && eco) {
      cell.appendChild(
        this.mountEcoBody(
          buildHunteraPanel(this.ecoContext(state), eco),
          eco.profileId,
          rect.height - rect.headerHeight,
        ),
      );
    } else if (isEcoActive && mfcEco) {
      cell.appendChild(
        this.mountEcoBody(
          buildMisterFcPanel(this.ecoContext(state), mfcEco),
          mfcEco.profileId,
          rect.height - rect.headerHeight,
        ),
      );
    }

    return cell;
  }

  private renderModalContent(): void {
    this.switchModalTab(this.activeModalTab);
    this.renderGamesEditor();
    this.renderProfilesEditor();
  }

  private renderGamesEditor(): void {
    if (!this.state) return;

    this.gamesListEl.textContent = '';
    for (const game of this.state.config.games) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'game-list-item';
      if (this.gameDraft?.id === game.id) {
        item.classList.add('active');
      }

      const main = document.createElement('div');
      main.className = 'game-list-item-main';

      const dot = document.createElement('span');
      dot.className = 'game-dot';
      if (game.accentColor) {
        dot.style.backgroundColor = game.accentColor;
      }

      const name = document.createElement('span');
      name.className = 'game-list-item-name';
      name.textContent = game.name;

      main.append(dot, name);

      const count = document.createElement('span');
      count.className = 'game-list-item-count';
      count.textContent = game.profileIds.length === 1 ? L`1 conta` : L`${game.profileIds.length} contas`;

      item.append(main, count);
      item.addEventListener('click', () => {
        this.loadGameDraft(game);
        this.renderGamesEditor();
      });
      this.gamesListEl.appendChild(item);
    }

    if (!this.gameDraft) return;
    const draft = this.gameDraft;

    this.gameNameInput.value = draft.name;
    this.gameUrlInput.value = draft.url;
    this.gameInviteInput.value = this.state?.config.games.find((g) => g.id === draft.id)?.inviteUrl ?? '';
    this.gameColorInput.value = draft.accentColor;
    this.gameColorHexEl.textContent = draft.accentColor;
    this.gameLaunchModeSelect.value = draft.launchMode;
    this.gameAutoOpenInput.checked = draft.autoOpenOnStart;

    this.renderLayoutOptions(draft);
    this.renderProfileCheckboxes(draft);

    const tr = this.tr();
    const canDelete = draft.id !== null && this.state.config.games.length > 1;
    this.btnDeleteGame.disabled = !canDelete;
    this.btnDeleteGame.title =
      draft.id === null
        ? tr.deleteGameSaveFirst
        : this.state.config.games.length <= 1
          ? tr.deleteGameKeepOne
          : tr.deleteGameTitle;
  }

  private renderLayoutOptions(draft: GameDraft): void {
    const tr = this.tr();
    const allowed = getAllowedLayoutsForCount(draft.profileIds.length);
    if (!allowed.includes(draft.layoutMode)) {
      draft.layoutMode = getDefaultLayoutForCount(draft.profileIds.length);
    }

    this.gameLayoutSelect.textContent = '';
    for (const mode of allowed) {
      const option = document.createElement('option');
      option.value = mode;
      option.textContent = tr.layouts[mode].full;
      option.selected = draft.layoutMode === mode;
      this.gameLayoutSelect.appendChild(option);
    }
    this.gameLayoutSelect.value = draft.layoutMode;
  }

  private renderProfileCheckboxes(draft: GameDraft): void {
    if (!this.state) return;
    const tr = this.tr();

    const maxProfiles = draft.maxProfiles;
    const limitReached =
      maxProfiles !== undefined && draft.profileIds.length >= maxProfiles;

    if (maxProfiles !== undefined) {
      this.gameMaxProfilesWarningEl.classList.remove('hidden');
      this.gameMaxProfilesWarningEl.textContent = tr.maxProfilesLimit(maxProfiles);
    } else {
      this.gameMaxProfilesWarningEl.classList.add('hidden');
    }

    this.gameProfilesCheckboxesEl.textContent = '';
    for (const profile of this.state.config.profiles) {
      const isChecked = draft.profileIds.includes(profile.id);
      const isDisabled = !isChecked && limitReached;

      const label = document.createElement('label');
      label.className = 'profile-checkbox-card';
      if (isChecked) label.classList.add('checked');
      if (isDisabled) label.classList.add('disabled');

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = isChecked;
      checkbox.disabled = isDisabled;

      checkbox.addEventListener('change', () => {
        if (checkbox.checked) {
          if (maxProfiles !== undefined && draft.profileIds.length >= maxProfiles) {
            checkbox.checked = false;
            return;
          }
          if (!draft.profileIds.includes(profile.id)) {
            draft.profileIds = [...draft.profileIds, profile.id];
          }
        } else {
          draft.profileIds = draft.profileIds.filter((id) => id !== profile.id);
        }

        const nextAllowed = getAllowedLayoutsForCount(draft.profileIds.length);
        if (!nextAllowed.includes(draft.layoutMode)) {
          draft.layoutMode = getDefaultLayoutForCount(draft.profileIds.length);
        }
        this.hideError(this.gameFormErrorEl);
        this.renderLayoutOptions(draft);
        this.renderProfileCheckboxes(draft);
      });

      const meta = document.createElement('div');
      meta.className = 'profile-checkbox-meta';

      const title = document.createElement('span');
      title.className = 'profile-checkbox-title';
      title.textContent = profile.label;

      meta.append(title);
      if (profile.chromeProfileHint) {
        const sub = document.createElement('span');
        sub.className = 'profile-checkbox-sub';
        sub.textContent = `Chrome: ${profile.chromeProfileHint}`;
        meta.append(sub);
      }
      label.append(checkbox, meta);
      this.gameProfilesCheckboxesEl.appendChild(label);
    }
  }

  private renderExtensionsEditor(): void {
    if (!this.state) return;
    const tr = this.tr();
    const extensions = this.state.extensions ?? [];
    // State arrives many times a minute; rebuilding under the pointer would lose clicks.
    const signature = JSON.stringify([extensions, this.currentLanguage, this.state.config.profiles]);
    if (signature === this.extensionsSignature) return;
    this.extensionsSignature = signature;
    this.extensionsListEl.textContent = '';

    if (extensions.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'extensions-empty';
      empty.textContent = tr.extensionsEmpty;
      this.extensionsListEl.appendChild(empty);
      return;
    }

    for (const ext of extensions) {
      const card = document.createElement('div');
      card.className = 'extension-card';
      if (!ext.enabled) card.classList.add('extension-card--disabled');

      const head = document.createElement('div');
      head.className = 'extension-card-head';

      const info = document.createElement('div');
      info.className = 'extension-card-info';

      const titleRow = document.createElement('div');
      titleRow.className = 'extension-card-title-row';

      const nameEl = document.createElement('strong');
      nameEl.textContent = ext.name;

      const verEl = document.createElement('span');
      verEl.className = 'profile-badge';
      verEl.textContent = `v${ext.version}`;

      const hasCompatWarning = !ext.error && (ext.unsupportedApis?.length ?? 0) > 0;

      const statusEl = document.createElement('span');
      statusEl.className = `extension-status ${
        ext.error
          ? 'extension-status--err'
          : ext.enabled && hasCompatWarning
            ? 'extension-status--warn'
            : ext.enabled
              ? 'extension-status--on'
              : ''
      }`;
      statusEl.textContent = ext.error
        ? tr.extStatusError
        : ext.enabled && hasCompatWarning
          ? tr.extStatusLimited
          : ext.enabled
            ? tr.extStatusActive
            : tr.extStatusPaused;

      titleRow.append(nameEl, verEl, statusEl);
      info.appendChild(titleRow);

      if (ext.description) {
        const desc = document.createElement('p');
        desc.className = 'extension-card-desc';
        desc.textContent = ext.description;
        info.appendChild(desc);
      }

      if (ext.error) {
        const err = document.createElement('p');
        err.className = 'extension-card-error';
        err.textContent = ext.error;
        info.appendChild(err);
      }

      const controls = document.createElement('div');
      controls.className = 'extension-card-controls';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className = 'btn btn-secondary btn-sm';
      toggleBtn.textContent = ext.enabled ? tr.extBtnPause : tr.extBtnEnable;
      toggleBtn.addEventListener('click', () => {
        this.runAction(this.api.toggleExtension(ext.slug, !ext.enabled));
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'btn btn-danger btn-sm';
      removeBtn.textContent = tr.extBtnRemove;
      removeBtn.addEventListener('click', () => {
        if (window.confirm(tr.extRemoveConfirm(ext.name))) {
          this.runAction(this.api.removeExtension(ext.slug));
        }
      });

      controls.append(toggleBtn, removeBtn);
      head.append(info, controls);
      card.appendChild(head);

      if (hasCompatWarning) {
        const warnBox = document.createElement('div');
        warnBox.className = 'extension-card-warning';

        const warnText = document.createElement('span');
        warnText.textContent = tr.extCompatWarning(ext.unsupportedApis);

        const switchBtn = document.createElement('button');
        switchBtn.type = 'button';
        switchBtn.className = 'btn btn-secondary btn-sm extension-compat-btn';
        switchBtn.textContent = tr.extBtnSwitchToGames;
        switchBtn.addEventListener('click', () => {
          this.switchModalTab('games');
        });

        warnBox.append(warnText, switchBtn);
        card.appendChild(warnBox);
      }

      if (ext.enabled && ext.popupPath) {
        const popupsRow = document.createElement('div');
        popupsRow.className = 'extension-popups-row';

        const label = document.createElement('span');
        label.className = 'extension-popups-label';
        label.textContent = tr.extOpenPopupIn;
        popupsRow.appendChild(label);

        for (const prof of this.state.config.profiles) {
          const openBtn = document.createElement('button');
          openBtn.type = 'button';
          openBtn.className = 'btn btn-secondary btn-sm';
          openBtn.textContent = prof.label;
          openBtn.title = tr.extOpenPopupTitle(ext.name, prof.label);
          openBtn.addEventListener('click', () => {
            this.runAction(
              this.api.openExtensionPopup(ext.slug, prof.id),
              tr.extOpenPopupError(ext.name),
            );
          });
          popupsRow.appendChild(openBtn);
        }
        card.appendChild(popupsRow);
      }

      this.extensionsListEl.appendChild(card);
    }
  }

  private renderProfilesEditor(): void {
    const tr = this.tr();
    this.profilesListEl.textContent = '';

    for (const [index, profile] of this.profileDrafts.entries()) {
      const card = document.createElement('div');
      card.className = 'profile-editor-card';

      const field = document.createElement('label');
      field.className = 'field';

      const labelSpan = document.createElement('span');
      labelSpan.className = 'field-label';
      labelSpan.textContent = tr.profileNameLabel(index + 1);

      const input = document.createElement('input');
      input.type = 'text';
      input.required = true;
      input.maxLength = 60;
      input.value = profile.label;
      input.addEventListener('input', () => {
        profile.label = input.value;
      });

      field.append(labelSpan, input);

      const browserField = document.createElement('label');
      browserField.className = 'field';

      const browserLabel = document.createElement('span');
      browserLabel.className = 'field-label';
      browserLabel.textContent = tr.profileBrowserLabel;

      const browserSelect = document.createElement('select');
      const isolatedOpt = document.createElement('option');
      isolatedOpt.value = '';
      isolatedOpt.textContent = tr.profileBrowserIsolated;
      browserSelect.appendChild(isolatedOpt);

      const currentHint = (profile.chromeProfileHint ?? '').trim();
      let matchedCurrent = currentHint === '';

      for (const detected of this.detectedBrowserProfiles) {
        const opt = document.createElement('option');
        opt.value = detected.id;
        opt.textContent = detected.displayName;
        if (
          currentHint === detected.id ||
          (!currentHint.includes(':') && currentHint.toLowerCase() === detected.profileDirectory.toLowerCase())
        ) {
          opt.selected = true;
          matchedCurrent = true;
        }
        browserSelect.appendChild(opt);
      }

      if (!matchedCurrent && currentHint) {
        const customOpt = document.createElement('option');
        customOpt.value = currentHint;
        customOpt.textContent = tr.profileBrowserCustom(currentHint);
        customOpt.selected = true;
        browserSelect.appendChild(customOpt);
      }

      browserSelect.addEventListener('change', () => {
        const val = browserSelect.value.trim();
        if (val) {
          profile.chromeProfileHint = val;
        } else {
          delete profile.chromeProfileHint;
        }
      });

      browserField.append(browserLabel, browserSelect);

      const actions = document.createElement('div');
      actions.className = 'profile-editor-actions';

      const accountsButton = document.createElement('button');
      accountsButton.type = 'button';
      accountsButton.className = 'btn btn-sm btn-secondary';
      accountsButton.textContent = tr.profileOpenBrowser;
      accountsButton.title = tr.profileOpenBrowserTitle;
      accountsButton.addEventListener('click', () => {
        this.runAction(
          this.api.openProfileAccounts(profile.id).then((res) => {
            this.showToast(res.message, res.isolated ? 'info' : 'error');
          }),
        );
      });

      const clearButton = document.createElement('button');
      clearButton.type = 'button';
      clearButton.className = 'btn btn-sm btn-danger';
      clearButton.textContent = tr.profileClearSession;
      clearButton.addEventListener('click', () => {
        const label = profile.label.trim() || profile.id;
        if (window.confirm(tr.profileClearConfirm(label))) {
          this.runAction(this.api.clearProfileSession(profile.id));
        }
      });

      actions.append(accountsButton, clearButton);
      if (this.profileDrafts.length > 1) {
        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn btn-sm btn-ghost';
        removeBtn.textContent = L`Remover`;
        removeBtn.addEventListener('click', () => {
          if (this.profileDrafts.length <= 1) return;
          this.profileDrafts = this.profileDrafts.filter((p) => p.id !== profile.id);
          this.renderProfilesEditor();
        });
        actions.appendChild(removeBtn);
      }
      card.append(field, browserField, actions);
      this.profilesListEl.appendChild(card);
    }
    this.btnAddProfile.disabled = this.profileDrafts.length >= 8;
  }

  private async handleSaveGame(): Promise<void> {
    if (!this.state || !this.gameDraft) return;
    const tr = this.tr();
    this.hideError(this.gameFormErrorEl);

    const name = this.gameDraft.name.trim();
    const url = this.gameDraft.url.trim();

    if (!name) {
      this.showError(this.gameFormErrorEl, tr.errGameNameRequired);
      return;
    }
    if (!isValidHttpUrl(url)) {
      this.showError(this.gameFormErrorEl, tr.errInvalidUrl);
      return;
    }
    if (this.gameDraft.profileIds.length === 0) {
      this.showError(this.gameFormErrorEl, tr.errSelectOneProfile);
      return;
    }

    const existingIds = new Set(this.state.config.games.map((g) => g.id));
    const stored = this.state.config.games.find((g) => g.id === this.gameDraft?.id);
    const isNew = this.gameDraft.id === null;
    const gameId = this.gameDraft.id ?? slugifyGameId(name, existingIds);

    const allowedLayouts = getAllowedLayoutsForCount(this.gameDraft.profileIds.length);
    const layoutMode = allowedLayouts.includes(this.gameDraft.layoutMode)
      ? this.gameDraft.layoutMode
      : getDefaultLayoutForCount(this.gameDraft.profileIds.length);

    const payload: GameConfig = {
      id: gameId,
      name,
      url,
      profileIds: [...this.gameDraft.profileIds],
      layoutMode,
      launchMode: this.gameDraft.launchMode,
      accentColor: this.gameDraft.accentColor,
    };
    if (this.gameDraft.maxProfiles !== undefined) {
      payload.maxProfiles = this.gameDraft.maxProfiles;
    }
    // Not on the form, but must survive a save.
    if (stored?.keepBackgroundFps !== undefined) {
      payload.keepBackgroundFps = stored.keepBackgroundFps;
    }
    if (this.gameDraft.autoOpenOnStart) {
      payload.autoOpenOnStart = true;
    }

    // Sent even when empty, so clearing the field clears the saved invite.
    payload.inviteUrl = this.gameInviteInput.value.trim();

    try {
      if (isNew) {
        await this.api.addGame(payload);
      } else {
        await this.api.updateGame(payload);
      }
      await this.closeModal();
    } catch (error) {
      this.showError(
        this.gameFormErrorEl,
        errorText(error, this.tr().errSaveGame),
      );
    }
  }

  private async handleDeleteGame(): Promise<void> {
    if (!this.state || !this.gameDraft?.id) return;
    if (this.state.config.games.length <= 1) return;
    if (!window.confirm(this.tr().confirmDeleteTitle(this.gameDraft.name))) return;

    this.hideError(this.gameFormErrorEl);
    try {
      const nextState = await this.api.deleteGame(this.gameDraft.id);
      const nextSelected =
        findActiveGame(nextState) ?? nextState.config.games[0];
      if (nextSelected) {
        this.loadGameDraft(nextSelected);
      } else {
        this.startNewGameDraft();
      }
      this.renderGamesEditor();
    } catch (error) {
      this.showError(
        this.gameFormErrorEl,
        errorText(error, this.tr().errDeleteGame),
      );
    }
  }

  private async handleSaveProfiles(): Promise<void> {
    const tr = this.tr();
    this.hideError(this.profilesFormErrorEl);

    const sanitized: ProfileConfig[] = [];
    for (const [index, profile] of this.profileDrafts.entries()) {
      const label = profile.label.trim();
      if (!label) {
        this.showError(
          this.profilesFormErrorEl,
          tr.errEmptyProfileLabel(index + 1),
        );
        return;
      }
      const nextProfile: ProfileConfig = {
        id: profile.id,
        label,
        partition: profile.partition,
      };
      if (profile.chromeProfileHint && profile.chromeProfileHint.trim().length > 0) {
        nextProfile.chromeProfileHint = profile.chromeProfileHint.trim();
      }
      sanitized.push(nextProfile);
    }

    try {
      await this.api.updateProfiles(sanitized);
      await this.closeModal();
    } catch (error) {
      this.showError(
        this.profilesFormErrorEl,
        errorText(error, tr.errSaveProfiles),
      );
    }
  }

  private showError(el: HTMLElement, message: string): void {
    el.textContent = message;
    el.classList.remove('hidden');
  }

  private hideError(el: HTMLElement): void {
    el.textContent = '';
    el.classList.add('hidden');
  }
}

async function bootstrap(): Promise<void> {
  if (!window.idleViewer) {
    const layer = document.getElementById('panel-headers-layer');
    if (layer) {
      const msg = document.createElement('div');
      msg.className = 'form-error';
      msg.style.margin = '60px auto';
      msg.style.maxWidth = '460px';
      msg.textContent = L`API preload (window.idleViewer) não disponível.`;
      layer.appendChild(msg);
    }
    return;
  }

  // Some windows write their texts when built, so the language comes first.
  const first = await window.idleViewer.getState();
  setMessageLanguage(first.config.language ?? 'pt-BR');
  const controller = new IdleViewerController(window.idleViewer);
  await controller.init();
}

void bootstrap();
