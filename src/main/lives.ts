import path from 'node:path';
import { BaseWindow, ipcMain, powerMonitor, shell, WebContentsView, type IpcMainEvent, type Rectangle, type Session, type WebContents } from 'electron';
import { readDataFile, writeDataFile } from '../config/safe-file';
import {
  buildLiveChannelId,
  buildLiveChannelUrl,
  DEFAULT_MAX_OPEN_LIVE_STREAMS,
  filterLiveChannelsByEnabledGames,
  getSupportedLiveGameIds,
  isAllowedLiveExternalUrl,
  LIVE_LOW_QUALITY_CHANNEL,
  LIVES_PARTITION,
  MAX_LIVES_PER_ACCOUNT,
  MAX_OPEN_LIVE_STREAMS,
  parseInterceptableLiveChannelUrl,
  parseLiveChannelInput,
  resolveEnabledLiveGameIds,
  resolveLiveProfileKey,
  planLiveLoad,
  parseChannelPoints,
  shouldBlockLiveEcoRequest,
  decodedFps,
  FOCUS_RELOAD_AFTER_MS,
  kickHiddenBounds,
  KICK_HIDDEN_CSS,
  liveMaySleep,
  livePollMs,
  LOW_QUALITY_MAX_HEIGHT,
  nextHighLooks,
  pickNightReload,
  quietReloadDue,
  readPlayerLook,
  shouldFixQuality,
  sleepBroke,
  sleepWasNotIt,
  watchedStep,
  type LivePlayerLook,
  type LiveReloadWant,
  type LiveAccountState,
  type LiveAuthStatus,
  type LiveChannel,
  type LiveLayoutMode,
  type LivePanelRect,
  type LivePanelRuntimeState,
  type LivePlatform,
  type LivesConfig,
  type LivesSnapshot,
  type LiveSourceDiagnostic,
  type LoadOnlineLivesResult,
} from '../shared/lives';
import { cleanBonuses, cleanRedeemChoice, LIVE_BONUS_RULES, redeemInPage, redemptionTurn, REDEMPTIONS_KEPT, shownRedemptions, type LiveBonus, type RedeemAnswer } from '../shared/live-redeem';
import type { DiaryLiveLook } from '../shared/consumption-diary';
import { addLiveGain, liveActivity, normalizeLiveLog, NOT_EARNING_AFTER_MS, type LiveLog } from '../shared/live-log';
import {
  channelLeftFor,
  DEFAULT_LIVE_CHECK_MINUTES,
  judgeLook,
  LIVE_CONFIRM_MS,
  planLiveSwitch,
  rankLiveChannels,
  type LiveCheckMinutes,
  type LiveCheckReport,
  type LiveLook,
} from '../shared/live-rotation';
import type { AppConfig } from '../shared/types';
import { BOTTOM_BAR_HEIGHT, PANEL_HEADER_HEIGHT, SIDEBAR_WIDTH, TOP_BAR_HEIGHT } from './layout';
import { checkAllLiveAuth, getLivesSession, LiveAuthManager } from './live-auth';
import { checkLiveChannel } from './live-check';
import { LiveDiscoveryService, type LiveDiscoveryContext } from './live-discovery';
import { computeLivePanelRects, LIVES_TOOLBAR_HEIGHT } from './live-layout';
import { CLAIM_CHEST_JS, CLAIM_KICK_DAILY_JS, PAUSE_KICK_EXTRAS_JS, READ_PLAYER_JS, READ_POINTS_JS, REFRESH_KICK_POINTS_JS } from './live-scripts';
import { PopupManager, restrictWebNavigation } from './popups';
import { getCleanChromeUserAgent } from './sessions';
import { L } from '../shared/messages';

interface LivePanel {
  /** Account whose login it uses (a profile ID or the isolated one). */
  account: string;
  view: WebContentsView;
  state: LivePanelRuntimeState;
  bounds: Rectangle;
  displayed: boolean;
  compactCssKey?: string;
  /** The chest was clicked; it only counts once the page took it away. */
  chestClicked?: boolean;
  /** Clicks in a row on a chest that stays there; after some, it is left alone for a while. */
  chestTries: number;
  chestPausedUntil: number;
  /** No redemption is tried here before this, and why. */
  redeemPausedUntil: number;
  redeemProblem?: string;
  /** Last time Kick's page was told to ask for the balance again. */
  pointsAskedAt: number;
  /** The balance was read since the stream opened: only from then on a bigger number is a gain. */
  pointsRead?: boolean;
  /** Where the video was at the last look, and for how many looks it has not moved. */
  videoTime: number | null;
  frozenLooks: number;
  /** It was live at some point, so "off" means it ended and not that the player is waiting for it. */
  seenLive: boolean;
  /** Last time the balance grew, or when the stream was opened. */
  earnedAt: number;
  earnedOnce?: boolean;
  openedAt: number;
  freeMemoryAt: number;
  /** First look that found the stream off; it only counts as ended when a later one agrees. */
  offSince?: number;
  /** Last time the page itself was loaded (open or reload). */
  loadedAt: number;
  /** Loads in a row after the page failed or closed, and the longest wait between two of them. */
  failedTries: number;
  retryMaxMs: number;
  /** Last time the page answered a look, even one that came late. */
  answeredAt: number;
  /** A reload that waits for a moment when nothing is under way. */
  reloadWant?: LiveReloadWant;
  /** Looks in a row above the lowest quality, and the last time that made it reload. */
  highLooks: number;
  qualityFixedAt: number;
  /** Quality reloads since a look last found the lowest quality. */
  qualityTries: number;
  /** What Kick's page had written down as its quality at the last look. */
  keptQuality?: string;
  /** Most recent count of other videos found playing in Kick's page. */
  otherVideos?: number;
  /** Decoded frames at the last look, for the real frame rate. */
  frames: number | null;
  /** Looks in a row where Kick's page was narrower than its desktop layout, and readings without the balance. */
  narrowLooks: number;
  pointsMissed: number;
  /** Work in the page that needs it awake (redeeming, chest, points). */
  wakeHolds: number;
  /** The style changes of the page, one after the other. */
  cssTurn?: Promise<void>;
}

const MINI_ZOOM = 0.55;
const FULL_ZOOM = 1.0;
const POINTS_READ_MS = 60_000;
/** Kick gives points every 5 minutes. */
const KICK_POINTS_ASK_MS = 5 * 60_000;
/** By then the page has shown the balance, when there is one. */
const POINTS_SHOWN_AFTER_MS = 4 * 60_000;
/**
 * Narrower than this, Kick draws its phone page, where the chat and the points do not exist.
 * A hidden stream gets this size, and one shown small gets a smaller zoom instead.
 */
const KICK_MIN_WIDTH = 1100;
/** Looks in a row that found Kick's page too narrow before hidden Kick streams go back to their full size. */
const KICK_NARROW_LOOKS = 2;
/** Readings in a row without the balance a Kick stream showed before, at the small size. */
const KICK_POINTS_MISSED = 3;
const MIN_ZOOM = 0.25;
/** Memory is given back once the page settled, and then from time to time. */
const FREE_MEMORY_FIRST_MS = 90_000;
const FREE_MEMORY_EVERY_MS = 10 * 60_000;
const SAVE_LOG_MS = 60_000;
/** After starting, the partners are only known once the game logged in: it tries often for this long. */
const START_WINDOW_MS = 10 * 60_000;
const START_RETRY_MS = 30_000;
/** Then, while there are free places, it only looks from time to time. */
const FILL_RETRY_MS = 5 * 60_000;
/** Twitch's and Kick's channels come in separate messages: both are waited for before choosing. */
const LIST_SETTLE_MS = 2_000;

/** Pictures looked up in a row wait this long between them. */
const AVATAR_GAP_MS = 400;
/** A live stream that is not playing after this long is loaded again. */
const STUCK_AFTER_MS = 5 * 60_000;
const CHEST_TRIES = 5;
const CHEST_PAUSE_MS = 10 * 60_000;
/** Longer than everything a try waits for inside the page. */
const REDEEM_TIMEOUT_MS = 30_000;
const REDEEM_CONFIRM_LOOKS = 8;
const REDEEM_CONFIRM_MS = 2_500;
/** After a try that bought nothing, the channel waits this long. */
const REDEEM_PAUSE_MS: Record<Exclude<RedeemAnswer, 'clicked'> | 'unconfirmed', number> = {
  'no-panel': 10 * 60_000,
  unavailable: 30 * 60_000,
  unconfirmed: 60 * 60_000,
  'no-reward': 6 * 60 * 60_000,
  price: 6 * 60 * 60_000,
};
/** The video did not move in this many looks in a row: it is stopped, whatever the player says. */
const FROZEN_LOOKS = 2;
/** A stream that stopped asleep often moves again by itself when the internet comes back. */
const STOPPED_WAIT_MS = 30_000;
/** A page that failed or closed is loaded again after this, then twice as long each time up to the longest wait. */
const RETRY_FIRST_MS = 30_000;
const RETRY_NETWORK_MAX_MS = 60_000;
const RETRY_PAGE_MAX_MS = 5 * 60_000;
const RETRIES_PER_LOOK = 3;
/** Playing this long after a load, the page is fine again. */
const RETRY_FORGET_MS = 10 * 60_000;
/** Without any answer for this long, not even a late one, the page is stuck. */
const HUNG_AFTER_MS = 3 * 60_000;
/** Measured: while the page loads nothing answers, even with the video already playing. */
const LOADING_HUNG_AFTER_MS = 10 * 60_000;
/** Awake and playing this long after its video stopped asleep, a stream may sleep again; only this many times. */
const SLEEP_AGAIN_MS = 30 * 60_000;
const SLEEP_AGAIN_TIMES = 2;
/** A channel's site that answers without saying whether it is live (Kick refuses at times): a stopped stream is tried this often. */
const UNSURE_RELOAD_MS = 30 * 60_000;
/** Pictures found are written to disk in groups. */
const AVATAR_BATCH = 8;
/** For this long, what a channel's own page said is worth more than the game's list. */
const LOOK_TRUST_MS = 5 * 60_000;
/** A longer silence between two looks at the players means the PC was asleep. */
const SLEPT_AFTER_MS = 90_000;
const AFTER_SLEEP_MS = 30_000;
/** Nobody touching the PC for this long is not watching, even with a stream open on the whole screen. */
const AWAY_AFTER_S = 5 * 60;

/**
 * Per-Session set of WebContents IDs currently running in Live Eco Mode.
 * Scoping strictly by `webContentsId` guarantees we NEVER block any request
 * from game tabs, login windows, or a live focused in "Ver / Chat" mode,
 * even when Lives shares `persist:profile-1` with game views.
 */
const liveEcoBlockedWebContentsBySession = new WeakMap<Session, Set<number>>();

function ensureLiveEcoRequestHook(targetSession: Session): Set<number> {
  let blockedIds = liveEcoBlockedWebContentsBySession.get(targetSession);
  if (!blockedIds) {
    blockedIds = new Set<number>();
    liveEcoBlockedWebContentsBySession.set(targetSession, blockedIds);
    const idsRef = blockedIds;
    targetSession.webRequest.onBeforeRequest((details, callback) => {
      if (
        typeof details.webContentsId === 'number' &&
        idsRef.has(details.webContentsId) &&
        shouldBlockLiveEcoRequest(details.url, details.resourceType)
      ) {
        callback({ cancel: true });
        return;
      }
      callback({});
    });
  }
  return blockedIds;
}

/**
 * Lightweight reversible CSS injected ONLY in Mini/Hidden modes (removed
 * immediately when focused in fullscreen "Ver / Chat" or Grid mode) to hide
 * heavy Twitch/Kick chat sidebars and navigation chrome so video players stay
 * active while dramatically reducing DOM/emote RAM and CPU usage.
 */
const COMPACT_LIVE_CSS = `
  /* Twitch: hide chat column, left sidebar and top nav while compact */
  .right-column,
  [data-a-target="right-column-chat-bar"],
  .side-nav,
  [data-a-target="side-nav-bar"],
  nav.top-nav,
  [data-a-target="top-nav-container"] {
    display: none !important;
  }
  /* Kick: hide chatroom sidebar and left navigation while compact */
  #channel-chatroom,
  [data-testid="chatroom"],
  aside[class*="sidebar"],
  nav[aria-label*="Sidebar"] {
    display: none !important;
  }
`;

export function getDefaultLivesConfig(): LivesConfig {
  return {
    layoutMode: 'hidden',
    muteByDefault: true,
    lowQualityTwitch: true,
    maxOpenStreams: DEFAULT_MAX_OPEN_LIVE_STREAMS,
    sessionProfileId: 'profile-1',
    pinnedChannels: [],
  };
}

/** An account allowed to keep streams open. */
interface LiveSlot {
  id: string;
  profileId: string | null;
  partition: string;
  max: number;
}

const NO_AUTH: Record<LivePlatform, LiveAuthStatus> = { twitch: 'unknown', kick: 'unknown' };

