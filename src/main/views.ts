import { app, BaseWindow, BrowserWindow, dialog, net, powerMonitor, screen, WebContentsView, type Rectangle, type WebContents } from 'electron';
import {
  GAME_NOTIFICATION_OBSERVER_SCRIPT,
  parseGameNotificationConsoleMessage,
} from '../shared/discord-bridge';
import type { LivePlatform } from '../shared/lives';
import { supportsProfileSummary } from '../shared/summary';
import type {
  AppConfig,
  ExternalBrowserLaunchSummary,
  GameConfig,
  PanelRect,
  PanelRuntimeState,
  ProfileConfig,
  ViewerStateSnapshot,
} from '../shared/types';
import { openProfileInExternalBrowser } from './external-browser';
import {
  BOTTOM_BAR_HEIGHT,
  computePanelRects,
  PANEL_HEADER_HEIGHT,
  pokeIdleCompactSpan,
  SIDEBAR_WIDTH,
  SIDE_PANEL_WIDTH,
  TOP_BAR_HEIGHT,
} from './layout';
import type { GameStepResult } from './pokeidle-autohunt';
import { PopupManager, restrictWebNavigation } from './popups';
import {
  getProfileSession,
  isGoogleEmbeddedRejectionUrl,
  noteTouch,
} from './sessions';
import * as os from 'node:os';
import * as path from 'node:path';
import { VALOR_GAME_ID } from '../shared/summary';
import { ValorLight } from './valor-light';
import { startAddress } from '../shared/game-link';
import { L } from '../shared/messages';
import { fitZoomFor, savedZoomFor, withGameZoom, withoutZoom, withPanelZoom } from '../shared/zoom';
import {
  LOAD_AWAKE_MS,
  PARKING_IDLE_MS,
  pageLowPriority,
  pageShouldSleep,
  WAKE_HOLD_MS,
  WAKE_SETTLE_MS,
  wakeDeadline,
} from '../shared/page-sleep';
import { STILL_LOAD_MS, STILL_RETRY_MS, STILL_TICK_MS, stillPlan } from '../shared/panel-still';

interface Panel {
  view: WebContentsView;
  state: PanelRuntimeState;
  sourceUrl: string;
  partition: string;
  bounds: Rectangle;
  displayed: boolean;
  controlled: boolean;
  parking?: BaseWindow;
  /** Set while a resized panel waits to draw at its new size before it is shown. */
  reveal?: object;
  /** Background throttling on: the hidden page does not draw and knows it is hidden. */
  asleep: boolean;
  /** Kept awake until this time by `wake` or a fresh load. */
  awakeUntil: number;
  sleepTimer?: NodeJS.Timeout;
  offlineTimer?: NodeJS.Timeout;
  offlineTries?: number;
  /** The wait of a wake in progress, shared by concurrent calls. */
  waking?: Promise<void>;
  keepAwake: boolean;
  /** Shown live at least until this time, never as a picture. */
  liveUntil: number;
  /** The picture in place of the page (see src/shared/panel-still.ts); `state.stillAt` says when it was taken. */
  picture?: string;
  /** `pid:low` last given to the OS, so a new process gets it again. */
  priority?: string;
  parkingTimer?: NodeJS.Timeout;
}

/** Longest wait for a resized page to draw before it is shown anyway. */
const REVEAL_TIMEOUT_MS = 600;
/** A picture of a page: the wait for it to draw, one tick of its numbers, the longest capture and the time the hub takes to show it. */
const PICTURE_DRAW_MS = 1_500;
const PICTURE_HUD_MS = 300;
const PICTURE_LIMIT_MS = 3_000;
const PICTURE_SHOW_MS = 250;
const PICTURE_QUALITY = 82;
const CRASH_RETRY_MS = 30 * 60_000;
const OFFLINE_RETRY_MS = [15_000, 30_000, 60_000, 5 * 60_000];
/** Chromium's connection errors go from -100 to -199, except the ones of the certificate, that a new try does not solve. */
const isConnectionError = (code: number): boolean => code <= -100 && code > -200;

/** Resolves once the page has drawn at the given size: two animation frames after it took that size. */
async function drawnAt(contents: WebContents, width: number, height: number): Promise<void> {
  for (let attempt = 0; attempt < 4 && !contents.isDestroyed(); attempt++) {
    // An isolated world: the page's own scripts never see this.
    const [w, h] = (await contents.executeJavaScriptInIsolatedWorld(1001, [{
      code: 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r([innerWidth, innerHeight]))))',
    }])) as [number, number];
    const zoom = contents.getZoomFactor();
    if (Math.abs(w * zoom - width) <= 2 * zoom + 1 && Math.abs(h * zoom - height) <= 2 * zoom + 1) return;
  }
}

/** Runs in the game page: its own buttons do the work, so its own checks and confirmation apply. */
const GAME_STEP_JS = `(step) => {
  // Where the account is comes from the game's messages: with its ULTRA economy on, the page is not redrawn.
  const q = (s) => document.querySelector(s);
  const open = () => { const el = q('#confirmar'); return Boolean(el) && !el.classList.contains('hidden'); };
  if (q('#desafio-humano')) return 'human';
  if (step === 'heal') { const heal = q('#centro-curar'); if (!heal) return 'unknown'; heal.click(); return 'pressed'; }
  const leave = q('#desistir-combate');
  if (!leave) return 'unknown';
  if (!open()) leave.click();
  if (!open()) return 'unknown';
  if (!q('#confirmar-texto .confirmar-desistir-nota')) return 'blocked';
  q('#confirmar-sim').click();
  return 'pressed';
}`;
/** A stuck page never answers. */
const GAME_STEP_LIMIT_MS = 5_000;

function createParkingWindow(width: number, height: number): BaseWindow {
  const options = {
    show: false,
    focusable: false,
    skipTaskbar: true,
    useContentSize: true,
    frame: false,
    hasShadow: false,
    width,
    height,
  };
  const ozonePlatform = app.commandLine.getSwitchValue('ozone-platform');
  const x11 = process.platform === 'linux' && process.env.DISPLAY &&
    (ozonePlatform === 'x11' || (!ozonePlatform && !process.env.WAYLAND_DISPLAY));
  if (x11) {
    const parking = new BaseWindow(options);
    // X11 needs a mapped compositor for new surfaces after navigation.
    // Clip the entire window before mapping it so it draws nothing and accepts no clicks.
    parking.setShape([{ x: -16, y: -16, width: 1, height: 1 }]);
    parking.showInactive();
    return parking;
  }
  return new BrowserWindow({
    ...options,
    paintWhenInitiallyHidden: true,
    webPreferences: { backgroundThrottling: false },
  });
}

export class PanelManager {
  private readonly panels = new Map<string, Panel>();
  private readonly suspendedPanels = new Map<string, { gameId: string; profileId: string }>();
  private readonly crashHistory = new Map<string, number[]>();
  private readonly crashTimers = new Map<string, NodeJS.Timeout>();
  private readonly visitedGames = new Set<string>();
  private readonly controlInput = new Set<WebContents>();
  private readonly accountWindows = new Map<string, BrowserWindow>();
  private readonly popups: PopupManager;
  private readonly valorLight: ValorLight;
  private readonly stillTimer: NodeJS.Timeout;
  private takingPicture = false;
  private focusedProfileId: string | null = null;
  private readonly shortcutPages = new Set<string>();
  private readonly inputAt = new Map<string, number>();
  private modalOpen = false;
  private sidePanel = false;
  private sectionActive = true;
  private panelRects: PanelRect[] = [];
  private layoutWidth = -1;
  private layoutHeight = -1;
  /** Games in Ultra Eco. */
  private night: ReadonlySet<string> = new Set();

  constructor(
    private readonly window: BaseWindow,
    private config: AppConfig,
    private readonly onStateChange: () => void,
    private readonly persistConfig?: (config: AppConfig) => AppConfig,
    private readonly onBeforeLayout?: (bounds: { width: number; height: number }) => void,
    private readonly onPanelCreated?: (
      gameId: string,
      webContents: WebContents,
      profileId: string,
    ) => void,
    private readonly onSwitchToLives?: () => void,
    private readonly onGameLiveChannelLink?: (
      gameId: string,
      channel: { platform: LivePlatform; slug: string; url: string },
    ) => boolean,
    private readonly onUniversalGameAlert?: (
      kind: 'crash' | 'notification',
      payload: {
        gameId: string;
        gameName: string;
        profileId: string;
        profileLabel: string;
        title: string;
        body: string;
        autoRecovering?: boolean;
      },
    ) => void,
  ) {
    this.popups = new PopupManager(window);
    this.valorLight = new ValorLight(
      path.join(app.getPath('userData'), 'valoridle-luta.json'),
      () => this.config.valorLight !== false,
      () =>
        [...this.panels.values()]
          .filter(({ state }) => state.gameId === VALOR_GAME_ID)
          .map(({ state, view, displayed }) => ({
            profileId: state.profileId,
            contents: view.webContents,
            alone: displayed ? this.panelRects.length === 1 : null,
          })),
    );
    this.stillTimer = setInterval(() => void this.syncStills(), STILL_TICK_MS);
    window.on('minimize', this.placePanels);
    window.on('restore', this.placePanels);
    window.on('hide', this.placePanels);
    window.on('show', this.placePanels);
    this.setConfig(config);
  }

  get baseSnapshot(): Omit<
    ViewerStateSnapshot,
    | 'activeSection'
    | 'autoHunt'
    | 'lives'
    | 'update'
    | 'extensions'
    | 'hunteraEco'
    | 'misterfcEco'
    | 'pokeIdleSummary'
    | 'valorIdle'
    | 'valorActions'
    | 'newVersionReady'
    | 'attention' | 'happenings'
    | 'defaultsNotice'
    | 'history'
    | 'totals'
    | 'timers'
  > {
    return {
      config: this.config,
      activeGameId: this.config.activeGameId,
      focusedProfileId: this.focusedProfileId,
      modalOpen: this.modalOpen,
      sidePanelOpen: this.sidePanel,
      summaryActive: this.summaryActive,
      summaryAvailable: this.summaryAvailable,
      panelHeaderHeight: PANEL_HEADER_HEIGHT,
      panelRects: this.panelRects,
      panels: Object.fromEntries([...this.panels].map(([key, panel]) => [key, { ...panel.state }])),
    };
  }

  /** The summary covers the panels; focusing one profile temporarily uncovers it. */
  get summaryActive(): boolean {
    return (
      this.summaryAvailable &&
      this.focusedProfileId === null &&
      this.config.summaryGameIds?.includes(this.config.activeGameId) === true
    );
  }

  private get summaryAvailable(): boolean {
    const game = this.config.games.find(({ id }) => id === this.config.activeGameId);
    return this.sectionActive && game !== undefined && supportsProfileSummary(game);
  }

  get currentConfig(): AppConfig {
    return this.config;
  }

  getGameWebContents(gameId: string): WebContents[] {
    const list: WebContents[] = [];
    for (const panel of this.panels.values()) {
      if (panel.state.gameId === gameId && !panel.view.webContents.isDestroyed()) {
        list.push(panel.view.webContents);
      }
    }
    return list;
  }

  /** Open pages of a game, by account. */
  pagesOf(gameId: string): Array<{ profileId: string; contents: WebContents }> {
    return [...this.panels.values()]
      .filter((panel) => panel.state.gameId === gameId && !panel.view.webContents.isDestroyed())
      .map((panel) => ({ profileId: panel.state.profileId, contents: panel.view.webContents }));
  }

  getPanelProcessIds(): Array<{ key: string; gameId: string; profileId: string; pid: number }> {
    const list: Array<{ key: string; gameId: string; profileId: string; pid: number }> = [];
    for (const [key, panel] of this.panels) {
      if (panel.view.webContents.isDestroyed()) continue;
      try {
        const pid = panel.view.webContents.getOSProcessId();
        if (Number.isInteger(pid) && pid > 0) {
          list.push({
            key,
            gameId: panel.state.gameId,
            profileId: panel.state.profileId,
            pid,
          });
        }
      } catch {
        // ignore if process not ready or destroyed
      }
    }
    return list;
  }

  setSectionActive(active: boolean): void {
    if (this.sectionActive === active) return;
    this.sectionActive = active;
    if (!active) this.focusedProfileId = null;
    this.layout();
  }