export class LiveManager {
  private readonly panels = new Map<string, LivePanel>();
  private readonly openOrder: string[] = [];
  private hibernatedChannels: Array<{ channel: LiveChannel; account: string }> = [];
  private readonly authManager: LiveAuthManager;
  private readonly popups: PopupManager;
  private active = false;
  private modalOpen = false;
  private catalogOpen = false;
  private focusedChannelId: string | null = null;
  private panelRects: LivePanelRect[] = [];
  private authByAccount: Record<string, Record<LivePlatform, LiveAuthStatus>> = {};
  private isDiscovering = false;
  private lastDiscoveredAt: number | null = null;
  private discoveredChannels: LiveChannel[] = [];
  private sources: LiveSourceDiagnostic[] = [];
  private playerPollTimer: NodeJS.Timeout | null = null;
  private pointsReadAt = 0;
  private polledAt = Date.now();
  private readonly log: LiveLog;
  private logSavedAt = Date.now();
  private checkedAt = Date.now();
  private checking = false;
  /** Second look at a stream that seemed to have ended. */
  private recheckAt: number | null = null;
  /** Until when the hub still tries to open streams by itself after starting. */
  /** Free places are filled until all are taken or the person closes one. */
  private filling = true;
  /** When each stream's page closed itself, by channel. */
  private readonly closedItself = new Map<string, number[]>();
  private hurryUntil = Date.now() + START_WINDOW_MS;
  private listTimer: NodeJS.Timeout | null = null;
  private startTriedAt = 0;
  private redeeming = false;
  /** Ultra Eco: slower looks, old pages are loaded again. */
  private night = false;
  /** Streams that stopped while asleep: they stay awake for a while, and until the app closes when it goes on happening. */
  private readonly sleepless = new Map<string, { why: 'video' | 'points'; at: number }>();
  private readonly videoStops = new Map<string, number>();
  /** Streams that earn nothing awake either (Twitch credits only a few at once): that is no reason to wake them. */
  private readonly poor = new Set<string>();
  /** Kick drew its phone page at the small hidden size once: hidden Kick streams keep the full size. */
  private kickSmallOff = false;
  /** The person asked for lives before the list of channels existed: the free places wait for it. */
  private loadAsked = false;
  private check: LiveCheckReport = { at: null, running: false, offline: false, waiting: [], lastSwitch: null };
  private readonly looks = new Map<string, { live: boolean; at: number }>();
  private foundAvatars: Record<string, string> = {};
  private loadingOnline = false;
  private readonly avatarTried = new Set<string>();
  private loadingAvatars = false;
  private disposed = false;
  private notificationSeq = 0;
  private lastNotification: { id: number; message: string; kind: 'info' | 'error' } | null = null;

  constructor(
    private readonly window: BaseWindow,
    private readonly discovery: LiveDiscoveryService,
    private readonly discoveryCtx: LiveDiscoveryContext,
    private readonly onStateChange: () => void,
    private readonly updateLivesConfig: (updater: (prev: LivesConfig) => LivesConfig) => AppConfig,
    private readonly getAppConfig: () => AppConfig,
    private readonly logFile: string,
    private readonly onSwitchGameByIndex?: (index: number) => void,
  ) {
    this.log = this.loadLog();
    this.authManager = new LiveAuthManager(window, this.kickReadChanged);
    this.popups = new PopupManager(window);
    this.syncPinnedToDiscovered();
    void this.refreshAuth();
    this.discovery.onListChange = () => {
      if (this.listTimer) clearTimeout(this.listTimer);
      this.listTimer = setTimeout(() => void this.listArrived(), LIST_SETTLE_MS);
    };
    this.startPolling();
    ipcMain.on(LIVE_LOW_QUALITY_CHANNEL, this.answerLowQuality);
    this.window.on('minimize', this.syncLiveEcoRuntime);
    this.window.on('restore', this.syncLiveEcoRuntime);
    this.window.on('hide', this.syncLiveEcoRuntime);
    this.window.on('show', this.syncLiveEcoRuntime);
  }

  private pollMs(): number {
    return livePollMs(this.night);
  }

  private startPolling(): void {
    if (this.playerPollTimer) clearInterval(this.playerPollTimer);
    this.playerPollTimer = setInterval(() => {
      void this.pollPlayerStatuses();
    }, this.pollMs());
  }

  /**
   * Ultra Eco: the players are looked at less often, and pages open for hours are loaded again one at a time. Off, all goes back as it was.
   */
  setNight(on: boolean): void {
    if (this.night === on || this.disposed) return;
    this.night = on;
    this.startPolling();
    if (!on) {
      for (const panel of this.panels.values()) if (panel.reloadWant?.reason === 'night') panel.reloadWant = undefined;
    }
    this.syncLiveEcoRuntime();
    this.onStateChange();
  }

  /** Asked by src/preload/live.ts when a stream's page starts. */
  private readonly answerLowQuality = (event: IpcMainEvent): void => {
    const ours = [...this.panels.values()].some(({ view }) => view.webContents === event.sender);
    event.returnValue = ours && (this.livesConfig.lowQualityTwitch ?? true);
  };

  private get livesConfig(): LivesConfig {
    return this.getAppConfig().lives ?? getDefaultLivesConfig();
  }

  getLiveProcessIds(): Array<{ channelId: string; pid: number; look: DiaryLiveLook }> {
    const list: Array<{ channelId: string; pid: number; look: DiaryLiveLook }> = [];
    for (const [channelId, panel] of this.panels) {
      if (panel.view.webContents.isDestroyed()) continue;
      try {
        const pid = panel.view.webContents.getOSProcessId();
        if (Number.isInteger(pid) && pid > 0) {
          const { asleep, pageHidden, video } = panel.state;
          list.push({ channelId, pid, look: { asleep: asleep === true, hidden: pageHidden ?? null, height: video?.height ?? null, fps: video?.fps ?? null, ...(panel.keptQuality === undefined ? {} : { kept: panel.keptQuality }), ...(panel.otherVideos === undefined ? {} : { others: panel.otherVideos }) } });
        }
      } catch {
        // ignore if process not ready or destroyed
      }
    }
    return list;
  }

  private resolveSessionProfileId(): string | null {
    const raw = this.livesConfig.sessionProfileId;
    if (raw === null) return null;
    const profiles = this.getAppConfig().profiles;
    if (typeof raw === 'string' && profiles.some((p) => p.id === raw)) {
      return raw;
    }
    return profiles[0]?.id ?? null;
  }

  private partitionOf(accountId: string): string {
    return this.getAppConfig().profiles.find((p) => p.id === accountId)?.partition ?? LIVES_PARTITION;
  }

  private get mainAccount(): string {
    return resolveLiveProfileKey(this.resolveSessionProfileId());
  }

  /** The main account first, then the others the person turned on. */
  private slots(): LiveSlot[] {
    const main = this.mainAccount;
    const chosen = this.livesConfig.livesByAccount ?? {};
    return [
      {
        id: main,
        profileId: this.resolveSessionProfileId(),
        partition: this.partitionOf(main),
        max: Math.min(MAX_LIVES_PER_ACCOUNT, Math.max(1, this.livesConfig.maxOpenStreams)),
      },
      ...this.getAppConfig()
        .profiles.filter(({ id }) => id !== main && (chosen[id] ?? 0) > 0)
        .map(({ id, partition }) => ({ id, profileId: id, partition, max: Math.min(MAX_LIVES_PER_ACCOUNT, chosen[id]) })),
    ];
  }

  private authOf(accountId: string): Record<LivePlatform, LiveAuthStatus> {
    return this.authByAccount[accountId] ?? NO_AUTH;
  }

  private openOf(accountId: string): string[] {
    return this.openOrder.filter((id) => this.panels.get(id)?.account === accountId);
  }

  private accountStates(): LiveAccountState[] {
    const slots = this.slots();
    const others = this.getAppConfig().profiles.filter(({ id }) => !slots.some((slot) => slot.id === id));
    return [...slots.map(({ id, max }) => ({ id, max })), ...others.map(({ id }) => ({ id, max: 0 }))].map(({ id, max }, i) => ({
      id,
      max,
      main: i === 0,
      open: this.openOf(id).length,
      auth: { ...this.authOf(id) },
      redeem: this.livesConfig.redeemByAccount?.[id] ?? { twitch: [], kick: [] },
      lastRedemption: this.livesConfig.redemptions?.filter(({ account }) => account === id).at(-1) ?? null,
      redeemNotes: { twitch: this.redeemNote(id, 'twitch'), kick: this.redeemNote(id, 'kick') },
    }));
  }

  private turnOn({ account, state }: LivePanel): { bonus: LiveBonus; cost: number } | null {
    const { redeemByAccount, redemptions } = this.livesConfig;
    return redemptionTurn(redeemByAccount?.[account]?.[state.platform] ?? [], redemptions ?? [], account, state.channelId);
  }

  /** What the redemptions of an account wait for in one platform: never silent while something is chosen. */
  private redeemNote(account: string, platform: LivePlatform): { text: string; problem: boolean } | null {
    if (!this.livesConfig.redeemByAccount?.[account]?.[platform].length) return null;
    const site = platform === 'twitch' ? 'Twitch' : 'Kick';
    if (this.authOf(account)[platform] === 'anonymous') return { text: L`Entre na ${site} com esta conta: sem login não há pontos.`, problem: true };
    const open = [...this.panels.values()].filter((panel) => panel.account === account && panel.state.platform === platform);
    if (open.length === 0) return { text: L`Nenhuma live da ${site} aberta nesta conta.`, problem: false };
    const now = Date.now();
    const failed = open.filter((panel) => panel.redeemProblem && now < panel.redeemPausedUntil);
    const going = open.filter((panel) => !failed.includes(panel));
    const unread = going.filter((panel) => panel.pointsRead !== true);
    const late = unread.filter((panel) => now - panel.openedAt > POINTS_SHOWN_AFTER_MS);
    const missing = (panel: LivePanel): number => (this.turnOn(panel)?.cost ?? 0) - (panel.state.points ?? 0);
    const best = going.filter((panel) => panel.pointsRead === true).sort((a, b) => missing(a) - missing(b))[0];
    const names = (panels: LivePanel[]): string => panels.map(({ state }) => state.name).join(', ');
    const texts = failed.slice(0, 3).map((panel) => panel.redeemProblem!);
    if (late.length > 0) texts.push(L`${names(late)}: a página não mostra os pontos. Veja se o canal tem pontos ligados e se a conta está conectada.`);
    if (best && missing(best) > 0) texts.push(L`Juntando pontos. Maior saldo: ${best.state.points ?? 0} de ${this.turnOn(best)!.cost} (${best.state.name}).`);
    else if (best) texts.push(this.isWatching(best) ? L`${best.state.name} já tem os pontos. Resgato quando você sair dela.` : L`${best.state.name} já tem os pontos. Resgato em até 1 minuto.`);
    else if (late.length < unread.length) texts.push(L`Lendo os pontos das lives...`);
    return { text: texts.join(' '), problem: failed.length + late.length > 0 };
  }

  get snapshot(): LivesSnapshot {
    const cfg = this.livesConfig;
    const sessionProfileId = this.resolveSessionProfileId();
    const supportedGameIds = getSupportedLiveGameIds(this.getAppConfig().games);
    const enabledGameIds = resolveEnabledLiveGameIds(
      cfg.enabledGamesByProfile,
      sessionProfileId,
      supportedGameIds,
    );
    const pinnedIds = new Set(
      cfg.pinnedChannels.map((c) => buildLiveChannelId(c.platform, c.slug)),
    );
    return {
      layoutMode: cfg.layoutMode,
      muteByDefault: cfg.muteByDefault,
      lowQualityTwitch: cfg.lowQualityTwitch ?? true,
      ecoMode: cfg.ecoMode ?? true,
      hibernatedCount: this.hibernatedChannels.length,
      maxOpenStreams: cfg.maxOpenStreams,
      sessionProfileId,
      accounts: this.accountStates(),
      supportedGameIds,
      enabledGameIds,
      auth: { ...this.authOf(this.mainAccount) },
      isDiscovering: this.isDiscovering,
      lastDiscoveredAt: this.lastDiscoveredAt,
      points: this.knownPoints(),
      activity: liveActivity(this.log),
      redemptions: shownRedemptions(cfg.redemptions ?? [], Date.now()),
      autoClaimChests: cfg.autoClaimChests !== false,
      checkMinutes: cfg.checkMinutes ?? DEFAULT_LIVE_CHECK_MINUTES,
      openOnStart: cfg.openOnStart !== false,
      check: { ...this.check, waiting: this.check.waiting.filter((id) => this.panels.has(id)) },
      avatars: cfg.avatars ?? {},
      discoveredChannels: this.discoveredChannels.map((ch) => ({
        ...ch,
        pinned: pinnedIds.has(ch.id),
      })),
      sources: this.sources.map((s) => ({ ...s })),
      openChannelIds: [...this.openOrder],
      focusedChannelId: this.focusedChannelId,
      catalogOpen: this.catalogOpen,
      toolbarHeight: LIVES_TOOLBAR_HEIGHT,
      panelRects: this.panelRects,
      panels: Object.fromEntries(
        [...this.panels].map(([id, panel]) => [
          id,
          { ...panel.state, pinned: pinnedIds.has(id), earning: this.isEarning(panel) },
        ]),
      ),
      lastNotification: this.lastNotification ? { ...this.lastNotification } : null,
    };
  }

  private notify(message: string, kind: 'info' | 'error' = 'info'): void {
    this.notificationSeq += 1;
    this.lastNotification = { id: this.notificationSeq, message, kind };
    this.onStateChange();
  }

  setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    if (!active) {
      this.leaveFocus();
      this.applyZoomForMode();
    } else {
      void this.refreshAuth();
    }
    this.layout();
  }

  setModalOpen(open: boolean): void {
    this.modalOpen = open;
    this.layout();
  }

  setCatalogOpen(open: boolean): void {
    this.catalogOpen = open;
    if (open) {
      this.leaveFocus();
      this.applyZoomForMode();
    }
    this.layout();
  }

  async refreshAuth(): Promise<Record<LivePlatform, LiveAuthStatus>> {
    const found = await Promise.all(this.slots().map(async ({ id, partition }) => [id, await checkAllLiveAuth(partition)] as const));
    this.authByAccount = { ...this.authByAccount, ...Object.fromEntries(found) };
    this.onStateChange();
    return found[0][1];
  }

  async setSessionProfile(profileId: string | null): Promise<void> {
    const profiles = this.getAppConfig().profiles;
    const nextProfileId =
      profileId === null
        ? null
        : profiles.some((p) => p.id === profileId)
          ? profileId
          : profiles[0]?.id ?? null;

    if (nextProfileId === this.resolveSessionProfileId()) {
      await this.refreshAuth();
      return;
    }

    this.authManager.dispose();
    const previousAccount = this.mainAccount;
    this.updateLivesConfig((prev) => {
      const { [nextProfileId ?? '']: _nowMain, ...others } = prev.livesByAccount ?? {};
      return { ...prev, sessionProfileId: nextProfileId, livesByAccount: others };
    });

    // Recreate any open live views so they attach to the newly selected Electron session.
    const previousChannels: LiveChannel[] = [];
    const previousFocus = this.focusedChannelId;
    for (const id of [...this.openOrder]) {
      const panel = this.panels.get(id);
      if (!panel || panel.account !== previousAccount) continue;
      previousChannels.push(this.channelOf(panel));
      this.removePanel(id, panel);
      this.openOrder.splice(this.openOrder.indexOf(id), 1);
    }
    if (previousFocus && !this.panels.has(previousFocus)) this.focusedChannelId = null;

    // The new main account may already have streams of its own: the limit still holds.
    const { id: mainId, max } = this.slots()[0];
    for (const ch of previousChannels.slice(0, Math.max(0, max - this.openOf(mainId).length))) {
      this.openChannelInternal(ch);
    }
    if (previousFocus && this.panels.has(previousFocus)) {
      this.focusedChannelId = previousFocus;
      this.applyZoomForMode();
    }

    await this.refreshAuth();
    this.layout();

    const label = nextProfileId
      ? profiles.find((p) => p.id === nextProfileId)?.label ?? nextProfileId
      : L`Separada dos jogos`;
    this.notify(L`Conta usada nas lives: ${label}.`, 'info');
  }

  async openChannelExternal(channelId: string): Promise<void> {
    const openPanel = this.panels.get(channelId);
    const discovered = this.discoveredChannels.find((c) => c.id === channelId);
    const url = openPanel ? this.channelOf(openPanel).url : discovered?.url;
    if (!url || !isAllowedLiveExternalUrl(url)) {
      throw new Error(L`Canal inválido para abrir no navegador.`);
    }
    await shell.openExternal(url);
  }

  async openPlatformLogin(platform: LivePlatform, account = this.mainAccount): Promise<LiveAuthStatus> {
    const previousStatus = this.authOf(account)[platform];
    const partition = this.partitionOf(account);
    const setStatus = (status: LiveAuthStatus): void => {
      this.authByAccount = { ...this.authByAccount, [account]: { ...this.authOf(account), [platform]: status } };
    };
    const name = account === this.mainAccount ? undefined : this.getAppConfig().profiles.find(({ id }) => id === account)?.label;
    const status = await this.authManager.openLoginWindow(
      platform,
      partition,
      () => {
        setStatus('authenticated');
        this.onStateChange();
      },
      () => {
        this.notify(
          L`O Google não deixou entrar pelo app. Use e-mail e senha, ou escolha outra conta em "Conta usada nas lives".`,
          'info',
        );
      },
      name,
    );
    setStatus(status);
    // Reload open channels of that platform only when transitioning into authenticated state.
    if (previousStatus !== 'authenticated' && status === 'authenticated') {
      for (const panel of this.panels.values()) {
        if (panel.account === account && panel.state.platform === platform && !panel.view.webContents.isDestroyed()) {
          panel.view.webContents.reload();
        }
      }
      if (account !== this.mainAccount) void this.fillAccounts();
    }
    this.onStateChange();
    return status;
  }

  /** `quiet` is for the searches the hub does by itself, so the buttons do not blink. */
  async discoverChannels(force = true, quiet = false): Promise<LiveChannel[]> {
    if (!quiet) {
      this.isDiscovering = true;
      this.onStateChange();
    }
    try {
      const result = await this.discovery.discover(
        this.discoveryCtx,
        this.livesConfig.pinnedChannels,
        force,
      );
      for (const channel of result.channels) {
        const look = this.looks.get(channel.id);
        if (look && Date.now() - look.at < LOOK_TRUST_MS) channel.live = look.live;
      }
      this.discoveredChannels = result.channels;
      this.sources = result.sources;
      this.lastDiscoveredAt = result.discoveredAt;
      return result.channels;
    } finally {
      if (!quiet) this.isDiscovering = false;
      this.onStateChange();
      void this.loadAvatars();
    }
  }

  /**
   * 1-click flow requested by the user:
   * 1. Discover online partner lives + check Twitch/Kick auth in parallel.
   * 2. Open lives whose platform is already authenticated.
   * 3. For any platform with online lives that is NOT authenticated yet, open the login
   *    popup first and automatically load those lives once login succeeds.
   */
  async loadOnlineLives(filterGameId?: string): Promise<LoadOnlineLivesResult> {
    this.loadingOnline = true;
    try {
      const result = await this.searchAndOpen(filterGameId);
      const others = await this.fillOthers(this.discoveredChannels, filterGameId);
      return others > 0
        ? { ...result, openedCount: result.openedCount + others, message: `${result.message} ${L`Abertas nas outras contas: ${others}.`}` }
        : result;
    } finally {
      this.loadingOnline = false;
    }
  }

  private async searchAndOpen(filterGameId?: string): Promise<LoadOnlineLivesResult> {
    const [channels, auth] = await Promise.all([
      this.discoverChannels(true),
      this.refreshAuth(),
    ]);

    if (!filterGameId && this.sources.some((source) => source.status === 'waiting-game')) {
      this.loadAsked = true;
      this.filling = true;
      this.hurryUntil = Date.now() + START_WINDOW_MS;
    }

    const main = this.mainAccount;
    const maxOpen = this.slots()[0].max;
    const elsewhere = (id: string): boolean => this.panels.has(id) && this.panels.get(id)?.account !== main;
    const supportedGameIds = getSupportedLiveGameIds(this.getAppConfig().games);
    const enabledGameIds = resolveEnabledLiveGameIds(
      this.livesConfig.enabledGamesByProfile,
      this.resolveSessionProfileId(),
      supportedGameIds,
    );
    if (!filterGameId && enabledGameIds.length === 0) {
      return {
        openedCount: 0,
        liveFoundCount: 0,
        authPrompted: [],
        message: L`Nenhum jogo marcado para carregar lives. Marque pelo menos um em "De quais jogos carregar lives".`,
      };
    }
    const scopedChannels = filterGameId
      ? channels.filter((c) => c.gameIds.includes(filterGameId))
      : filterLiveChannelsByEnabledGames(channels, enabledGameIds);
    const liveCandidates = rankLiveChannels(
      scopedChannels.filter((c) => c.live === true && !elsewhere(c.id)),
      this.knownPoints(),
    );
    const fallbackPinned =
      !filterGameId && liveCandidates.length === 0
        ? channels.filter((c) => c.pinned)
        : [];
    const plan = planLiveLoad(
      liveCandidates,
      auth,
      maxOpen,
      this.openOf(main),
      channels.map((channel) => ({ ...channel, live: this.panels.get(channel.id)?.state.live ?? channel.live })),
    );
    const { skippedUnauthenticatedPlatforms } = plan;
    const targetList =
      liveCandidates.length > 0
        ? plan.toOpen
        : fallbackPinned.filter((c) => !this.panels.has(c.id)).slice(0, Math.max(0, maxOpen - plan.occupied.length));

    if (targetList.length === 0 && liveCandidates.length > 0 && plan.occupied.length > 0) {
      // Same as when something opens: the catalog gives way to the open lives.
      this.catalogOpen = false;
      this.layout();
      const atLimit = plan.occupied.length >= maxOpen && liveCandidates.some((c) => !this.panels.has(c.id));
      return {
        openedCount: 0,
        liveFoundCount: liveCandidates.length,
        authPrompted: [],
        message: atLimit
          ? L`Lives abertas: ${plan.occupied.length}, o máximo escolhido. Para abrir outra, feche uma ou aumente em "Lives ao mesmo tempo".`
          : L`As lives encontradas já estão abertas: ${plan.occupied.length}.${''}`,
      };
    }
    if (targetList.length === 0) {
      const gameLabel = filterGameId
        ? this.getAppConfig().games.find((g) => g.id === filterGameId)?.name ?? filterGameId
        : null;
      const filteredNotice =
        !filterGameId && enabledGameIds.length < supportedGameIds.length
          ? L`Nenhuma live parceira ao vivo nos jogos selecionados para este perfil.`
          : L`Nenhuma live parceira ao vivo agora. Adicione um canal manual ou abra um dos parceiros abaixo.`;
      return {
        openedCount: 0,
        liveFoundCount: 0,
        authPrompted: [],
        message: gameLabel
          ? L`Nenhuma live parceira de ${gameLabel} ao vivo agora.`
          : filteredNotice,
      };
    }

    const neededPlatforms = [...new Set(targetList.map((c) => c.platform))];
    const unauthenticatedPlatforms = neededPlatforms.filter(
      (p) => auth[p] !== 'authenticated',
    );

    let openedCount = 0;
    let alreadyOpenCount = 0;

    // Immediately open channels on platforms that are already authenticated
    for (const ch of targetList) {
      if (this.panels.has(ch.id)) {
        alreadyOpenCount += 1;
      } else if (auth[ch.platform] === 'authenticated') {
        if (this.openInFreeSlot(ch)) openedCount += 1;
      }
    }

    if (openedCount > 0 || alreadyOpenCount > 0) {
      this.catalogOpen = false;
      this.layout();
    }

    // Prompt login for unauthenticated platforms that actually have streams not yet open
    const authPrompted: LivePlatform[] = [];
    for (const platform of unauthenticatedPlatforms) {
      const pendingForPlatform = targetList.filter(
        (ch) => ch.platform === platform && !this.panels.has(ch.id),
      );
      if (pendingForPlatform.length === 0) continue;
      authPrompted.push(platform);
      const nextStatus = await this.openPlatformLogin(platform);
      if (nextStatus === 'authenticated') {
        let openedNow = 0;
        for (const ch of pendingForPlatform) {
          if (this.openInFreeSlot(ch)) {
            openedCount += 1;
            openedNow += 1;
          }
        }
        if (openedNow > 0) {
          this.catalogOpen = false;
          this.layout();
        }
      }
    }

    this.layout();

    if (liveCandidates.length > 0) {
      const skippedHint =
        skippedUnauthenticatedPlatforms.length > 0
          ? L` (Entre na ${skippedUnauthenticatedPlatforms
              .map((p) => (p === 'twitch' ? 'Twitch' : 'Kick'))
              .join(' / ')} se quiser abrir lives de lá também.)`
          : '';
      if (openedCount > 0) {
        return {
          openedCount,
          liveFoundCount: liveCandidates.length,
          authPrompted,
          message: L`Lives abertas, sem som no app: ${openedCount}.${skippedHint}`,
        };
      }
      if (alreadyOpenCount > 0) {
        return {
          openedCount: 0,
          liveFoundCount: liveCandidates.length,
          authPrompted,
          message: L`As lives encontradas já estão abertas: ${alreadyOpenCount}.${skippedHint}`,
        };
      }
      return {
        openedCount: 0,
        liveFoundCount: liveCandidates.length,
        authPrompted,
        message: L`Faça login na Twitch ou Kick para abrir as lives encontradas.`,
      };
    }

    return {
      openedCount,
      liveFoundCount: 0,
      authPrompted,
      message:
        openedCount > 0
          ? L`Nenhum parceiro ao vivo agora. Favoritos abertos: ${openedCount}.`
          : alreadyOpenCount > 0
            ? L`Os canais fixados já estão abertos.`
            : L`Nenhuma live aberta.`,
    };
  }

  openChannelFromGame(
    gameId: string,
    parsed: { platform: LivePlatform; slug: string; url: string },
  ): boolean {
    const id = buildLiveChannelId(parsed.platform, parsed.slug);
    const existing = this.discoveredChannels.find((c) => c.id === id);
    const gameIds = existing
      ? existing.gameIds.includes(gameId)
        ? [...existing.gameIds]
        : [...existing.gameIds, gameId]
      : [gameId];

    const channel: LiveChannel = existing
      ? { ...existing, gameIds }
      : {
          id,
          platform: parsed.platform,
          slug: parsed.slug,
          name: parsed.slug,
          url: parsed.url,
          gameIds,
          live: true,
          pinned: false,
          source: 'auto',
          updatedAt: Date.now(),
        };

    if (!existing) {
      this.discoveredChannels = [channel, ...this.discoveredChannels];
    }

    const openedNow = this.openChannelInternal(channel);
    const existingPanel = this.panels.get(id);
    if (existingPanel && !existingPanel.state.gameIds.includes(gameId)) {
      existingPanel.state.gameIds.push(gameId);
    }
    this.layout();

    void this.refreshAuth().then((auth) => {
      if (auth[parsed.platform] !== 'authenticated') {
        void this.openPlatformLogin(parsed.platform);
      }
    });

    this.notify(
      openedNow
        ? L`Live ${channel.name} aberta na aba Lives (mudo no app).`
        : L`Live ${channel.name} já está rodando na aba Lives.`,
      'info',
    );
    return true;
  }

  openChannel(
    input: string,
    fallbackPlatform: LivePlatform = 'twitch',
    pin = false,
    account?: string,
  ): LiveChannel {
    const parsed = parseLiveChannelInput(input, fallbackPlatform);
    if (!parsed) {
      throw new Error(L`Canal inválido. Use um nome de canal ou link da Twitch/Kick.`);
    }
    const id = buildLiveChannelId(parsed.platform, parsed.slug);
    const existing = this.discoveredChannels.find((c) => c.id === id);
    const channel: LiveChannel = existing ?? {
      id,
      platform: parsed.platform,
      slug: parsed.slug,
      name: parsed.slug,
      url: parsed.url,
      gameIds: ['manual'],
      live: null,
      pinned: pin,
      source: 'manual',
      updatedAt: Date.now(),
    };

    if (pin) {
      this.setChannelPinned(channel.platform, channel.slug, channel.name, true);
    } else if (!existing) {
      this.discoveredChannels = [...this.discoveredChannels, channel];
    }

    this.openChannelInternal(channel, this.accountOr(account));
    this.catalogOpen = false;
    if (this.focusedChannelId !== null) {
      this.focusedChannelId = null;
      this.applyZoomForMode();
    }
    this.layout();
    return channel;
  }

  openChannelById(channelId: string, account?: string): void {
    const channel = this.discoveredChannels.find((c) => c.id === channelId);
    if (!channel) throw new Error(L`Canal não encontrado`);
    this.openChannelInternal(channel, this.accountOr(account));
    this.catalogOpen = false;
    if (this.focusedChannelId !== null) {
      this.focusedChannelId = null;
      this.applyZoomForMode();
    }
    this.layout();
  }

  /** The account asked for when it is one that may open streams, else the main one. */
  private accountOr(account: string | undefined): string {
    return this.slots().some(({ id }) => id === account) ? account! : this.mainAccount;
  }

  closeChannel(channelId: string): void {
    const panel = this.panels.get(channelId);
    if (!panel) return;
    // Who closes one does not want the free place filled again.
    this.filling = false;
    this.removePanel(channelId, panel);
    const idx = this.openOrder.indexOf(channelId);
    if (idx !== -1) this.openOrder.splice(idx, 1);
    if (this.focusedChannelId === channelId) {
      this.focusedChannelId = null;
      this.applyZoomForMode();
    }
    this.layout();
  }

  closeAllChannels(): number {
    this.filling = false;
    const count = this.panels.size;
    for (const [id, panel] of [...this.panels]) {
      this.removePanel(id, panel);
    }
    this.openOrder.length = 0;
    this.hibernatedChannels = [];
    this.focusedChannelId = null;
    this.applyZoomForMode();
    this.layout();
    return count;
  }

  /**
   * Truly frees 100% of Live RAM (0 MB) by saving open channels and destroying
   * every live WebContentsView + trimming live caches. Users can restore all
   * channels in 1 click via `restoreHibernatedChannels()`.
   */
  async hibernateAllChannels(): Promise<number> {
    if (this.openOrder.length === 0) return 0;
    this.filling = false;
    const saved: Array<{ channel: LiveChannel; account: string }> = [];
    for (const id of [...this.openOrder]) {
      const panel = this.panels.get(id);
      if (!panel) continue;
      saved.push({ channel: this.channelOf(panel), account: panel.account });
      this.removePanel(id, panel);
    }
    this.openOrder.length = 0;
    this.hibernatedChannels = saved;
    this.focusedChannelId = null;
    await this.trimMemory();
    this.applyZoomForMode();
    this.layout();
    this.notify(
      saved.length === 1 ? L`1 live pausada. Para voltar, clique em Reabrir, na tela Lives.` : L`${saved.length} lives pausadas. Para voltar, clique em Reabrir, na tela Lives.`,
      'info',
    );
    return saved.length;
  }

  restoreHibernatedChannels(): number {
    if (this.hibernatedChannels.length === 0) return 0;
    const toRestore = [...this.hibernatedChannels];
    this.hibernatedChannels = [];
    let opened = 0;
    for (const { channel, account } of toRestore) {
      if (this.openChannelInternal(channel, this.accountOr(account))) opened += 1;
    }
    if (opened > 0) {
      this.catalogOpen = false;
    }
    this.layout();
    this.notify(L`Lives reabertas: ${opened}.`, 'info');
    return opened;
  }

  toggleEcoMode(): void {
    const nextEco = !(this.livesConfig.ecoMode ?? true);
    this.updateLivesConfig((prev) => ({ ...prev, ecoMode: nextEco }));
    this.syncLiveEcoRuntime();
    // Reload currently open lives so chat WS / emotes cleanly detach or reattach.
    for (const panel of this.panels.values()) {
      if (!panel.view.webContents.isDestroyed()) {
        panel.view.webContents.reload();
      }
    }
    this.notify(
      nextEco
        ? L`Modo Eco das Lives ativado: bloqueia chat/emotes/avatares mantendo drops ativos.`
        : L`Modo Eco das Lives desativado: páginas completas restauradas.`,
      'info',
    );
    this.onStateChange();
  }

  setLayoutMode(layoutMode: LiveLayoutMode): void {
    const wasGrid = this.livesConfig.layoutMode === 'grid';
    this.updateLivesConfig((prev) => ({ ...prev, layoutMode }));
    this.leaveFocus();
    // The grid loads whole pages: the chats and ads already open only go away with a new load, one page at a time.
    if (wasGrid && layoutMode !== 'grid' && (this.livesConfig.ecoMode ?? true)) {
      for (const panel of this.panels.values()) panel.reloadWant ??= { reason: 'focus', after: Date.now() + FOCUS_RELOAD_AFTER_MS };
    } else if (!wasGrid && layoutMode === 'grid') {
      for (const panel of this.panels.values()) if (panel.reloadWant?.reason === 'focus') panel.reloadWant = undefined;
    }
    if (this.openOrder.length > 0) {
      this.catalogOpen = false;
    }
    this.applyZoomForMode();
    this.layout();
  }

  setMaxOpenStreams(maxOpenStreams: number): void {
    const clamped = Math.min(
      MAX_LIVES_PER_ACCOUNT,
      Math.max(1, Math.round(maxOpenStreams)),
    );
    this.updateLivesConfig((prev) => ({ ...prev, maxOpenStreams: clamped, maxOpenStreamsChosen: true }));
    // The one on screen and the favorites are the last to close.
    const worth = (id: string): number => (id === this.focusedChannelId ? 2 : this.panels.get(id)?.state.pinned ? 1 : 0);
    const open = this.openOf(this.mainAccount);
    const over = open.length > clamped ? [...open].sort((a, b) => worth(b) - worth(a)).slice(clamped) : [];
    if (over.length > 0) this.closeSome(over);
    this.filling = true;
    this.startTriedAt = 0;
    void this.openAtStart();
    this.onStateChange();
  }

  /** Streams an account besides the main one keeps open; 0 turns it off and closes what it had. */
  async setAccountLives(profileId: string, count: number): Promise<void> {
    if (profileId === this.mainAccount || !this.getAppConfig().profiles.some(({ id }) => id === profileId)) {
      throw new Error(L`Perfil de sessão inválido`);
    }
    const max = Math.min(MAX_LIVES_PER_ACCOUNT, Math.max(0, Math.round(count)));
    this.updateLivesConfig((prev) => {
      const { [profileId]: _old, ...others } = prev.livesByAccount ?? {};
      return { ...prev, livesByAccount: max > 0 ? { ...others, [profileId]: max } : others };
    });
    this.closeSome(this.openOf(profileId).slice(max));
    await this.refreshAuth();
    if (max > 0) void this.fillAccounts();
  }

  /** After a login or a new number: opens what is missing in the other accounts, without any login window. */
  private async fillAccounts(): Promise<void> {
    if (this.loadingOnline) return;
    const channels = await this.discoverChannels(false, true).catch(() => [] as LiveChannel[]);
    await this.fillOthers(channels);
  }

  private async fillOthers(channels: readonly LiveChannel[], filterGameId?: string): Promise<number> {
    const others = this.slots().slice(1);
    if (this.disposed || others.length === 0) return 0;
    const opened = others.reduce((sum, slot) => sum + this.fillSlot(slot, channels, filterGameId), 0);
    if (opened > 0) this.layout();
    return opened;
  }

  /** Opens streams in the free places of one account, only where it is logged in and never one already open in another. */
  private fillSlot(slot: LiveSlot, channels: readonly LiveChannel[], filterGameId?: string): number {
    const auth = this.authOf(slot.id);
    const enabled = filterGameId
      ? [filterGameId]
      : resolveEnabledLiveGameIds(
          this.livesConfig.enabledGamesByProfile,
          this.resolveSessionProfileId(),
          getSupportedLiveGameIds(this.getAppConfig().games),
        );
    const live = rankLiveChannels(
      filterLiveChannelsByEnabledGames(channels, enabled).filter(
        (channel) => channel.live === true && auth[channel.platform] === 'authenticated' && !this.panels.has(channel.id),
      ),
      this.knownPoints(slot.id),
    );
    const { toOpen } = planLiveLoad(
      live,
      auth,
      slot.max,
      this.openOf(slot.id),
      channels.map((channel) => ({ ...channel, live: this.panels.get(channel.id)?.state.live ?? channel.live })),
    );
    let opened = 0;
    for (const channel of toOpen) {
      if (this.panels.size >= MAX_OPEN_LIVE_STREAMS) break;
      if (!this.panels.has(channel.id) && this.openInFreeSlot(channel, slot.id)) opened += 1;
    }
    return opened;
  }

  setEnabledGames(gameIds: string[] | null): void {
    const profileKey = resolveLiveProfileKey(this.resolveSessionProfileId());
    const supported = getSupportedLiveGameIds(this.getAppConfig().games);
    const allowed = new Set(supported);

    this.updateLivesConfig((prev) => {
      const nextMap: Record<string, string[]> = { ...(prev.enabledGamesByProfile ?? {}) };
      if (gameIds === null) {
        delete nextMap[profileKey];
      } else {
        const clean: string[] = [];
        const seen = new Set<string>();
        for (const id of gameIds) {
          if (typeof id === 'string' && allowed.has(id) && !seen.has(id)) {
            seen.add(id);
            clean.push(id);
          }
        }
        if (clean.length === supported.length) {
          delete nextMap[profileKey];
        } else {
          nextMap[profileKey] = clean;
        }
      }
      const next: LivesConfig = { ...prev };
      if (Object.keys(nextMap).length > 0) {
        next.enabledGamesByProfile = nextMap;
      } else {
        delete next.enabledGamesByProfile;
      }
      return next;
    });
    this.onStateChange();
  }

  async toggleLowQualityTwitch(): Promise<void> {
    const nextLow = !(this.livesConfig.lowQualityTwitch ?? true);
    this.updateLivesConfig((prev) => ({ ...prev, lowQualityTwitch: nextLow }));
    for (const panel of this.panels.values()) {
      if (panel.view.webContents.isDestroyed()) continue;
      try {
        if (panel.state.platform === 'twitch') {
          await panel.view.webContents.executeJavaScript(
            nextLow
              ? `localStorage.setItem('video-quality', '{"default":"160p30"}')`
              : `localStorage.removeItem('video-quality')`,
          );
          panel.view.webContents.reload();
        } else if (panel.state.platform === 'kick') {
          await panel.view.webContents.executeJavaScript(
            nextLow
              ? `sessionStorage.setItem('stream_quality', '160'); localStorage.setItem('stream_quality', '160');`
              : `sessionStorage.removeItem('stream_quality'); localStorage.removeItem('stream_quality');`,
          );
          panel.view.webContents.reload();
        }
      } catch {
        // ignore if page isn't ready
      }
    }
    this.onStateChange();
  }

  setFocusedChannel(channelId: string | null): void {
    if (channelId !== null && !this.panels.has(channelId)) return;
    const left = this.focusedChannelId === channelId ? undefined : this.panels.get(this.focusedChannelId ?? '');
    // What waited for the person to finish watching is settled now.
    if (left && (left.state.raidedTo !== null || left.offSince !== undefined)) this.checkSoon(0);
    this.leaveFocus(channelId);
    this.applyZoomForMode();
    this.layout();
  }

  /**
   * Moves the screen to another stream, or to none. With Eco on, the one left is loaded again a little
   * later, so the chat it opened and the quality chosen on it go away; coming back before that keeps it.
   */
  private leaveFocus(next: string | null = null): void {
    const left = this.focusedChannelId === next ? undefined : this.panels.get(this.focusedChannelId ?? '');
    this.focusedChannelId = next;
    const coming = next === null ? undefined : this.panels.get(next);
    if (coming?.reloadWant?.reason === 'focus') coming.reloadWant = undefined;
    if (!left || !(this.livesConfig.ecoMode ?? true) || this.livesConfig.layoutMode === 'grid') return;
    left.reloadWant ??= { reason: 'focus', after: Date.now() + FOCUS_RELOAD_AFTER_MS };
  }

  toggleChannelMute(channelId: string): void {
    const panel = this.panels.get(channelId);
    if (!panel) throw new Error(L`Live não encontrada`);
    panel.state.isMuted = !panel.state.isMuted;
    panel.view.webContents.setAudioMuted(panel.state.isMuted);
    this.onStateChange();
  }

  muteAllChannels(): void {
    for (const panel of this.panels.values()) {
      panel.state.isMuted = true;
      if (!panel.view.webContents.isDestroyed()) {
        panel.view.webContents.setAudioMuted(true);
      }
    }
    this.onStateChange();
  }

  reloadChannel(channelId: string): void {
    const panel = this.panels.get(channelId);
    if (!panel) throw new Error(L`Live não encontrada`);
    this.reloadOnItsChannel(panel);
  }

  togglePinChannel(channelId: string): void {
    const panel = this.panels.get(channelId);
    const disc = this.discoveredChannels.find((c) => c.id === channelId);
    const platform = panel?.state.platform ?? disc?.platform;
    const slug = panel?.state.slug ?? disc?.slug;
    const name = panel?.state.name ?? disc?.name ?? slug;
    if (!platform || !slug) throw new Error(L`Canal não encontrado`);

    const alreadyPinned = this.livesConfig.pinnedChannels.some(
      (c) => buildLiveChannelId(c.platform, c.slug) === channelId,
    );
    this.setChannelPinned(platform, slug, name, !alreadyPinned);
    this.onStateChange();
  }

  layout(): void {
    const { width, height } = this.window.getContentBounds();
    const topOffset = TOP_BAR_HEIGHT + LIVES_TOOLBAR_HEIGHT;

    this.panelRects = this.active
      ? computeLivePanelRects({
          width,
          left: SIDEBAR_WIDTH,
          height,
          topOffset,
          bottomOffset: BOTTOM_BAR_HEIGHT,
          panelHeaderHeight: PANEL_HEADER_HEIGHT,
          channelIds: this.openOrder,
          layoutMode: this.livesConfig.layoutMode,
          focusedChannelId: this.focusedChannelId,
        })
      : [];

    const visibleRects = new Map(this.panelRects.map((rect) => [rect.channelId, rect]));
    for (const [id, panel] of this.panels) {
      const rect =
        !this.modalOpen && !this.catalogOpen && this.active
          ? visibleRects.get(id)
          : undefined;
      panel.displayed = rect !== undefined;
      if (rect) {
        panel.bounds = {
          x: rect.x,
          y: rect.y + rect.headerHeight,
          width: rect.width,
          height: Math.max(0, rect.height - rect.headerHeight),
        };
      }
    }
    // Known only once the shown ones have their size: the zoom is shared by all Kick streams.
    const kickHidden = this.kickHiddenSize();
    for (const panel of this.panels.values()) {
      if (!panel.displayed && panel.state.platform === 'kick') panel.bounds = { x: 0, y: 0, ...kickHidden };
      panel.view.setBounds(panel.bounds);
      // Awake before it shows, and asleep only once it is hidden.
      if (panel.displayed) this.applySleep(panel);
      panel.view.setVisible(panel.displayed);
      if (!panel.displayed) this.applySleep(panel);
    }
    for (const { state, view } of this.panels.values()) {
      const zoom = this.currentTargetZoom(state.platform);
      if (state.zoomFactor === zoom || view.webContents.isDestroyed()) continue;
      view.webContents.setZoomFactor(zoom);
      state.zoomFactor = zoom;
    }
    this.syncLiveEcoRuntime();

    this.onStateChange();
  }

  private readonly syncLiveEcoRuntime = (): void => {
    const ecoEnabled = this.livesConfig.ecoMode ?? true;

    for (const [id, panel] of this.panels) {
      const wc = panel.view.webContents;
      if (wc.isDestroyed()) continue;
      const blockedSet = ensureLiveEcoRequestHook(wc.session);
      const isFocusedFull = this.focusedChannelId === id;
      const shouldBlockBloat =
        ecoEnabled && !isFocusedFull && this.livesConfig.layoutMode !== 'grid';
      if (shouldBlockBloat) {
        blockedSet.add(wc.id);
      } else {
        blockedSet.delete(wc.id);
      }

      this.applySleep(panel);
    }
  };

  /**
   * A hidden Twitch stream that plays is slowed down by Chromium, like a background tab; Kick never is.
   * The page can tell it is hidden, as in any browser; nothing else changes for it.
   */
  private applySleep(panel: LivePanel): void {
    const wc = panel.view.webContents;
    if (wc.isDestroyed()) return;
    const { state } = panel;
    const sleep = liveMaySleep({
      platform: state.platform,
      displayed: panel.displayed,
      held: panel.wakeHolds > 0,
      broken: this.sleepless.has(state.channelId),
      loading: state.isLoading,
      crashed: state.isCrashed,
      status: state.playerStatus,
    });
    try {
      if (sleep && !state.asleep && this.isEarning(panel) === false) this.poor.add(state.channelId);
      wc.setBackgroundThrottling(sleep);
      state.asleep = sleep;
    } catch {
      // ignore if the webContents is not ready
    }
  }

  /** Redeeming waits for timers in the page: it is awake while that runs. Reading and one click need no waking. */
  private async awake<T>(panel: LivePanel, work: () => Promise<T>): Promise<T> {
    panel.wakeHolds += 1;
    this.applySleep(panel);
    try {
      return await work();
    } finally {
      panel.wakeHolds -= 1;
      if (this.panels.get(panel.state.channelId) === panel) this.applySleep(panel);
    }
  }

  /** Hidden Kick streams are small on the screen and as wide as Kick's desktop page inside, at the zoom in use. */
  private kickHiddenSize(): { width: number; height: number } {
    return this.kickSmallOff ? { ...KICK_HIDDEN_CSS } : kickHiddenBounds(this.currentTargetZoom('kick'));
  }

  dispose(): void {
    this.disposed = true;
    if (this.listTimer) clearTimeout(this.listTimer);
    ipcMain.removeListener(LIVE_LOW_QUALITY_CHANNEL, this.answerLowQuality);
    if (!this.window.isDestroyed()) {
      this.window.removeListener('minimize', this.syncLiveEcoRuntime);
      this.window.removeListener('restore', this.syncLiveEcoRuntime);
      this.window.removeListener('hide', this.syncLiveEcoRuntime);
      this.window.removeListener('show', this.syncLiveEcoRuntime);
    }
    if (this.playerPollTimer) {
      clearInterval(this.playerPollTimer);
      this.playerPollTimer = null;
    }
    this.saveLog();
    this.authManager.dispose();
    for (const [id, panel] of [...this.panels]) {
      this.removePanel(id, panel);
    }
    this.openOrder.length = 0;
  }

  private knownPoints(account = this.mainAccount): Record<string, number> {
    return this.livesConfig.pointsByProfile?.[account] ?? {};
  }

  /** Reads the balance the page already shows; nothing is clicked or redeemed. */
  private async readPoints(): Promise<void> {
    const found: Record<string, Record<string, number>> = {};
    await Promise.all(
      [...this.panels.values()].map(async (panel) => {
        const wc = panel.view.webContents;
        if (wc.isDestroyed() || panel.state.isCrashed || panel.state.raidedTo !== null) return;
        if (panel.state.platform === 'kick' && Date.now() - panel.pointsAskedAt >= KICK_POINTS_ASK_MS) {
          // The answer is there at the next reading.
          panel.pointsAskedAt = Date.now();
          void wc.executeJavaScript(REFRESH_KICK_POINTS_JS).catch(() => {});
        }
        const text: unknown = await Promise.race([
          wc.executeJavaScript(READ_POINTS_JS).catch(() => null),
          new Promise((resolve) => setTimeout(() => resolve(null), 1500)),
        ]);
        const points = typeof text === 'string' ? parseChannelPoints(text) : null;
        this.notePointsRead(panel, points !== null);
        if (points === null) return;
        // The saved balance can be days old: the first reading is only where the count starts.
        const first = panel.pointsRead !== true;
        panel.pointsRead = true;
        if (points === panel.state.points) return;
        const gained = first || panel.state.points === null ? 0 : points - panel.state.points;
        if (gained > 0) {
          panel.earnedAt = Date.now();
          panel.earnedOnce = true;
          this.poor.delete(panel.state.channelId);
          addLiveGain(this.log, 'points', panel.state.channelId, gained, Date.now());
        }
        panel.state.points = points;
        (found[panel.account] ??= {})[panel.state.channelId] = points;
      }),
    );
    if (Object.keys(found).length === 0) return;
    this.updateLivesConfig((prev) => {
      const pointsByProfile = { ...prev.pointsByProfile };
      for (const [account, points] of Object.entries(found)) pointsByProfile[account] = { ...pointsByProfile[account], ...points };
      return { ...prev, pointsByProfile };
    });
    this.onStateChange();
  }

  /** Whether the balance is growing while it plays; null until there is something to say. */
  private isEarning(panel: LivePanel): boolean | null {
    if (panel.state.points === null || panel.state.playerStatus === 'paused') return null;
    if (Date.now() - panel.earnedAt < NOT_EARNING_AFTER_MS) return panel.earnedOnce === true ? true : null;
    return false;
  }

  /** One claim counts when the chest that was clicked is gone at the next look. */
  private async claimChest(panel: LivePanel): Promise<void> {
    if (this.livesConfig.autoClaimChests === false || panel.state.raidedTo !== null || Date.now() < panel.chestPausedUntil) return;
    const present: unknown = await Promise.race([
      panel.view.webContents.executeJavaScript(panel.state.platform === 'twitch' ? CLAIM_CHEST_JS : CLAIM_KICK_DAILY_JS).catch(() => null),
      new Promise((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);
    if (present === true) {
      panel.chestClicked = true;
      panel.chestTries += 1;
      if (panel.chestTries < CHEST_TRIES) return;
      panel.chestClicked = false;
      panel.chestTries = 0;
      panel.chestPausedUntil = Date.now() + CHEST_PAUSE_MS;
    } else if (present === false) {
      panel.chestTries = 0;
      if (!panel.chestClicked) return;
      panel.chestClicked = false;
      addLiveGain(this.log, 'chests', panel.state.channelId, 1, Date.now());
    }
  }

  setRedeem(account: string, platform: LivePlatform, bonuses: LiveBonus[]): void {
    this.updateLivesConfig((prev) => {
      const { [account]: old, ...others } = prev.redeemByAccount ?? {};
      const choice = cleanRedeemChoice({ ...old, [platform]: cleanBonuses(bonuses) });
      return { ...prev, redeemByAccount: choice ? { ...others, [account]: choice } : others };
    });
    for (const panel of this.panels.values()) if (panel.account === account && panel.state.platform === platform) panel.redeemPausedUntil = 0;
    this.onStateChange();
  }

  /** Buys the bonuses each account chose, one channel at a time, as soon as the points are there. */
  private async redeemBonuses(): Promise<void> {
    if (this.redeeming) return;
    this.redeeming = true;
    try {
      for (const panel of [...this.panels.values()]) {
        if (!this.disposed && this.panels.get(panel.state.channelId) === panel) await this.redeemOn(panel);
      }
    } finally {
      this.redeeming = false;
    }
  }

  private async redeemOn(panel: LivePanel): Promise<void> {
    const { state } = panel;
    const { webContents } = panel.view;
    if (Date.now() < panel.redeemPausedUntil || panel.pointsRead !== true || state.raidedTo !== null || state.isCrashed || webContents.isLoadingMainFrame() || this.isWatching(panel)) return;
    const turn = this.turnOn(panel);
    if (!turn || state.points === null || state.points < turn.cost) return;
    // Its waits inside the page count in timers, which a sleeping page holds back.
    await this.awake(panel, () => this.redeemTurn(panel, turn));
  }

  private async redeemTurn(panel: LivePanel, turn: { bonus: LiveBonus; cost: number }): Promise<void> {
    const { account, state, view } = panel;
    const { webContents } = view;
    const { bonus } = turn;
    const balance = async (): Promise<number | null> => {
      // A page that stopped answering must not hold the redemptions of the other streams.
      const text: unknown = webContents.isDestroyed()
        ? null
        : await Promise.race([webContents.executeJavaScript(READ_POINTS_JS).catch(() => null), new Promise((resolve) => setTimeout(resolve, 1500, null))]);
      return typeof text === 'string' ? parseChannelPoints(text) : null;
    };
    const { title, maxCost } = LIVE_BONUS_RULES[bonus];
    const before = await balance();
    if (before === null || before < turn.cost) return;
    const answer = (await Promise.race([
      webContents.executeJavaScript(`(${redeemInPage.toString()})(${JSON.stringify(state.platform)}, ${JSON.stringify(title)}, ${maxCost})`).catch(() => 'no-panel'),
      // It may still have clicked: without an answer, only the balance tells.
      new Promise((resolve) => setTimeout(resolve, REDEEM_TIMEOUT_MS, 'clicked')),
    ])) as RedeemAnswer;
    let after: number | null = null;
    if (answer === 'clicked') {
      for (let look = 0; look < REDEEM_CONFIRM_LOOKS && (after === null || after >= before); look += 1) {
        await new Promise((resolve) => setTimeout(resolve, REDEEM_CONFIRM_MS));
        after = await balance();
      }
    }
    if (answer === 'clicked' && after !== null && after < before) {
      state.points = after;
      panel.redeemProblem = undefined;
      const bought = { at: Date.now(), account, channelId: state.channelId, bonus, cost: before - after, name: state.name };
      this.updateLivesConfig((prev) => ({ ...prev, redemptions: [...(prev.redemptions ?? []), bought].slice(-REDEMPTIONS_KEPT) }));
      const what = { xp: L`+15% XP`, capture: L`+15% Captura`, shiny: L`+15% Shiny` }[bonus];
      const who = this.getAppConfig().profiles.find(({ id }) => id === account)?.label ?? L`Separada dos jogos`;
      this.notify(L`${what} resgatado na live de ${state.name} (${state.platform === 'twitch' ? 'Twitch' : 'Kick'}), na conta ${who}.`);
    } else {
      const reason = answer === 'clicked' ? 'unconfirmed' : answer;
      panel.redeemPausedUntil = Date.now() + REDEEM_PAUSE_MS[reason];
      panel.redeemProblem = {
        'no-panel': L`${state.name}: o painel de pontos não abriu. Tento de novo em 10 min.`,
        'no-reward': L`${state.name}: este canal não tem o bônus escolhido.`,
        price: L`${state.name}: o preço do bônus é maior que o normal. Nada foi gasto.`,
        unavailable: L`${state.name}: o bônus está pausado ou esgotado agora.`,
        unconfirmed: L`${state.name}: o site não confirmou o resgate. Confira nele; tento de novo em 1 h.`,
      }[reason];
    }
    this.onStateChange();
  }

  private loadLog(): LiveLog {
    return normalizeLiveLog(readDataFile(this.logFile));
  }

  private saveLog(): void {
    try {
      writeDataFile(this.logFile, JSON.stringify(this.log));
    } catch {
      // Tried again at the next save.
    }
    this.logSavedAt = Date.now();
  }

  setAutoClaimChests(enabled: boolean): void {
    this.updateLivesConfig(({ autoClaimChests: _old, ...prev }) => (enabled ? prev : { ...prev, autoClaimChests: false }));
    this.onStateChange();
  }

  setCheckMinutes(minutes: LiveCheckMinutes): void {
    this.updateLivesConfig((prev) => ({ ...prev, checkMinutes: minutes }));
    if (minutes === 0) this.recheckAt = null;
    this.onStateChange();
  }

  setOpenOnStart(enabled: boolean): void {
    this.updateLivesConfig((prev) => ({ ...prev, openOnStart: enabled }));
    this.onStateChange();
  }

  /** Pictures of the channels on the list, one at a time. One without a picture is asked only once. */
  private async loadAvatars(): Promise<void> {
    if (this.loadingAvatars) return;
    this.loadingAvatars = true;
    try {
      for (;;) {
        const channel = this.discoveredChannels.find(({ id }) => !this.livesConfig.avatars?.[id] && !this.foundAvatars[id] && !this.avatarTried.has(id));
        if (!channel || this.disposed) return;
        const { reached } = await this.look(channel.platform, channel.slug);
        // Without internet it stops here and starts again at the next search.
        if (!reached) return;
        this.avatarTried.add(channel.id);
        if (Object.keys(this.foundAvatars).length >= AVATAR_BATCH) this.saveAvatars();
        await new Promise((resolve) => setTimeout(resolve, AVATAR_GAP_MS));
      }
    } finally {
      this.loadingAvatars = false;
      this.saveAvatars();
    }
  }

  private saveAvatars(): void {
    const found = this.foundAvatars;
    if (this.disposed || Object.keys(found).length === 0) return;
    this.foundAvatars = {};
    this.updateLivesConfig((prev) => ({ ...prev, avatars: { ...prev.avatars, ...found } }));
    this.onStateChange();
  }

  /** Asks the channel's own page and keeps what it said: live or not, and the picture when it changed. */
  private async look(platform: LivePlatform, slug: string): Promise<LiveLook> {
    const id = buildLiveChannelId(platform, slug);
    const seen = await checkLiveChannel(platform, slug, this.userAgent());
    if (seen.live !== null) {
      this.looks.set(id, { live: seen.live, at: Date.now() });
      const known = this.discoveredChannels.find((channel) => channel.id === id);
      if (known) known.live = seen.live;
    }
    if (seen.avatar && this.livesConfig.avatars?.[id] !== seen.avatar) this.foundAvatars[id] = seen.avatar;
    return seen;
  }

  private userAgent(): string {
    return getLivesSession(this.partitionOf(this.mainAccount)).getUserAgent();
  }

  private checkSoon(afterMs: number): void {
    if (this.checkEveryMs() > 0) this.recheckAt = Math.min(this.recheckAt ?? Infinity, Date.now() + afterMs);
  }

  /** Someone is on this stream right now: it is not changed under them. */
  private isWatching(panel: LivePanel): boolean {
    return this.active && this.focusedChannelId === panel.state.channelId && this.window.isFocused() && powerMonitor.getSystemIdleTime() < AWAY_AFTER_S;
  }

  private channelOf(panel: LivePanel): LiveChannel {
    const { channelId, platform, slug, name, gameIds, pinned, live } = panel.state;
    return (
      this.discoveredChannels.find((channel) => channel.id === channelId) ?? {
        id: channelId,
        platform,
        slug,
        name,
        url: buildLiveChannelUrl(platform, slug),
        gameIds: [...gameIds],
        live,
        pinned,
        source: 'manual',
        updatedAt: Date.now(),
      }
    );
  }

  /**
   * Looks at the open streams: one that ended gives its place to another one live, and one that is live
   * but not playing is loaded again. Without anything live to open, it stays and is looked at next time.
   */
  async checkOpenLives(): Promise<void> {
    if (this.checking || this.panels.size === 0) return;
    this.checking = true;
    this.checkedAt = Date.now();
    this.recheckAt = null;
    this.onStateChange();
    try {
      const looks = await Promise.all(
        [...this.panels.values()].map(async (panel) => ({ panel, seen: await this.look(panel.state.platform, panel.state.slug) })),
      );
      if (this.disposed) return;
      if (looks.every(({ seen }) => !seen.reached)) {
        // No internet: nothing was learned, so nothing changes.
        this.check = { ...this.check, offline: true };
        this.checkSoon(LIVE_CONFIRM_MS);
        return;
      }
      const ended: LivePanel[] = [];
      for (const { panel, seen } of looks) {
        // Closed, hibernated or moved to another session while the pages answered.
        if (this.panels.get(panel.state.channelId) !== panel) continue;
        const listed = this.discoveredChannels.find((channel) => channel.id === panel.state.channelId)?.live;
        const live = judgeLook(seen, listed, panel.state.playerStatus === 'playing' || panel.state.playerStatus === 'player-muted');
        if (live === null) {
          if (seen.reached && Date.now() - panel.loadedAt >= UNSURE_RELOAD_MS) this.reviveIfStuck(panel);
          continue;
        }
        panel.state.live = live;
        if (live) {
          panel.offSince = undefined;
          panel.seenLive = true;
          this.reviveIfStuck(panel);
        } else if (panel.seenLive) {
          panel.offSince ??= Date.now();
          if (Date.now() - panel.offSince >= LIVE_CONFIRM_MS * 0.75 && !this.isWatching(panel)) ended.push(panel);
          else this.recheckAt = Date.now() + LIVE_CONFIRM_MS;
        }
      }
      this.check = { ...this.check, at: Date.now(), offline: false };
      const waiting = ended.length > 0 ? await this.replaceEnded(ended) : [];
      this.check = { ...this.check, waiting };
    } catch {
      // The next look tries again.
    } finally {
      this.checking = false;
      this.saveAvatars();
      if (!this.disposed) this.onStateChange();
    }
  }

  private async listArrived(): Promise<void> {
    if (this.disposed) return;
    await this.discoverChannels(true, true).catch(() => {});
    this.startTriedAt = 0;
    // One that ended with nothing to put in its place: another partner may have started now.
    if (this.check.waiting.some((id) => this.panels.has(id))) this.checkSoon(0);
    await this.openAtStart();
  }

  /** "Abrir as lives ao iniciar": only where there is a login, so no window ever pops up. */
  private async openAtStart(): Promise<void> {
    if ((this.livesConfig.openOnStart === false && !this.loadAsked) || this.loadingOnline || this.getAppConfig().hiddenTabs?.includes('lives') || !this.filling || Date.now() - this.startTriedAt < (Date.now() < this.hurryUntil ? START_RETRY_MS : FILL_RETRY_MS)) return;
    this.startTriedAt = Date.now();
    await this.refreshAuth();
    const ready = this.slots().filter(({ id }) => Object.values(this.authOf(id)).includes('authenticated'));
    if (ready.length === 0) return;
    const channels = await this.discoverChannels(false, true);
    if (this.disposed || this.loadingOnline || !this.filling) return;
    const opened = ready.reduce((sum, slot) => sum + this.fillSlot(slot, channels), 0);
    if (this.panels.size >= MAX_OPEN_LIVE_STREAMS || ready.every(({ id, max }) => this.openOf(id).length >= max)) this.filling = false;
    if (opened > 0) this.layout();
  }

  private checkEveryMs(): number {
    return (this.livesConfig.checkMinutes ?? DEFAULT_LIVE_CHECK_MINUTES) * 60_000;
  }

  private reloadOnItsChannel(panel: LivePanel): void {
    const { state, view } = panel;
    state.isCrashed = false;
    // Raided away, or on a page of the site that is not the channel's: loading that one again would keep it there.
    if (state.raidedTo === null && parseInterceptableLiveChannelUrl(view.webContents.getURL()) !== null) view.webContents.reload();
    else void view.webContents.loadURL(this.channelOf(panel).url).catch(() => {});
  }

  /** A live stream that is not playing, or a page that went to another channel, is loaded again. */
  private reviveIfStuck(panel: LivePanel): void {
    const { state, view } = panel;
    if (view.webContents.isDestroyed() || state.isLoading || this.isWatching(panel)) return;
    // Open on the screen and paused by hand: it stays so while the person is at the PC, even in another window.
    const byHand = this.focusedChannelId === state.channelId && state.playerStatus === 'paused' && panel.frozenLooks === 0;
    if (byHand && state.raidedTo === null && powerMonitor.getSystemIdleTime() < AWAY_AFTER_S) return;
    const playing = state.playerStatus === 'playing' || state.playerStatus === 'player-muted';
    if (state.raidedTo === null && (playing || Date.now() - panel.loadedAt < STUCK_AFTER_MS)) return;
    this.reloadOnItsChannel(panel);
  }

  /**
   * A page that did not open, closed or stopped answering earns nothing: it is loaded again, a few at a time,
   * whatever the live checks are set to and even on the screen, where there is nothing to interrupt.
   */
  private retryFailed(): void {
    const now = Date.now();
    let started = 0;
    for (const panel of this.panels.values()) {
      const { state, view } = panel;
      const wc = view.webContents;
      if (started >= RETRIES_PER_LOOK) return;
      if (wc.isDestroyed()) continue;
      if (!state.isCrashed && now - panel.answeredAt >= (state.isLoading ? LOADING_HUNG_AFTER_MS : HUNG_AFTER_MS)) {
        // A stuck process would not take a new page either: it has to end first, and that takes a moment.
        // Measured: a page asked for right away goes down with it. The next look loads it.
        panel.answeredAt = now;
        wc.forcefullyCrashRenderer();
        Object.assign(state, { isCrashed: true, isLoading: false, playerStatus: 'unknown' });
        continue;
      }
      if (state.isLoading || (!state.isCrashed && state.errorText === null)) continue;
      if (now - panel.loadedAt < Math.min(panel.retryMaxMs, RETRY_FIRST_MS * 2 ** panel.failedTries)) continue;
      panel.failedTries += 1;
      started += 1;
      this.reloadOnItsChannel(panel);
    }
  }

  /** Puts another live stream in the place of each one that ended; answers which found none. */
  private async replaceEnded(ended: LivePanel[]): Promise<string[]> {
    const [, channels] = await Promise.all([this.refreshAuth(), this.discoverChannels(true, true)]);
    // Favorites can be outside the games' lists: their own page tells whether they are live right now.
    const asked = (id: string): boolean => Date.now() - (this.looks.get(id)?.at ?? 0) < LIVE_CONFIRM_MS / 2;
    await Promise.all(
      channels
        .filter((channel) => channel.pinned && channel.live !== true && !this.panels.has(channel.id) && !asked(channel.id))
        .map((channel) => this.look(channel.platform, channel.slug)),
    );
    const enabled = resolveEnabledLiveGameIds(
      this.livesConfig.enabledGamesByProfile,
      this.resolveSessionProfileId(),
      getSupportedLiveGameIds(this.getAppConfig().games),
    );
    const stillThere = (panel: LivePanel): boolean => this.panels.get(panel.state.channelId) === panel;
    let candidates = rankLiveChannels(
      channels.filter((channel) => channel.live === true && !this.panels.has(channel.id) && (channel.pinned || channel.gameIds.some((id) => enabled.includes(id)))),
      this.knownPoints(),
    );
    let switched = false;
    for (const panel of ended) {
      const from = panel.state;
      while (stillThere(panel) && !this.isWatching(panel)) {
        const next = planLiveSwitch([{ id: from.channelId, platform: from.platform }], [...this.panels.keys()], candidates, this.authOf(panel.account))[0]?.to;
        if (!next) break;
        candidates = candidates.filter((channel) => channel.id !== next.id);
        // The game's list can be some minutes behind: the channel itself has the last word.
        const seen = await this.look(next.platform, next.slug);
        if (!seen.reached) candidates = [];
        if (!seen.reached || seen.live === false || this.panels.has(next.id) || !stillThere(panel)) continue;
        this.swapPanel(panel, next);
        switched = true;
        this.check = { ...this.check, lastSwitch: { at: Date.now(), fromName: from.name, toName: next.name, toId: next.id } };
        this.notify(L`A live de ${from.name} acabou. Abri ${next.name} no lugar.`);
      }
    }
    if (switched) this.layout();
    return ended.filter(stillThere).map((panel) => panel.state.channelId);
  }

  /** Opens a stream in the place of one that ended, when there is one, so the limit still holds. */
  private openInFreeSlot(channel: LiveChannel, account = this.mainAccount): boolean {
    const free = [...this.panels.values()].filter((panel) => panel.account === account && !this.isWatching(panel));
    const full = this.openOf(account).length >= (this.slots().find(({ id }) => id === account)?.max ?? 0);
    // A favorite opened before going live holds no place either, but it only leaves when there is no other.
    // Off in a single look is not ended yet: it keeps its place until the second one.
    const ended =
      free.find((panel) => panel.offSince !== undefined && Date.now() - panel.offSince >= LIVE_CONFIRM_MS * 0.75) ??
      (full ? free.find((panel) => panel.offSince === undefined && panel.state.live === false) : undefined);
    if (!ended && full) return false;
    return ended ? this.swapPanel(ended, channel) : this.openChannelInternal(channel, account);
  }

  /** The new stream takes the same position, and the screen when the old one was open on it. */
  private swapPanel(old: LivePanel, next: LiveChannel): boolean {
    const oldId = old.state.channelId;
    const index = this.openOrder.indexOf(oldId);
    const focused = this.focusedChannelId === oldId;
    this.removePanel(oldId, old);
    if (index !== -1) this.openOrder.splice(index, 1);
    if (focused) this.focusedChannelId = null;
    if (!this.openChannelInternal(next, old.account)) return false;
    this.openOrder.splice(this.openOrder.indexOf(next.id), 1);
    this.openOrder.splice(index === -1 ? this.openOrder.length : index, 0, next.id);
    if (focused) {
      this.focusedChannelId = next.id;
      this.applyZoomForMode();
    }
    return true;
  }

  private lastMain = '';
  /** Streams of an account that was removed from the hub or turned off have no place anymore. */
  private dropOrphans(): void {
    const known = new Set(this.slots().map(({ id }) => id));
    const gone = this.openOrder.filter((id) => !known.has(this.panels.get(id)?.account ?? ''));
    if (gone.length === 0) {
      this.lastMain = this.mainAccount;
      return;
    }
    this.closeSome(gone);
    // The main account itself was removed: the new one fills its places.
    if (this.lastMain !== this.mainAccount && this.openOf(this.mainAccount).length === 0) this.filling = true;
    this.lastMain = this.mainAccount;
  }

  private closeSome(ids: readonly string[]): void {
    for (const id of ids) {
      const panel = this.panels.get(id);
      if (!panel) continue;
      this.removePanel(id, panel);
      this.openOrder.splice(this.openOrder.indexOf(id), 1);
      if (this.focusedChannelId === id) this.focusedChannelId = null;
    }
    this.applyZoomForMode();
    this.layout();
  }

  /** Asks one hidden stream at a time to drop what it only keeps to be faster; the video goes on. */
  private async freeMemory(): Promise<void> {
    if (!(this.livesConfig.ecoMode ?? true)) return;
    const panel = [...this.panels.values()].find(
      (one) => !one.displayed && !one.state.isLoading && !one.state.isCrashed && Date.now() >= one.freeMemoryAt,
    );
    if (!panel) return;
    panel.freeMemoryAt = Date.now() + FREE_MEMORY_EVERY_MS;
    const wc = panel.view.webContents;
    if (wc.isDestroyed() || wc.debugger.isAttached()) return;
    try {
      wc.debugger.attach('1.3');
      await wc.debugger.sendCommand('Memory.simulatePressureNotification', { level: 'critical' });
    } catch {
      // Only an economy: without it the stream goes on as it was.
    } finally {
      if (!wc.isDestroyed() && wc.debugger.isAttached()) wc.debugger.detach();
    }
  }

  private async pollPlayerStatuses(): Promise<void> {
    if (this.disposed) return;
    this.dropOrphans();
    const pollMs = this.pollMs();
    const gap = Date.now() - this.polledAt;
    const elapsed = watchedStep(gap, pollMs);
    this.polledAt = Date.now();
    if (gap > SLEPT_AFTER_MS) {
      // The PC slept: that time earned nothing, and the network needs a moment before the first look.
      for (const panel of this.panels.values()) {
        panel.earnedAt += gap;
        panel.answeredAt += gap;
      }
      this.checkedAt = Date.now();
      this.recheckAt = null;
      this.checkSoon(AFTER_SLEEP_MS);
    }
    if (this.panels.size === 0) {
      this.checkedAt = Date.now();
      void this.openAtStart();
      return;
    }
    // Favorites can open before the list of channels exists: the other places are filled when it comes.
    void this.openAtStart();
    const due = this.checkEveryMs() > 0 && Date.now() - this.checkedAt >= this.checkEveryMs();
    if (due || (this.recheckAt !== null && Date.now() >= this.recheckAt)) void this.checkOpenLives();
    this.retryFailed();
    let changed = false;
    await Promise.all(
      [...this.panels.values()].map(async (panel) => {
        const wc = panel.view.webContents;
        if (wc.isDestroyed() || panel.state.isCrashed) return;
        const wasAsleep = panel.state.asleep === true;
        try {
          const asked: Promise<unknown> = wc.executeJavaScript(READ_PLAYER_JS);
          void asked.then(() => (panel.answeredAt = Date.now()), () => {});
          const look = readPlayerLook(await Promise.race([asked, new Promise((resolve) => setTimeout(() => resolve(null), 1500))]));
          const seen = look?.status ?? panel.state.playerStatus;
          const videoTime = look?.time ?? null;
          const frozen = seen === 'playing' && videoTime !== null && videoTime === panel.videoTime;
          // Two looks almost together find the same time in a video that plays.
          const still = elapsed > pollMs / 2 && look !== null && look.status !== 'unknown' && videoTime !== null && videoTime === panel.videoTime;
          const moved = (seen === 'playing' || seen === 'player-muted') && videoTime !== null && panel.videoTime !== null && videoTime !== panel.videoTime;
          if (moved && panel.reloadWant?.reason === 'stopped') panel.reloadWant = undefined;
          if (moved && Date.now() - panel.loadedAt >= RETRY_FORGET_MS) panel.failedTries = 0;
          if (!frozen) panel.frozenLooks = 0;
          else if (elapsed > pollMs / 2) panel.frozenLooks += 1;
          panel.videoTime = videoTime;
          const status = frozen && panel.frozenLooks >= FROZEN_LOOKS ? 'paused' : seen;
          if (status !== panel.state.playerStatus) {
            // It was playing and stopped: whether it ended or got stuck is asked soon, not at the next round. A pause made on the screen is not.
            const stopped = (status === 'paused' || status === 'unknown') && (panel.state.playerStatus === 'playing' || panel.state.playerStatus === 'player-muted');
            if (stopped && !(panel.displayed && seen === 'paused') && Date.now() - panel.loadedAt >= STUCK_AFTER_MS) this.checkSoon(STOPPED_WAIT_MS);
            panel.state.playerStatus = status;
            changed = true;
          }
          if (look !== null && panel.state.raidedTo === null && panel.state.live !== false && (status === 'playing' || status === 'player-muted')) addLiveGain(this.log, 'watchedMs', panel.state.channelId, elapsed, Date.now());
          this.noteLook(panel, look, gap);
          if (look !== null && panel.state.platform === 'kick') {
            panel.otherVideos = look.others;
            if (look.others > 0 && !panel.displayed && (this.livesConfig.ecoMode ?? true)) void wc.executeJavaScript(PAUSE_KICK_EXTRAS_JS).catch(() => undefined);
          }
          const id = panel.state.channelId;
          // Off the air nothing is earned: that time does not count as playing without earning.
          if (panel.state.live === false) panel.earnedAt = Math.min(Date.now(), panel.earnedAt + elapsed);
          const earning = this.isEarning(panel);
          const kept = this.sleepless.get(id);
          if (kept?.why === 'video') {
            if (!moved) kept.at = Date.now();
            else if (Date.now() - kept.at >= SLEEP_AGAIN_MS && (this.videoStops.get(id) ?? 0) <= SLEEP_AGAIN_TIMES) this.sleepless.delete(id);
          }
          if (sleepWasNotIt(this.sleepless.get(id), earning, Date.now())) {
            this.sleepless.delete(id);
            this.poor.add(id);
          }
          if (sleepBroke({ asleep: wasAsleep, answered: look !== null, paused: seen === 'paused', still, earning: this.poor.has(id) ? null : earning })) {
            // Never risk the points of a stream: it stays awake, see SLEEP_AGAIN_MS when the video itself stopped.
            const video = look === null || seen === 'paused' || still;
            if (video) this.videoStops.set(id, (this.videoStops.get(id) ?? 0) + 1);
            this.sleepless.set(id, { why: video ? 'video' : 'points', at: Date.now() });
            // Waking does not start a stopped video: its page loads again, live checks or not.
            if (seen === 'paused' || still) panel.reloadWant = { reason: 'stopped', after: Date.now() + STOPPED_WAIT_MS };
          }
          this.applySleep(panel);
          await this.claimChest(panel);
        } catch {
          // ignore transient navigation errors
        }
      }),
    );
    if (changed) this.onStateChange();
    void this.freeMemory();
    if (this.night) this.wantNightReload();
    this.reloadOneQuietly();
    if (Date.now() - this.logSavedAt >= SAVE_LOG_MS) this.saveLog();
    if (Date.now() - this.pointsReadAt >= POINTS_READ_MS) {
      this.pointsReadAt = Date.now();
      await this.readPoints();
      void this.redeemBonuses();
    }
  }

  /** What the player really plays, kept for diagnosis; also asks the lowest quality again and checks Kick's size. */
  private noteLook(panel: LivePanel, look: LivePlayerLook | null, gap: number): void {
    const { state } = panel;
    if (look === null) return;
    state.pageHidden = look.hidden;
    const fps = decodedFps(panel.frames, look.frames, gap);
    panel.frames = look.frames;
    state.video = look.width && look.height ? { width: look.width, height: look.height, fps } : null;
    panel.keptQuality = look.kept ?? undefined;
    const low = this.livesConfig.lowQualityTwitch ?? true;
    // A paused player says nothing about the quality; an ad that ends drops the wish (reloadOneQuietly).
    panel.highLooks = state.playerStatus === 'paused' ? 0 : nextHighLooks(panel.highLooks, look.height, low);
    if (low && look.height !== null && look.height > 0 && look.height <= LOW_QUALITY_MAX_HEIGHT) panel.qualityTries = 0;
    if (this.focusedChannelId !== state.channelId && panel.reloadWant === undefined && shouldFixQuality(panel.highLooks, panel.qualityFixedAt, Date.now(), panel.qualityTries)) {
      panel.qualityFixedAt = Date.now();
      panel.qualityTries += 1;
      panel.reloadWant = { reason: 'quality', after: Date.now() };
    }
    if (state.platform === 'twitch') return;
    // Kick drew its phone page, without chat or points: hidden Kick streams go back to the full size.
    const narrow = !panel.displayed && !this.kickSmallOff && !state.isLoading && look.pageWidth !== null && look.pageWidth > 0 && look.pageWidth < KICK_MIN_WIDTH;
    panel.narrowLooks = narrow ? panel.narrowLooks + 1 : 0;
    if (panel.narrowLooks >= KICK_NARROW_LOOKS) this.kickFullSize();
  }

  /** A hidden Kick stream that showed its balance before and stopped at the small size gets the full size back. */
  private notePointsRead(panel: LivePanel, read: boolean): void {
    const small = panel.state.platform === 'kick' && !panel.displayed && !this.kickSmallOff && !panel.state.isLoading;
    panel.pointsMissed = !read && small && panel.pointsRead === true ? panel.pointsMissed + 1 : 0;
    if (panel.pointsMissed >= KICK_POINTS_MISSED) this.kickFullSize();
  }

  /** Hidden Kick streams go back to their full size until the app closes. */
  private kickFullSize(): void {
    if (this.kickSmallOff) return;
    this.kickSmallOff = true;
    for (const one of this.panels.values()) {
      one.narrowLooks = 0;
      one.pointsMissed = 0;
    }
    this.applyZoomForMode();
    this.layout();
  }

  /** Night mode: the page loaded longest ago, past some hours, is loaded again; one at a time. */
  private wantNightReload(): void {
    const id = pickNightReload(
      [...this.panels.values()].map((panel) => ({
        id: panel.state.channelId,
        loadedAt: panel.loadedAt,
        focused: this.focusedChannelId === panel.state.channelId,
        busy: panel.reloadWant !== undefined || panel.state.isLoading,
      })),
      Date.now(),
    );
    const panel = id === null ? undefined : this.panels.get(id);
    if (panel) panel.reloadWant = { reason: 'night', after: Date.now() };
  }

  /**
   * Loads again at most one stream that wants it, when nothing is under way on it: no redemption, no chest
   * waiting to count, no raid. Right after points arrived, when it loses the least.
   */
  private reloadOneQuietly(): void {
    const now = Date.now();
    for (const panel of this.panels.values()) {
      const { state, view } = panel;
      if (panel.reloadWant?.reason === 'quality' && panel.highLooks === 0) panel.reloadWant = undefined;
      const due = quietReloadDue(
        {
          want: panel.reloadWant,
          focused: this.focusedChannelId === state.channelId,
          loading: state.isLoading || view.webContents.isDestroyed(),
          crashed: state.isCrashed,
          raided: state.raidedTo !== null,
          chestPending: panel.chestClicked === true,
          earnedAt: panel.earnedAt,
        },
        this.redeeming,
        now,
      );
      if (!due) continue;
      const reason = panel.reloadWant?.reason;
      panel.reloadWant = undefined;
      void this.reloadQuietly(panel, reason === 'quality', reason);
      return;
    }
  }

  private async reloadQuietly(panel: LivePanel, quality: boolean, reason?: LiveReloadWant['reason']): Promise<void> {
    const wc = panel.view.webContents;
    if (quality && (this.livesConfig.lowQualityTwitch ?? true)) {
      // The same as turning the low quality on; the page's preload writes it again when it starts.
      await Promise.race([
        wc
          .executeJavaScript(panel.state.platform === 'twitch' ? `localStorage.setItem('video-quality', '{"default":"160p30"}')` : `sessionStorage.setItem('stream_quality', '160')`)
          .catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 1500)),
      ]);
    }
    // Something may have started while the quality was written.
    const { state } = panel;
    if (this.panels.get(state.channelId) !== panel || wc.isDestroyed()) return;
    if (this.redeeming || panel.wakeHolds > 0 || state.raidedTo !== null || state.isLoading || panel.chestClicked || this.focusedChannelId === state.channelId) {
      // Not now: a stopped stream still wants its reload (it never sleeps again, so nothing else would ask for it).
      if (reason === 'stopped' && !panel.reloadWant) panel.reloadWant = { reason, after: Date.now() };
      return;
    }
    // Awake again as soon as it starts loading (did-start-loading).
    this.reloadOnItsChannel(panel);
  }

  private setChannelPinned(
    platform: LivePlatform,
    slug: string,
    name: string | undefined,
    pinned: boolean,
  ): void {
    const id = buildLiveChannelId(platform, slug);
    this.updateLivesConfig((prev) => {
      const filtered = prev.pinnedChannels.filter(
        (c) => buildLiveChannelId(c.platform, c.slug) !== id,
      );
      if (pinned) {
        filtered.push({ platform, slug, name: name?.trim() || slug });
      }
      return { ...prev, pinnedChannels: filtered };
    });
    const openPanel = this.panels.get(id);
    if (openPanel) {
      openPanel.state.pinned = pinned;
    }
    this.syncPinnedToDiscovered();
  }

  private syncPinnedToDiscovered(): void {
    const pinned = this.livesConfig.pinnedChannels;
    const pinnedIds = new Set(pinned.map((c) => buildLiveChannelId(c.platform, c.slug)));
    const byId = new Map<string, LiveChannel>();
    for (const ch of this.discoveredChannels) {
      if (ch.source === 'manual' && !pinnedIds.has(ch.id) && !this.panels.has(ch.id)) {
        continue;
      }
      byId.set(ch.id, { ...ch, pinned: pinnedIds.has(ch.id) });
    }
    for (const pin of pinned) {
      const id = buildLiveChannelId(pin.platform, pin.slug);
      if (!byId.has(id)) {
        byId.set(id, {
          id,
          platform: pin.platform,
          slug: pin.slug,
          name: pin.name?.trim() || pin.slug,
          url: buildLiveChannelUrl(pin.platform, pin.slug),
          gameIds: ['manual'],
          live: null,
          pinned: true,
          source: 'manual',
          updatedAt: Date.now(),
        });
      }
    }
    this.discoveredChannels = [...byId.values()];
  }

  /**
   * Chromium shares zoomFactor across WebContents in the same session + origin,
   * so keep one consistent zoom across live tiles based on focus/layout mode.
   */
  private currentTargetZoom(platform: LivePlatform): number {
    const zoom = this.focusedChannelId === null && this.livesConfig.layoutMode === 'mini' ? MINI_ZOOM : FULL_ZOOM;
    if (platform === 'twitch') return zoom;
    const shown = [...this.panels.values()].filter((panel) => panel.displayed && panel.state.platform === platform);
    // With none shown, the smallest zoom lets the hidden ones be small (see kickHiddenSize).
    if (shown.length === 0 && !this.kickSmallOff && !this.kickRead()) return MIN_ZOOM;
    return Math.max(MIN_ZOOM, Math.min(zoom, ...shown.map(({ bounds }) => bounds.width / KICK_MIN_WIDTH)));
  }

  /** A Kick window a person reads (login, a stream's popup) shares the zoom of kick.com in its session. */
  private kickRead(): boolean {
    return this.authManager.hasLoginWindow('kick') || [...this.panels.values()].some(({ state }) => state.platform === 'kick' && state.hasPopup);
  }

  private readonly kickReadChanged = (): void => {
    if (this.disposed) return;
    this.applyZoomForMode();
    this.layout();
  };

  async trimMemory(): Promise<number> {
    const slots = this.slots();
    for (const { partition } of slots) {
      const liveSession = getLivesSession(partition);
      await liveSession.clearCache().catch(() => {});
      await liveSession.clearCodeCaches({}).catch(() => {});
    }
    return slots.length;
  }

  /** One change at a time: two at once would leave a style in the page that nobody can take out. */
  private syncCompactCss(panel: LivePanel): Promise<void> {
    return (panel.cssTurn = (panel.cssTurn ?? Promise.resolve()).then(() => this.applyCompactCss(panel)).catch(() => {}));
  }

  private async applyCompactCss(panel: LivePanel): Promise<void> {
    const wc = panel.view.webContents;
    if (wc.isDestroyed()) return;
    const shouldBeCompact =
      this.focusedChannelId !== panel.state.channelId &&
      this.livesConfig.layoutMode !== 'grid';
    if (shouldBeCompact && !panel.compactCssKey) {
      try {
        const loadedAt = panel.loadedAt;
        const key = await wc.insertCSS(COMPACT_LIVE_CSS);
        // Another page came meanwhile: the style went away with the old one, and its own turn is next.
        if (panel.loadedAt === loadedAt) panel.compactCssKey = key;
      } catch {
        // ignore if frame not ready yet
      }
    } else if (!shouldBeCompact && panel.compactCssKey) {
      const key = panel.compactCssKey;
      panel.compactCssKey = undefined;
      await wc.removeInsertedCSS(key).catch(() => {});
    }
  }

  private applyZoomForMode(): void {
    for (const panel of this.panels.values()) {
      if (panel.view.webContents.isDestroyed()) continue;
      const zoom = this.currentTargetZoom(panel.state.platform);
      panel.view.webContents.setZoomFactor(zoom);
      panel.state.zoomFactor = zoom;
      void this.syncCompactCss(panel);
    }
  }

  private openChannelInternal(channel: LiveChannel, account = this.mainAccount): boolean {
    if (this.panels.has(channel.id)) {
      return false;
    }

    if (this.openOrder.length >= MAX_OPEN_LIVE_STREAMS) {
      // Evict the oldest unpinned stream, or oldest overall
      const evictId =
        this.openOf(account).find((id) => !this.panels.get(id)?.state.pinned) ??
        this.openOf(account)[0] ??
        this.openOrder[0];
      if (evictId) {
        const old = this.panels.get(evictId);
        if (old) this.removePanel(evictId, old);
        const idx = this.openOrder.indexOf(evictId);
        if (idx !== -1) this.openOrder.splice(idx, 1);
      }
    }

    const activePartition = this.partitionOf(account);
    const liveSession = getLivesSession(activePartition);
    const blockedSet = ensureLiveEcoRequestHook(liveSession);
    const view = new WebContentsView({
      webPreferences: {
        session: liveSession,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
        preload: path.join(__dirname, '../preload/live.js'),
      },
    });
    const { webContents } = view;
    if ((this.livesConfig.ecoMode ?? true) && this.livesConfig.layoutMode !== 'grid') {
      blockedSet.add(webContents.id);
    }
    this.hibernatedChannels = this.hibernatedChannels.filter((saved) => saved.channel.id !== channel.id);
    webContents.setUserAgent(getCleanChromeUserAgent(webContents.getUserAgent()));

    const initialMuted = this.livesConfig.muteByDefault;
    const initialZoom = this.currentTargetZoom(channel.platform);
    const hiddenSize = channel.platform === 'kick' ? this.kickHiddenSize() : { width: 640, height: 380 };

    const state: LivePanelRuntimeState = {
      accountId: account,
      channelId: channel.id,
      platform: channel.platform,
      slug: channel.slug,
      name: channel.name,
      url: channel.url,
      title: channel.name,
      gameIds: [...channel.gameIds],
      isLoading: true,
      isCrashed: false,
      errorText: null,
      isMuted: initialMuted,
      playerStatus: 'unknown',
      points: this.knownPoints(account)[channel.id] ?? null,
      zoomFactor: initialZoom,
      hasPopup: false,
      pinned: channel.pinned,
      live: channel.live,
      raidedTo: null,
    };

    const panel: LivePanel = {
      account,
      view,
      state,
      bounds: { x: 0, y: 0, ...hiddenSize },
      displayed: false,
      earnedAt: Date.now(),
      openedAt: Date.now(),
      loadedAt: Date.now(),
      failedTries: 0,
      retryMaxMs: RETRY_PAGE_MAX_MS,
      answeredAt: Date.now(),
      highLooks: 0,
      qualityFixedAt: 0,
      qualityTries: 0,
      frames: null,
      narrowLooks: 0,
      pointsMissed: 0,
      wakeHolds: 0,
      freeMemoryAt: Date.now() + FREE_MEMORY_FIRST_MS,
      chestTries: 0,
      chestPausedUntil: 0,
      redeemPausedUntil: 0,
      pointsAskedAt: Date.now(),
      videoTime: null,
      frozenLooks: 0,
      seenLive: channel.live === true,
    };

    const update = (changes: Partial<LivePanelRuntimeState>) => {
      if (this.panels.get(channel.id) !== panel) return;
      // Only a real change is worth redrawing the screen.
      if (Object.entries(changes).every(([key, value]) => state[key as keyof LivePanelRuntimeState] === value)) return;
      Object.assign(state, changes);
      this.onStateChange();
    };

    view.setVisible(false);
    view.setBounds(panel.bounds);
    this.window.contentView.addChildView(view);
    this.panels.set(channel.id, panel);
    this.openOrder.push(channel.id);
    // The list that said it was live can be late: its own page is asked soon.
    if (channel.live === true) this.checkSoon(LIVE_CONFIRM_MS);
    void this.loadAvatars();

    // CRITICAL: Mute at Electron WebContents level so Twitch/Kick player stays unmuted internally!
    webContents.setAudioMuted(initialMuted);
    webContents.setZoomFactor(initialZoom);

    restrictWebNavigation(webContents);
    this.popups.watch(`live:${channel.id}`, webContents, activePartition, (hasPopup) => {
      update({ hasPopup });
      if (channel.platform === 'kick') this.kickReadChanged();
    });

    // Refresh platform auth if the user signs in directly inside a live channel view.
    webContents.on('did-navigate', () => {
      if (this.authOf(account)[channel.platform] !== 'authenticated') {
        void this.refreshAuth();
      }
    });

    const followChannel = (url: string): void => {
      const raidedTo = channelLeftFor(url, channel.platform, channel.slug);
      if (raidedTo === state.raidedTo) return;
      update({ raidedTo });
      if (raidedTo !== null) this.checkSoon(this.pollMs());
    };
    webContents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
      if (isMainFrame) followChannel(url);
    });
    webContents.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
      if (!isMainFrame || isSameDocument) return;
      // The chest is gone because the page is, not because it was claimed.
      panel.chestClicked = false;
      panel.loadedAt = Date.now();
      panel.answeredAt = Date.now();
      panel.reloadWant = undefined;
      panel.highLooks = 0;
      panel.frames = null;
      panel.narrowLooks = 0;
    });

    webContents.on('did-start-loading', () => {
      // Ads inside the page start loading all the time: that is not the page loading.
      if (!webContents.isLoadingMainFrame()) return;
      update({ isLoading: true, errorText: null });
      // A page starts its player awake.
      if (state.asleep) this.applySleep(panel);
    });
    webContents.on('dom-ready', () => {
      panel.compactCssKey = undefined;
      void this.syncCompactCss(panel);
    });
    webContents.on('did-stop-loading', () => {
      update({ isLoading: false });
      const targetZoom = this.currentTargetZoom(channel.platform);
      if (!webContents.isDestroyed() && webContents.getZoomFactor() !== targetZoom) {
        webContents.setZoomFactor(targetZoom);
        state.zoomFactor = targetZoom;
      }
      void this.syncCompactCss(panel);
      setTimeout(() => {
        if (state.playerStatus === 'unknown' && Date.now() - this.polledAt > 2000) void this.pollPlayerStatuses();
      }, 2500);
    });
    webContents.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
      if (!isMainFrame || code === -3) return;
      // Down to -199 it is the connection; past that, the site refused and is asked less often.
      panel.retryMaxMs = code > -200 ? RETRY_NETWORK_MAX_MS : RETRY_PAGE_MAX_MS;
      update({ isLoading: false, errorText: description, playerStatus: 'unknown' });
    });
    webContents.on('page-title-updated', (_event, title) => update({ title }));
    webContents.on('did-navigate', (_event, url) => {
      update({ url, isCrashed: false, errorText: null });
      followChannel(url);
      const targetZoom = this.currentTargetZoom(channel.platform);
      if (!webContents.isDestroyed()) webContents.setZoomFactor(targetZoom);
    });
    webContents.once('destroyed', () => this.pageClosedItself(panel));
    webContents.on('render-process-gone', (_event, details) => {
      panel.retryMaxMs = RETRY_PAGE_MAX_MS;
      update({ isCrashed: true, isLoading: false, errorText: details.reason, playerStatus: 'unknown' });
    });
    webContents.on('before-input-event', (event, input) => {
      if (input.type !== 'keyDown' || this.modalOpen) return;
      if (
        input.key === 'Escape' &&
        !input.control &&
        !input.meta &&
        !input.alt &&
        !input.shift &&
        this.focusedChannelId !== null
      ) {
        event.preventDefault();
        this.setFocusedChannel(null);
        return;
      }
      if ((input.control || input.meta) && !input.alt && !input.shift && /^[1-9]$/.test(input.key)) {
        event.preventDefault();
        this.onSwitchGameByIndex?.(Number(input.key) - 1);
      }
    });

    void webContents.loadURL(channel.url).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ERR_ABORTED' && !state.isCrashed && state.errorText === null) {
        update({ isLoading: false, errorText: error.message });
      }
    });

    return true;
  }

  private removePanel(channelId: string, panel: LivePanel): void {
    this.panels.delete(channelId);
    this.popups.closePopup(`live:${channelId}`);
    if (!this.window.isDestroyed()) {
      this.window.contentView.removeChildView(panel.view);
    }
    // A page that closed itself takes view.webContents away with it.
    const contents = panel.view.webContents as WebContents | undefined;
    if (contents && !contents.isDestroyed()) {
      liveEcoBlockedWebContentsBySession.get(contents.session)?.delete(contents.id);
      contents.close();
    }
  }

  /** The page closed itself: the same channel opens again in its place, up to 3 times in 10 minutes. */
  private pageClosedItself(panel: LivePanel): void {
    const id = panel.state.channelId;
    if (this.disposed || this.window.isDestroyed() || this.panels.get(id) !== panel) return;
    const now = Date.now();
    const recent = (this.closedItself.get(id) ?? []).filter((at) => now - at < 10 * 60_000);
    this.closedItself.set(id, [...recent, now]);
    if (recent.length < 3) {
      if (this.swapPanel(panel, this.channelOf(panel))) {
        // The same stream: what was known about it goes on, ended or not.
        const next = this.panels.get(id)!;
        next.seenLive = panel.seenLive;
        next.offSince = panel.offSince;
        next.state.live = panel.state.live;
      }
      this.layout();
      return;
    }
    // It insists: another stream may take the place, as when the hub opens.
    this.filling = true;
    this.closeSome([id]);
    this.notify(L`A live de ${panel.state.name} se fechou sozinha várias vezes e saiu da lista.`);
  }
}