  get controlStatus() {
    return {
      activeGameId: this.config.activeGameId,
      focusedProfileId: this.focusedProfileId,
      modalOpen: this.modalOpen,
      games: this.config.games,
      panels: [...this.panels.values()].map(({ state, bounds, displayed }) => ({
        gameId: state.gameId,
        profileId: state.profileId,
        title: state.title,
        // Login pages carry one-time codes in the query and hash: other programs only need the page.
        url: state.url.replace(/[?#].*$/s, ''),
        isLoading: state.isLoading,
        isCrashed: state.isCrashed,
        visible: displayed,
        bounds,
      })),
    };
  }

  ensureGame(gameId: string): boolean {
    const game = this.config.games.find(({ id }) => id === gameId);
    if (!game) return false;
    this.visitedGames.add(gameId);
    if (game.launchMode === 'external') return true;
    for (const profileId of game.profileIds) {
      const k = this.key(gameId, profileId);
      if (this.suspendedPanels.has(k)) continue;
      if (!this.panels.has(k)) {
        this.createPanel(game, this.requireProfile(profileId));
      }
    }
    return true;
  }

  suspendPanel(gameId: string, profileId: string): void {
    const k = this.key(gameId, profileId);
    this.suspendedPanels.set(k, { gameId, profileId });
    const existing = this.panels.get(k);
    if (existing) {
      this.removePanel(k, existing);
    }
    this.layout();
  }

  resumePanel(gameId: string, profileId: string): void {
    const k = this.key(gameId, profileId);
    this.suspendedPanels.delete(k);
    const game = this.config.games.find(({ id }) => id === gameId);
    const profile = this.config.profiles.find(({ id }) => id === profileId);
    if (game && profile && game.launchMode !== 'external' && game.profileIds.includes(profileId)) {
      this.visitedGames.add(gameId);
      if (!this.panels.has(k)) {
        this.createPanel(game, profile);
      }
    }
    this.layout();
  }

  /** With `open` false, only finds panels already loaded: opening one could take over a session elsewhere. */
  getControlView(gameId: string, profileId: string, open = true): WebContentsView | undefined {
    if (!this.config.games.some((game) => game.id === gameId && game.profileIds.includes(profileId))) {
      return undefined;
    }
    if (open) this.ensureGame(gameId);
    return this.panels.get(this.key(gameId, profileId))?.view;
  }

  beginControl(view: WebContentsView, restorePlacement = false): () => void {
    const panel = [...this.panels.values()].find((entry) => entry.view === view);
    if (!panel) throw new Error(L`Painel indisponível`);
    const releaseParking = restorePlacement && !panel.parking;
    clearTimeout(panel.parkingTimer);
    panel.parkingTimer = undefined;
    panel.controlled = true;
    this.dropPicture(panel);
    this.placePanel(panel);
    return () => {
      panel.controlled = false;
      panel.liveUntil = Math.max(panel.liveUntil, Date.now() + STILL_LOAD_MS);
      const { gameId, profileId } = panel.state;
      if (!this.window.isDestroyed() && this.panels.get(this.key(gameId, profileId)) === panel) {
        this.placePanel(panel, releaseParking);
        if (panel.parking) this.releaseParkingLater(panel);
      }
    };
  }

  sendControlInput(contents: WebContents, event: Parameters<WebContents['sendInputEvent']>[0]): void {
    this.controlInput.add(contents);
    try {
      contents.sendInputEvent(event);
    } finally {
      this.controlInput.delete(contents);
    }
  }

  setConfig(config: AppConfig): void {
    if (this.config.activeGameId !== config.activeGameId) this.focusedProfileId = null;
    this.config = config;
    this.visitedGames.add(config.activeGameId);

    const games = new Map(config.games.map((game) => [game.id, game]));
    const profiles = new Map(config.profiles.map((profile) => [profile.id, profile]));
    const activeGame = games.get(config.activeGameId);
    if (this.focusedProfileId !== null && !activeGame?.profileIds.includes(this.focusedProfileId)) {
      this.focusedProfileId = null;
    }

    for (const [key, { gameId, profileId }] of [...this.suspendedPanels]) {
      const game = games.get(gameId);
      const profile = profiles.get(profileId);
      if (!game?.profileIds.includes(profileId) || !profile || game.launchMode === 'external') {
        this.suspendedPanels.delete(key);
      }
    }

    for (const [key, panel] of this.panels) {
      const { gameId, profileId } = panel.state;
      const game = games.get(gameId);
      const profile = profiles.get(profileId);
      if (!game?.profileIds.includes(profileId) || !profile || game.launchMode === 'external') {
        this.removePanel(key, panel);
      } else if (game.url !== panel.sourceUrl || profile.partition !== panel.partition) {
        this.removePanel(key, panel);
        this.createPanel(game, profile, panel.state);
      }
    }

    for (const gameId of this.visitedGames) {
      if (!this.ensureGame(gameId)) this.visitedGames.delete(gameId);
    }

    for (const panel of this.panels.values()) this.applyMute(panel);
    this.layout();
  }

  switchGame(gameId: string): void {
    if (!this.config.games.some((game) => game.id === gameId)) return;
    const nextConfig = { ...this.config, activeGameId: gameId };
    this.setConfig(this.persistConfig ? this.persistConfig(nextConfig) : nextConfig);
  }

  setFocusedProfile(profileId: string | null): void {
    this.focusedProfileId = profileId;
    this.layout();
  }

  setModalOpen(open: boolean): void {
    this.modalOpen = open;
    this.layout();
  }

  layout(): void {
    const { width, height } = this.window.getContentBounds();
    // While the window itself is being resized the panels follow it at once.
    const windowResized = width !== this.layoutWidth || height !== this.layoutHeight;
    this.layoutWidth = width;
    this.layoutHeight = height;
    this.onBeforeLayout?.({ width, height });
    const game = this.config.games.find(({ id }) => id === this.config.activeGameId);
    this.panelRects =
      game && game.launchMode !== 'external'
        ? computePanelRects({
            width: width - (this.sidePanel ? SIDE_PANEL_WIDTH : 0),
            left: SIDEBAR_WIDTH,
            height,
            topBarHeight: TOP_BAR_HEIGHT,
            bottomBarHeight: BOTTOM_BAR_HEIGHT,
            panelHeaderHeight: PANEL_HEADER_HEIGHT,
            profileIds: game.profileIds,
            layoutMode: game.layoutMode,
            focusedProfileId: this.focusedProfileId,
          })
        : [];

    const visibleRects = new Map(this.panelRects.map((rect) => [rect.profileId, rect]));
    const covered = !this.sectionActive || this.modalOpen || this.summaryActive;
    const compact = game?.id === 'pokeidle' && this.focusedProfileId === null && this.panelRects.length > 1;
    for (const panel of this.panels.values()) {
      const rect = !covered && panel.state.gameId === game?.id
        ? visibleRects.get(panel.state.profileId)
        : undefined;
      panel.displayed = rect !== undefined;
      if (!rect) this.dropPicture(panel);
      if (rect) {
        const bounds = {
          ...(compact ? pokeIdleCompactSpan(rect, panel.state.zoomFactor) : { x: rect.x, width: rect.width }),
          y: rect.y + rect.headerHeight,
          height: Math.max(0, rect.height - rect.headerHeight),
        };
        // Grid to one account and back: shown at once, the page would flash its old size before stretching.
        if (!windowResized && (bounds.width !== panel.bounds.width || bounds.height !== panel.bounds.height)) {
          this.revealAfterDrawing(panel, bounds.width, bounds.height);
        }
        // The old picture would be stretched until the next one.
        if (bounds.width !== panel.bounds.width || bounds.height !== panel.bounds.height) this.dropPicture(panel);
        panel.bounds = bounds;
        const fit = game ? fitZoomFor(game, panel.state.profileId, bounds.width, bounds.height) : null;
        if (fit !== null && fit !== panel.state.zoomFactor && !panel.view.webContents.isDestroyed()) this.applyZoom(panel, fit);
      }
    }
    this.placePanels();
    this.valorLight.sync();
    this.onStateChange();
  }

  reloadPanel(gameId: string, profileId: string): void {
    this.reloadView(this.key(gameId, profileId), this.requirePanel(gameId, profileId));
  }

  reloadActiveGame(): void {
    for (const [key, panel] of this.panels) {
      if (panel.state.gameId === this.config.activeGameId) this.reloadView(key, panel);
    }
  }

  /**
   * Auto XP: opens the game's address with its hunt shortcut.
   * Returns false when the account's page is not open.
   */
  openHuntShortcut(gameId: string, profileId: string, url: string): boolean {
    const key = this.key(gameId, profileId);
    const panel = this.panels.get(key);
    if (!panel || panel.view.webContents.isDestroyed()) return false;
    this.shortcutPages.add(key);
    void panel.view.webContents.loadURL(url).catch(() => {});
    return true;
  }

  /**
   * Auto XP: presses the game's own buttons, only to leave a fight and to heal. It goes through the
   * game's confirmation, and any other dialog that is open stops it.
   */
  async pressGame(gameId: string, profileId: string, step: 'leave' | 'heal'): Promise<GameStepResult> {
    const contents = this.panels.get(this.key(gameId, profileId))?.view.webContents;
    if (!contents || contents.isDestroyed()) return 'blocked';
    await this.wake(gameId, profileId);
    if (contents.isDestroyed()) return 'blocked';
    const result: unknown = await Promise.race([
      contents.executeJavaScriptInIsolatedWorld(1001, [{ code: `(${GAME_STEP_JS})(${JSON.stringify(step)})` }]).catch(() => 'lost'),
      new Promise((resolve) => setTimeout(resolve, GAME_STEP_LIMIT_MS, 'lost')),
    ]);
    return result === 'pressed' || result === 'blocked' || result === 'human' || result === 'lost' ? result : 'unknown';
  }

  /**
   * Wakes a sleeping hidden game page and resolves once it has had time to draw again; it stays awake
   * until `holdMs` after the last call. A closed or crashed page resolves at once.
   */
  wake(gameId: string, profileId: string, holdMs = WAKE_HOLD_MS): Promise<void> {
    const panel = this.panels.get(this.key(gameId, profileId));
    if (!panel || panel.view.webContents.isDestroyed() || panel.state.isCrashed) return Promise.resolve();
    panel.awakeUntil = wakeDeadline(panel.awakeUntil, Date.now(), holdMs);
    this.scheduleSleep(panel);
    if (!panel.asleep) return panel.waking ?? Promise.resolve();
    this.setAsleep(panel, false);
    const waking = new Promise<void>((resolve) => setTimeout(resolve, WAKE_SETTLE_MS)).then(() => {
      if (panel.waking === waking) panel.waking = undefined;
    });
    panel.waking = waking;
    return waking;
  }

  /** Safety net: with `on`, the page never sleeps. A reload or a new panel forgets it. */
  keepAwake(gameId: string, profileId: string, on: boolean): void {
    const panel = this.panels.get(this.key(gameId, profileId));
    if (!panel || panel.keepAwake === on) return;
    panel.keepAwake = on;
    panel.liveUntil = Math.max(panel.liveUntil, Date.now() + STILL_LOAD_MS);
    // Whatever the hub does in a page on the screen is seen live.
    if (on && this.dropPicture(panel)) this.placePanel(panel);
    this.syncSleep(panel);
  }

  /** Whether the account's page is on screen now. */
  isDisplayed(gameId: string, profileId: string): boolean {
    return this.panels.get(this.key(gameId, profileId))?.displayed === true;
  }

  /** The picture shown in place of the page, as a data URL. */
  pictureOf(gameId: string, profileId: string): string | null {
    return this.panels.get(this.key(gameId, profileId))?.picture ?? null;
  }

  /** The person clicked the picture: the page comes back and becomes the account in use. */
  showLive(gameId: string, profileId: string): void {
    const panel = this.panels.get(this.key(gameId, profileId));
    if (!panel) return;
    this.inputAt.set(this.key(gameId, profileId), Date.now());
    if (!this.dropPicture(panel)) return;
    this.placePanel(panel);
    if (panel.displayed && !panel.view.webContents.isDestroyed()) panel.view.webContents.focus();
    this.onStateChange();
  }

  /** Forgets the picture; the caller places the panel. False when there was none. */
  private dropPicture(panel: Panel): boolean {
    if (panel.state.stillAt === undefined) return false;
    delete panel.state.stillAt;
    panel.picture = undefined;
    return true;
  }

  /** Covered by its picture: in its place on the screen, but the page itself is hidden and may sleep. */
  private onScreen(panel: Panel): boolean {
    return panel.displayed && panel.state.stillAt === undefined;
  }

  private async syncStills(): Promise<void> {
    if (this.takingPicture || this.window.isDestroyed() || this.window.isMinimized() || !this.window.isVisible()) return;
    const shown = [...this.panels].filter(([, panel]) => panel.displayed && panel.state.gameId === VALOR_GAME_ID);
    const plan = stillPlan(
      this.config.valorStill !== false,
      shown.map(([id, panel]) => ({
        id,
        inputAt: this.inputAt.get(id) ?? 0,
        liveUntil: panel.liveUntil,
        busy:
          panel.controlled || panel.keepAwake || panel.reveal !== undefined || panel.parking !== undefined || panel.state.isLoading ||
          panel.state.isCrashed || panel.state.errorText !== null || panel.state.hasPopup || panel.view.webContents.isDestroyed(),
        stillAt: panel.state.stillAt ?? null,
      })),
      Date.now(),
    );
    for (const id of plan.live) {
      const panel = this.panels.get(id);
      if (panel && this.dropPicture(panel)) this.placePanel(panel);
    }
    if (plan.live.length > 0) this.onStateChange();
    if (plan.take === null) return;
    this.takingPicture = true;
    let taken = false;
    try {
      taken = await this.takePicture(plan.take);
    } catch {
      // A page going away, or one that did not draw.
    } finally {
      this.takingPicture = false;
    }
    if (taken || this.window.isDestroyed()) return;
    const panel = this.panels.get(plan.take);
    if (!panel) return;
    // Refused, empty, or in use meanwhile: live for a while, and the turn goes to the others.
    panel.liveUntil = Math.max(panel.liveUntil, Date.now() + STILL_RETRY_MS);
    const had = this.dropPicture(panel);
    this.placePanel(panel);
    if (had) this.onStateChange();
  }

  /** Shows the page, takes its picture, lets the screen draw it and only then hides the page behind it; says whether it did. */
  private async takePicture(id: string): Promise<boolean> {
    const panel = this.panels.get(id);
    if (!panel) return false;
    const contents = panel.view.webContents;
    const askedAt = Date.now();
    const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
    const stillFits = (): boolean =>
      !this.window.isDestroyed() && this.panels.get(id) === panel && !contents.isDestroyed() && panel.displayed && !panel.controlled &&
      !panel.keepAwake && !panel.reveal && !panel.state.isLoading && this.config.valorStill !== false && (this.inputAt.get(id) ?? 0) < askedAt &&
      Date.now() >= panel.liveUntil;
    if (panel.state.stillAt !== undefined) {
      // Awake and drawn while still behind its old picture, so nothing blinks.
      this.setAsleep(panel, false);
      panel.view.setVisible(true);
      await Promise.race([drawnAt(contents, panel.bounds.width, panel.bounds.height).catch(() => undefined), pause(PICTURE_DRAW_MS)]);
      await pause(PICTURE_HUD_MS);
    }
    const image = stillFits() ? await Promise.race([contents.capturePage(), pause(PICTURE_LIMIT_MS).then(() => null)]) : null;
    if (!image || image.isEmpty() || !stillFits()) return false;
    panel.picture = `data:image/jpeg;base64,${image.toJPEG(PICTURE_QUALITY).toString('base64')}`;
    panel.state.stillAt = Date.now();
    this.onStateChange();
    await pause(PICTURE_SHOW_MS);
    if (!stillFits()) return false;
    this.placePanel(panel);
    return true;
  }

  /** For diagnostics: whether the page is sleeping now. */
  isAsleep(gameId: string, profileId: string): boolean {
    return this.panels.get(this.key(gameId, profileId))?.asleep === true;
  }

  /**
   * Ultra Eco of the games in `gameIds`: their hidden pages run below normal priority, their panels parked for the
   * control bridge go back to the window, and ValorIdle also reduces its motion. Out of it, everything goes back.
   */
  setNight(gameIds: ReadonlySet<string>): void {
    if (this.night.size === gameIds.size && [...gameIds].every((id) => this.night.has(id))) return;
    this.night = gameIds;
    for (const panel of this.panels.values()) {
      if (gameIds.has(panel.state.gameId) && panel.parking && !panel.controlled) {
        clearTimeout(panel.parkingTimer);
        panel.parkingTimer = undefined;
        this.placePanel(panel, true);
      }
      this.applyPriority(panel);
    }
    this.valorLight.setNight(gameIds.has('valoridle'));
  }

  /** Space kept free at the right of the games for the hub's side panel. */
  setSidePanel(open: boolean): void {
    this.sidePanel = open;
    this.layout();
  }

  /** Takes the hunt out of the page's address, so a reload made by the game does not repeat the move. */
  forgetHuntShortcut(gameId: string, profileId: string): void {
    const key = this.key(gameId, profileId);
    const contents = this.panels.get(key)?.view.webContents;
    if (!contents || contents.isDestroyed() || !this.shortcutPages.has(key)) return;
    void contents
      .executeJavaScriptInIsolatedWorld(1001, [{
        code: `(() => { if (!location.protocol.startsWith('http')) return false; const u = new URL(location.href); if (!u.searchParams.has('hunt')) return true; u.searchParams.delete('hunt'); history.replaceState(history.state, '', u); return true; })()`,
      }])
      // On an error page the address is not the game's: the next reload still has to open the plain one.
      .then((done) => {
        if (done === true) this.shortcutPages.delete(key);
      })
      .catch(() => {});
  }

  /** The invite, only where the game never left a cookie: an account that already entered keeps the plain address. */
  private async firstAddress(game: GameConfig, webContents: WebContents): Promise<string> {
    if (!game.inviteUrl) return game.url;
    const cookies = await webContents.session.cookies.get({ url: game.url }).catch(() => null);
    return startAddress(game, cookies === null || cookies.length > 0);
  }

  /** Accounts whose page is open and did not crash. */
  get openAccountKeys(): string[] {
    return [...this.panels].filter(([, panel]) => !panel.view.webContents.isDestroyed() && !panel.state.isCrashed && !panel.state.errorText).map(([key]) => key);
  }

  /** When the player last clicked, scrolled or typed in the account's page; 0 when never. */
  lastInputAt(gameId: string, profileId: string): number {
    return this.inputAt.get(this.key(gameId, profileId)) ?? 0;
  }

  /** Someone is on the page: the control bridge drives it, or it is shown with the keyboard in the hub. */
  isInUse(gameId: string, profileId: string): boolean {
    const panel = this.panels.get(this.key(gameId, profileId));
    if (!panel) return false;
    if (panel.controlled) return true;
    if (!this.onScreen(panel) || this.window.isDestroyed() || this.window.isMinimized() || !this.window.isFocused()) return false;
    return !panel.view.webContents.isDestroyed() && panel.view.webContents.isFocused();
  }

  /** A page opened through the hunt shortcut goes back to the plain address on its next reload. */
  private reloadView(key: string, panel: { view: { webContents: Electron.WebContents } }): void {
    const game = this.config.games.find(({ id }) => key.startsWith(`${id}:`));
    // A page that closed itself left a blank one, with nothing to load again.
    if ((this.shortcutPages.delete(key) || !panel.view.webContents.getURL()) && game) void panel.view.webContents.loadURL(game.url).catch(() => {});
    else panel.view.webContents.reload();
  }

  /**
   * Trims temporary HTTP and V8 code caches across all profile sessions WITHOUT
   * closing, reloading, or pausing any running idle game or clearing logins.
   */
  async trimMemory(): Promise<number> {
    const sessions = new Set<Electron.Session>();
    for (const profile of this.config.profiles) {
      sessions.add(getProfileSession(profile));
    }
    for (const panel of this.panels.values()) {
      if (!panel.view.webContents.isDestroyed()) {
        sessions.add(panel.view.webContents.session);
      }
    }
    for (const sess of sessions) {
      await sess.clearCache().catch(() => {});
      await sess.clearCodeCaches({}).catch(() => {});
    }
    return sessions.size;
  }

  async hibernateInactiveGames(): Promise<number> {
    const activeId = this.config.activeGameId;
    let unloaded = 0;
    const touchedSessions = new Set<Electron.Session>();

    for (const [key, panel] of [...this.panels]) {
      if (panel.state.gameId === activeId) continue;
      touchedSessions.add(panel.view.webContents.session);
      this.removePanel(key, panel);
      unloaded += 1;
    }

    for (const gameId of [...this.visitedGames]) {
      if (gameId !== activeId) this.visitedGames.delete(gameId);
    }

    for (const sess of touchedSessions) {
      await sess.clearCache().catch(() => {});
    }

    this.onStateChange();
    return unloaded;
  }

  private googleBlockPromptOpen = false;

  async openProfileAccounts(profileId: string): Promise<ExternalBrowserLaunchSummary> {
    const profile = this.requireProfile(profileId);
    const activeGame =
      this.config.games.find((g) => g.id === this.config.activeGameId) ?? this.config.games[0];
    if (!activeGame) {
      throw new Error(L`Nenhum jogo configurado.`);
    }
    return this.openGameInExternalBrowser(activeGame.id, profile.id, false);
  }

  async openGameInExternalBrowser(
    gameId: string,
    profileId?: string | null,
    normalWindow = false,
  ): Promise<ExternalBrowserLaunchSummary> {
    const game = this.config.games.find((g) => g.id === gameId);
    if (!game) throw new Error(L`Jogo inválido`);

    const targetProfileIds = profileId ? [this.requireProfile(profileId).id] : [...game.profileIds];
    if (targetProfileIds.length === 0) {
      throw new Error(L`Selecione ao menos um perfil para abrir no Chrome/Edge.`);
    }

    const display = screen.getDisplayMatching(this.window.getBounds());
    const workArea = display.workArea;
    const gridRects = computePanelRects({
      width: workArea.width,
      height: workArea.height,
      topBarHeight: 0,
      panelHeaderHeight: 0,
      profileIds: targetProfileIds,
      layoutMode: targetProfileIds.length === 1 ? 'single-full' : game.layoutMode,
      focusedProfileId: null,
    });
    const rectByProfile = new Map(gridRects.map((rect) => [rect.profileId, rect]));

    let browserName = 'Chrome/Edge';
    let isolated = true;
    let launched = 0;
    let existingProfilesUsed = 0;

    for (const pid of targetProfileIds) {
      const profileCfg = this.requireProfile(pid);
      const rect = rectByProfile.get(pid);
      const bounds = rect
        ? {
            x: workArea.x + rect.x,
            y: workArea.y + rect.y,
            width: rect.width,
            height: rect.height,
          }
        : {
            x: workArea.x,
            y: workArea.y,
            width: workArea.width,
            height: workArea.height,
          };

      const res = await openProfileInExternalBrowser({
        url: game.url,
        profileId: pid,
        browserProfileSpec: profileCfg.chromeProfileHint,
        userDataDir: app.getPath('userData'),
        bounds,
        muted: this.config.globalMuted,
        normalWindow,
      });

      browserName = res.browserName;
      isolated = isolated && res.isolated;
      if (res.usedExistingProfile) existingProfilesUsed += 1;
      launched += 1;

      // Unload duplicate embedded panel if this profile was open inside Electron
      const embeddedKey = this.key(game.id, pid);
      const existingPanel = this.panels.get(embeddedKey);
      if (existingPanel && game.launchMode === 'external') {
        this.removePanel(embeddedKey, existingPanel);
      }
    }

    const modeHint =
      existingProfilesUsed === launched
        ? L`perfil existente do navegador`
        : existingProfilesUsed > 0
          ? L`perfis do navegador + isolados`
          : L`perfis isolados`;
    const message = isolated
      ? launched === 1
        ? L`${game.name} aberto no ${browserName} (${modeHint}).`
        : L`${launched} perfis de ${game.name} abertos em grade no ${browserName} (${modeHint}).`
      : L`Chrome/Edge não detectado — ${game.name} aberto no navegador padrão (sem isolamento automático de perfis).`;

    return { launched, browserName, isolated, message };
  }

  private handleGameGoogleBlocked(game: GameConfig, created: ProfileConfig): void {
    if (this.googleBlockPromptOpen || this.window.isDestroyed()) return;
    this.googleBlockPromptOpen = true;
    const profile = { ...created, label: this.labelOf(created) };

    const isFarmRicochet = game.id === 'farmricochet';
    const detail = isFarmRicochet
      ? L`O Google bloqueia "Fazer Login com o Google" dentro de programas como este — isso é política oficial do próprio Google, não problema de segurança do MithHub.\n\n` +
        L`O ${game.name} usa Google ou Ronin Wallet. Clique em "Abrir no Chrome/Edge" para rodar o ${profile.label} em uma janela limpa e isolada do Chrome/Edge oficial do seu PC, onde o login Google e a Ronin Wallet funcionam nativamente.`
      : L`O Google bloqueia "Continuar com Google" dentro de programas como este — isso é política oficial do próprio Google, não problema de segurança do MithHub.\n\n` +
        L`• Se o ${game.name} oferecer login por E-mail/Senha ou Discord, você pode entrar normalmente aqui dentro.\n` +
        L`• Se preferir usar Conta Google, clique em "Abrir no Chrome/Edge" para rodar o ${profile.label} em uma janela limpa e isolada do Chrome/Edge oficial do seu PC.`;

    void dialog
      .showMessageBox(this.window, {
        type: 'info',
        title: L`Login com Google — ${game.name} (${profile.label})`,
        message: L`Entrar no ${game.name} com Conta Google`,
        detail,
        buttons: [L`Abrir no Chrome/Edge (${profile.label})`, L`Voltar ao jogo`],
        defaultId: 0,
        cancelId: 1,
      })
      .then(async ({ response }) => {
        if (response === 0) {
          await this.openGameInExternalBrowser(game.id, profile.id, false);
        }
      })
      .catch(() => {})
      .finally(() => {
        this.googleBlockPromptOpen = false;
      });
  }

  async clearProfileSession(profileId: string): Promise<void> {
    const profile = this.requireProfile(profileId);
    const profileSession = getProfileSession(profile);
    await profileSession.clearStorageData();
    await profileSession.clearCache();

    for (const panel of this.panels.values()) {
      if (panel.state.profileId === profileId && panel.partition === profile.partition) {
        panel.view.webContents.reload();
      }
    }
  }

  async clearGameOriginData(gameUrl: string): Promise<void> {
    let parsed: URL;
    try {
      parsed = new URL(gameUrl);
    } catch {
      return;
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;

    const origin = parsed.origin;
    const host = parsed.hostname.toLowerCase();
    const baseHost = host.startsWith('www.') ? host.slice(4) : host;
    const hostsMatch = (cookieDomain: string | undefined): boolean => {
      if (!cookieDomain) return false;
      const clean = cookieDomain.toLowerCase().replace(/^\./, '');
      return clean === host || clean === baseHost || clean.endsWith(`.${baseHost}`);
    };

    for (const profile of this.config.profiles) {
      const profileSession = getProfileSession(profile);
      try {
        await profileSession.clearStorageData({ origin });
      } catch {
        // ignore storage errors on individual origins
      }
      try {
        const allCookies = await profileSession.cookies.get({});
        for (const cookie of allCookies) {
          if (!hostsMatch(cookie.domain)) continue;
          const domain = (cookie.domain ?? host).replace(/^\./, '');
          const scheme = cookie.secure ? 'https' : 'http';
          const cookieUrl = `${scheme}://${domain}${cookie.path ?? '/'}`;
          await profileSession.cookies.remove(cookieUrl, cookie.name).catch(() => {});
        }
      } catch {
        // ignore cookie iteration failures
      }
    }
  }

  /** `null` gives the choice back to the hub. */
  setPanelZoom(gameId: string, profileId: string, zoomFactor: number | null): void {
    const panel = this.requirePanel(gameId, profileId);
    this.saveZoom(gameId, (game) => (zoomFactor === null ? withoutZoom(game, profileId) : withPanelZoom(game, profileId, zoomFactor)));
    this.applySavedZoom(panel);
    this.layout();
  }

  setGameZoom(gameId: string, zoomFactor: number | null): void {
    this.saveZoom(gameId, (game) => (zoomFactor === null ? withoutZoom(game) : withGameZoom(game, zoomFactor)));
    for (const panel of this.panels.values()) if (panel.state.gameId === gameId) this.applySavedZoom(panel);
    this.layout();
  }

  private applySavedZoom(panel: Panel): void {
    const game = this.config.games.find(({ id }) => id === panel.state.gameId);
    if (game) this.applyZoom(panel, savedZoomFor(game, panel.state.profileId));
  }

  togglePanelMute(gameId: string, profileId: string): void {
    const panel = this.requirePanel(gameId, profileId);
    panel.state.isMuted = !panel.state.isMuted;
    this.applyMute(panel);
    this.onStateChange();
  }

  toggleGlobalMute(persist: (config: AppConfig) => AppConfig): void {
    this.setConfig(persist({ ...this.config, globalMuted: !this.config.globalMuted, globalMutedChosen: true }));
  }

  openPanelDevTools(gameId: string, profileId: string): void {
    this.requirePanel(gameId, profileId).view.webContents.openDevTools({ mode: 'detach' });
  }

  focusPanelPopup(gameId: string, profileId: string): void {
    this.popups.focusPopup(this.key(gameId, profileId));
  }

  recoverPanel(gameId: string, profileId: string): void {
    const panel = this.requirePanel(gameId, profileId);
    const game = this.config.games.find(({ id }) => id === gameId);
    const profile = this.config.profiles.find(({ id }) => id === profileId);
    if (!game || !profile) throw new Error(L`Painel inválido`);
    this.removePanel(this.key(gameId, profileId), panel);
    this.createPanel(game, profile, panel.state);
    this.layout();
  }

  dispose(): void {
    this.valorLight.dispose();
    clearInterval(this.stillTimer);
    this.window.off('minimize', this.placePanels);
    this.window.off('restore', this.placePanels);
    this.window.off('hide', this.placePanels);
    this.window.off('show', this.placePanels);
    for (const timer of this.crashTimers.values()) clearTimeout(timer);
    this.crashTimers.clear();
    this.crashHistory.clear();
    for (const [key, panel] of this.panels) this.removePanel(key, panel);
    for (const accounts of this.accountWindows.values()) accounts.destroy();
  }

  private requireProfile(profileId: string): ProfileConfig {
    const profile = this.config.profiles.find(({ id }) => id === profileId);
    if (!profile) throw new Error(L`Perfil inválido`);
    return profile;
  }

  /** The name as it is now: a panel keeps running across renames. */
  private labelOf(profile: ProfileConfig): string {
    return this.config.profiles.find(({ id }) => id === profile.id)?.label ?? profile.label;
  }

  private key(gameId: string, profileId: string): string {
    return `${gameId}:${profileId}`;
  }

  private requirePanel(gameId: string, profileId: string): Panel {
    const panel = this.panels.get(this.key(gameId, profileId));
    if (!panel) throw new Error(L`Painel indisponível`);
    return panel;
  }

  private applyMute(panel: Panel): void {
    panel.view.webContents.setAudioMuted(panel.state.isMuted || this.config.globalMuted);
  }

  private applyZoom(panel: Panel, zoomFactor: number): void {
    if (zoomFactor !== panel.state.zoomFactor) this.dropPicture(panel);
    panel.view.webContents.setZoomFactor(zoomFactor);
    panel.state.zoomFactor = zoomFactor;
  }

  /** Keeps the zoom for the next start. */
  private saveZoom(gameId: string, change: (game: GameConfig) => GameConfig): void {
    const next = {
      ...this.config,
      games: this.config.games.map((game) => (game.id === gameId ? change(game) : game)),
    };
    this.config = this.persistConfig ? this.persistConfig(next) : next;
  }

  private readonly placePanels = (): void => {
    for (const panel of this.panels.values()) this.placePanel(panel);
  };

  private placePanel(panel: Panel, releaseParking = false): void {
    const { view, bounds, displayed, parking } = panel;
    if ((panel.controlled || (parking && !releaseParking)) && (!displayed || this.window.isMinimized() || !this.window.isVisible())) {
      const width = bounds.width || 960;
      const height = bounds.height || 540;
      if (!parking) {
        // Keep the renderer and keyboard target alive between commands until the panel is shown again.
        panel.parking = createParkingWindow(width, height);
        this.window.contentView.removeChildView(view);
        panel.parking.contentView.addChildView(view);
      } else if (parking.getContentBounds().width !== width || parking.getContentBounds().height !== height) {
        parking.setContentSize(width, height);
      }
      view.setBounds({ x: 0, y: 0, width, height });
      // Awake before it is shown: a page that thinks it is hidden would not answer the bridge.
      this.setAsleep(panel, false);
      view.setVisible(true);
      this.applyPriority(panel);
      return;
    }

    // Awake before it is shown, or it would wait for frames that never come.
    const live = this.onScreen(panel);
    if (live) this.setAsleep(panel, false);
    if (live && panel.reveal) {
      // A hidden page does not take a new size: shown for the resize itself, hidden again until it has drawn.
      view.setVisible(true);
      view.setBounds(bounds);
      view.setVisible(false);
    } else {
      view.setBounds(bounds);
      view.setVisible(live);
    }
    if (parking) {
      parking.contentView.removeChildView(view);
      const children = this.window.contentView.children;
      const ordered = [...this.panels.values()];
      const next = ordered.slice(ordered.indexOf(panel) + 1).find((entry) => children.includes(entry.view));
      this.window.contentView.addChildView(view, next ? children.indexOf(next.view) : children.length);
      panel.parking = undefined;
      clearTimeout(panel.parkingTimer);
      panel.parkingTimer = undefined;
      parking.destroy();
    }
    this.syncSleep(panel);
  }

  /** A parked panel left without commands goes back to the window, where a hidden page can sleep. */
  private releaseParkingLater(panel: Panel): void {
    clearTimeout(panel.parkingTimer);
    panel.parkingTimer = setTimeout(() => {
      panel.parkingTimer = undefined;
      if (this.window.isDestroyed() || panel.controlled || !panel.parking || ![...this.panels.values()].includes(panel)) return;
      this.placePanel(panel, true);
    }, PARKING_IDLE_MS);
  }

  private shouldSleep(panel: Panel): boolean {
    return pageShouldSleep({
      gameId: panel.state.gameId,
      displayed: this.onScreen(panel),
      controlled: panel.controlled,
      parked: panel.parking !== undefined,
      keepAwake: panel.keepAwake,
      awakeUntil: panel.awakeUntil,
      now: Date.now(),
    });
  }

  /** Puts the page to sleep or wakes it as its place asks; only for a panel already placed. */
  private syncSleep(panel: Panel): void {
    const contents = panel.view.webContents;
    // A page that closes itself is taken from its view a moment before 'destroyed' is told.
    if (contents?.isDestroyed() !== false) return;
    if (!this.shouldSleep(panel)) {
      this.setAsleep(panel, false);
    } else if (!panel.asleep) {
      try {
        // This alone tells the page it is hidden. Showing and hiding it here told it twice more, and
        // ValorIdle answers each one with a request to its server.
        contents.setBackgroundThrottling(true);
        panel.asleep = true;
      } catch {
        // A page going away: nothing to save.
      }
    }
    this.applyPriority(panel);
  }

  private setAsleep(panel: Panel, asleep: boolean): void {
    const contents = panel.view.webContents;
    if (panel.asleep === asleep || contents?.isDestroyed() !== false) return;
    try {
      contents.setBackgroundThrottling(asleep);
      panel.asleep = asleep;
    } catch {
      // A page going away.
    }
  }

  /** When the wake runs out the page sleeps again, if it is still hidden. */
  private scheduleSleep(panel: Panel): void {
    clearTimeout(panel.sleepTimer);
    const wait = panel.awakeUntil - Date.now();
    if (wait <= 0) return;
    panel.sleepTimer = setTimeout(() => {
      panel.sleepTimer = undefined;
      if (!this.window.isDestroyed() && [...this.panels.values()].includes(panel)) this.syncSleep(panel);
    }, wait + 50);
  }

  /** Below normal only while the game is in Ultra Eco and the page is hidden; the PID changes with the process. */
  private applyPriority(panel: Panel): void {
    const contents = panel.view.webContents;
    if (contents.isDestroyed() || contents.isCrashed()) return;
    const low = pageLowPriority({ night: this.night.has(panel.state.gameId), gameId: panel.state.gameId, displayed: this.onScreen(panel), controlled: panel.controlled });
    let pid = 0;
    try {
      pid = contents.getOSProcessId();
    } catch {
      return;
    }
    if (!Number.isInteger(pid) || pid <= 0) return;
    const mark = `${pid}:${low}`;
    if (panel.priority === mark || (!low && panel.priority === undefined)) return;
    panel.priority = mark;
    try {
      os.setPriority(pid, low ? os.constants.priority.PRIORITY_BELOW_NORMAL : os.constants.priority.PRIORITY_NORMAL);
    } catch {
      // Not allowed on this system: only the share of the CPU changes.
    }
  }

  /** Keeps a resized panel hidden until its page has drawn at the new size. */
  private revealAfterDrawing(panel: Panel, width: number, height: number): void {
    const token = {};
    panel.reveal = token;
    const show = (): void => {
      if (panel.reveal !== token) return;
      panel.reveal = undefined;
      if (!this.window.isDestroyed() && [...this.panels.values()].includes(panel)) this.placePanel(panel);
    };
    setTimeout(show, REVEAL_TIMEOUT_MS);
    // A sleeping page draws no frames: woken first, so the wait is not the whole time limit.
    this.setAsleep(panel, false);
    drawnAt(panel.view.webContents, width, height).then(show, show);
  }

  private createPanel(game: GameConfig, profile: ProfileConfig, previous?: PanelRuntimeState, closedItself = false): void {
    const key = this.key(game.id, profile.id);
    const view = new WebContentsView({
      webPreferences: {
        session: getProfileSession(profile),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    });
    const { webContents } = view;
    const state: PanelRuntimeState = {
      gameId: game.id,
      profileId: profile.id,
      title: game.name,
      url: game.url,
      isLoading: !closedItself,
      isCrashed: closedItself,
      errorText: null,
      isMuted: previous?.isMuted ?? false,
      zoomFactor: previous?.zoomFactor ?? savedZoomFor(game, profile.id),
      hasPopup: false,
    };
    const panel: Panel = {
      view,
      state,
      sourceUrl: game.url,
      partition: profile.partition,
      bounds: { x: 0, y: 0, width: 960, height: 540 },
      displayed: false,
      controlled: false,
      asleep: false,
      awakeUntil: Date.now() + LOAD_AWAKE_MS,
      keepAwake: false,
      liveUntil: Date.now() + STILL_LOAD_MS,
    };
    const update = (changes: Partial<PanelRuntimeState>): void => {
      if (this.panels.get(key) !== panel) return;
      // Only a real change is worth redrawing the screen: ads and frames inside the page load all the time.
      if (Object.entries(changes).every(([name, value]) => state[name as keyof PanelRuntimeState] === value)) return;
      Object.assign(state, changes);
      this.onStateChange();
    };

    view.setVisible(false);
    view.setBounds(panel.bounds);
    this.window.contentView.addChildView(view);
    this.panels.set(key, panel);
    this.applyMute(panel);
    restrictWebNavigation(webContents);
    this.popups.watch(
      key,
      webContents,
      profile.partition,
      (hasPopup) => update({ hasPopup }),
      this.onGameLiveChannelLink
        ? (channel) => !this.justAsked(game.id, profile.id) || this.onGameLiveChannelLink!(game.id, channel)
        : undefined,
      () => this.handleGameGoogleBlocked(game, profile),
    );

    const inspectMainGoogleBlock = (url: string): void => {
      if (!isGoogleEmbeddedRejectionUrl(url)) return;
      if (!webContents.isDestroyed()) {
        void webContents.loadURL(game.url).catch(() => {});
      }
      this.handleGameGoogleBlocked(game, profile);
    };
    webContents.on('did-navigate', (_event, url) => inspectMainGoogleBlock(url));
    webContents.on('did-redirect-navigation', (_event, url) => inspectMainGoogleBlock(url));

    webContents.on('did-start-loading', () => {
      if (webContents.isLoadingMainFrame()) update({ isLoading: true, errorText: null });
    });
    webContents.on('did-stop-loading', () => update({ isLoading: false }));
    webContents.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
      if (!isMainFrame || code === -3) return;
      update({ isLoading: false, errorText: description });
      if (isConnectionError(code)) this.retryOffline(key, panel);
    });
    webContents.on('page-title-updated', (_event, title) => update({ title }));
    webContents.on('did-navigate', (_event, url) => {
      update({ url, isCrashed: false });
      clearTimeout(panel.offlineTimer);
      panel.offlineTries = 0;
      if (state.zoomFactor !== webContents.getZoomFactor()) this.applyZoom(panel, state.zoomFactor);
    });
    webContents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame) update({ url });
    });
    webContents.on('dom-ready', () => {
      if (webContents.isDestroyed()) return;
      void webContents.executeJavaScript(GAME_NOTIFICATION_OBSERVER_SCRIPT).catch(() => {});
    });
    webContents.on('console-message', (ev) => {
      const parsed = parseGameNotificationConsoleMessage(ev.message);
      if (!parsed) return;
      this.onUniversalGameAlert?.('notification', {
        gameId: game.id,
        gameName: game.name,
        profileId: profile.id,
        profileLabel: this.labelOf(profile),
        title: parsed.title,
        body: parsed.body,
      });
    });
    webContents.once('destroyed', () => this.pageClosedItself(key, panel));
    webContents.on('render-process-gone', (_event, details) => {
      // The next process gets its priority again.
      panel.priority = undefined;
      if (this.dropPicture(panel)) this.placePanel(panel);
      update({ isCrashed: true, isLoading: false, errorText: details.reason });
      if (details.reason !== 'clean-exit') {
        const autoRecovering = this.scheduleCrashAutoRecover(game.id, profile.id);
        this.onUniversalGameAlert?.('crash', {
          gameId: game.id,
          gameName: game.name,
          profileId: profile.id,
          profileLabel: this.labelOf(profile),
          title: details.reason || 'crashed',
          body: '',
          autoRecovering,
        });
      }
    });
    webContents.on('did-start-navigation', (event) => {
      // A new document starts awake for a while and forgets an old keep-awake request.
      if (!event.isMainFrame || event.isSameDocument || this.panels.get(key) !== panel) return;
      panel.keepAwake = false;
      panel.liveUntil = Date.now() + STILL_LOAD_MS;
      if (this.dropPicture(panel)) this.placePanel(panel);
      panel.awakeUntil = wakeDeadline(panel.awakeUntil, Date.now(), LOAD_AWAKE_MS);
      this.scheduleSleep(panel);
      this.setAsleep(panel, false);
    });
    webContents.on('did-finish-load', () => {
      if (this.panels.get(key) === panel) this.applyPriority(panel);
    });
    webContents.on('input-event', (_event, input) => {
      if (input.type === 'mouseDown' || input.type === 'mouseWheel' || input.type === 'rawKeyDown' || input.type === 'keyDown') {
        this.inputAt.set(this.key(game.id, profile.id), Date.now());
        if (input.type !== 'mouseWheel') noteTouch(webContents);
      }
    });
    webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || this.modalOpen || this.controlInput.has(webContents)) return;

      if (
        input.key === 'Escape' &&
        !input.control &&
        !input.meta &&
        !input.alt &&
        !input.shift &&
        this.focusedProfileId !== null
      ) {
        event.preventDefault();
        this.setFocusedProfile(null);
        return;
      }

      if ((input.control || input.meta) && !input.alt && !input.shift && input.key === '0') {
        event.preventDefault();
        this.onSwitchToLives?.();
        return;
      }

      if ((input.control || input.meta) && !input.alt && !input.shift && /^[1-9]$/.test(input.key)) {
        const targetGame = this.config.games[Number(input.key) - 1];
        if (targetGame) {
          event.preventDefault();
          if (targetGame.id !== this.config.activeGameId) {
            this.switchGame(targetGame.id);
          }
        }
      }
    });

    this.onPanelCreated?.(game.id, webContents, profile.id);
    if (closedItself) return;
    void this.firstAddress(game, webContents).then((url) => (webContents.isDestroyed() ? undefined : webContents.loadURL(url))).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ERR_ABORTED' && !state.isCrashed && state.errorText === null) {
        update({ isLoading: false, errorText: error.message });
      }
    });
  }

  /** Answers whether the page will be opened again by itself. */
  private scheduleCrashAutoRecover(gameId: string, profileId: string): boolean {
    if (this.config.autoRecoverCrashedTabs === false) return false;
    const key = this.key(gameId, profileId);
    if (this.crashTimers.has(key)) return true;
    if (this.suspendedPanels.has(key)) return false;
    const now = Date.now();
    const recent = (this.crashHistory.get(key) ?? []).filter((ts) => now - ts < 10 * 60_000);
    // Falling again and again: one try each half hour, so a whole night is not lost to a bad moment.
    const delaysMs = [3_000, 10_000, 30_000];
    const delayMs = delaysMs[recent.length] ?? CRASH_RETRY_MS;
    recent.push(now);
    this.crashHistory.set(key, recent);

    const timer = setTimeout(() => {
      this.crashTimers.delete(key);
      if (this.window.isDestroyed() || this.suspendedPanels.has(key)) return;
      const current = this.panels.get(key);
      if (!current || !current.state.isCrashed) return;
      try {
        this.recoverPanel(gameId, profileId);
        this.onStateChange();
      } catch {
        // Ignore if game/profile was removed meanwhile
      }
    }, delayMs);
    this.crashTimers.set(key, timer);
    return true;
  }

  /** The page did not open for lack of connection: tries again by itself, further and further apart. */
  private retryOffline(key: string, panel: Panel): void {
    clearTimeout(panel.offlineTimer);
    const tries = panel.offlineTries ?? 0;
    panel.offlineTries = tries + 1;
    panel.offlineTimer = setTimeout(() => {
      const contents = panel.view.webContents;
      if (this.window.isDestroyed() || this.panels.get(key) !== panel || contents.isDestroyed()) return;
      if (!panel.state.errorText || panel.state.isCrashed || contents.isLoadingMainFrame()) return;
      if (net.isOnline()) contents.reload();
      else this.retryOffline(key, panel);
    }, OFFLINE_RETRY_MS[Math.min(tries, OFFLINE_RETRY_MS.length - 1)]);
  }

  private removePanel(key: string, panel: Panel): void {
    const timer = this.crashTimers.get(key);
    if (timer) {
      clearTimeout(timer);
      this.crashTimers.delete(key);
    }
    this.panels.delete(key);
    clearTimeout(panel.sleepTimer);
    clearTimeout(panel.offlineTimer);
    clearTimeout(panel.parkingTimer);
    this.popups.closePopup(key);
    if (panel.parking) {
      panel.parking.contentView.removeChildView(panel.view);
      panel.parking.destroy();
    } else if (!this.window.isDestroyed()) {
      this.window.contentView.removeChildView(panel.view);
    }
    // A page that closed itself takes view.webContents away with it.
    const contents = panel.view.webContents as WebContents | undefined;
    if (contents && !contents.isDestroyed()) contents.close();
  }

  /**
   * The page closed itself (window.close()). A blank page keeps its place, shown as crashed, because
   * everything here goes through view.webContents; the crash timers open the game again.
   */
  private pageClosedItself(key: string, panel: Panel): void {
    // removePanel forgets the panel before closing it: here only when nobody asked.
    if (this.window.isDestroyed() || this.panels.get(key) !== panel) return;
    const { gameId, profileId } = panel.state;
    const game = this.config.games.find(({ id }) => id === gameId);
    const profile = this.config.profiles.find(({ id }) => id === profileId);
    this.removePanel(key, panel);
    if (!game || !profile) return;
    this.createPanel(game, profile, panel.state, true);
    this.scheduleCrashAutoRecover(gameId, profileId);
    this.layout();
  }

  /** Only a click opens a stream: a script alone would pass the limit and take the points of the others. */
  private justAsked(gameId: string, profileId: string): boolean {
    if (Date.now() - this.lastInputAt(gameId, profileId) <= 5_000) return true;
    // A click inside a frame of another site may not reach the page's input-event.
    return this.window.isFocused() && this.isDisplayed(gameId, profileId) && powerMonitor.getSystemIdleTime() <= 2;
  }
}
