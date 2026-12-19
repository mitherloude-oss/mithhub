import { goodNewsOn } from '../shared/good-news';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { app, BaseWindow, Menu, net, Notification, powerMonitor, powerSaveBlocker, screen, WebContentsView } from 'electron';
import { defaultChanges, loadConfig, saveConfig } from '../config/store';
import {
  formatUniversalCrashNotice,
  formatUniversalGameNotification,
  shouldForwardUniversalAlert,
} from '../shared/discord-bridge';
import { detectSystemLanguage, localizeProfileLabel } from '../shared/i18n';
import { HAPPENINGS_KEPT_MS } from '../shared/happenings';
import { IPC_CHANNELS } from '../shared/ipc';
import { DEFAULT_APP_PALETTE, PALETTE_BACKGROUNDS } from '../shared/palette';
import type { ActiveSection, LivesConfig } from '../shared/lives';
import type { AppConfig, ControlBridgeMode, ViewerStateSnapshot } from '../shared/types';
import { AutoHuntEngine } from './pokeidle-autohunt';
import { AccountWatch } from './account-watch';
import { startControlBridge } from './control-bridge';
import { ExtensionManager } from './extensions';
import { HunteraEcoManager } from './huntera-eco';
import { MisterFcEcoManager } from './misterfc-eco';
import { PokeIdleSummaryManager } from './pokeidle-summary';
import { toPokeIdleView } from '../shared/pokeidle';
import { shouldStartMinimized } from './startup';
import { TimerManager } from './timers';
import { registerIpc } from './ipc';
import { LiveDiscoveryService } from './live-discovery';
import { getDefaultLivesConfig, LiveManager } from './lives';
import { ResourceMonitor } from './metrics';
import { setAllowGameNotifications } from './sessions';
import { AppTray } from './tray';
import { isLocalBuild, newerLocalVersion } from './local-version';
import { AppUpdater } from './updater';
import { ValorActions, type ValorGameDeps } from './valor-actions';
import { ValorFarm } from './valoridle-farm';
import { ValorIdleManager } from './valoridle';
import { defaultValorMarket } from '../shared/valor-market';
import { HEAVY_PAGE_MB } from '../shared/hub-alerts';
import { VALOR_GAME_ID } from '../shared/summary';
import { PanelManager } from './views';
import { L, setMessageLanguage } from '../shared/messages';

const AUTO_SIMPLE_MS = 10 * 60_000;
const AUTO_SIMPLE_LOOK_MS = 30_000;

const RELOAD_AGAIN_MS = 30 * 60_000;

export function createMainWindow(): BaseWindow {
  if (process.platform !== 'darwin') {
    Menu.setApplicationMenu(null);
  }
  const configPath = path.join(app.getPath('userData'), 'config.json');
  const hasExistingConfig = fs.existsSync(configPath);
  const initialConfig = loadConfig(configPath);
  let defaultsNotice: ViewerStateSnapshot['defaultsNotice'] = null;
  if (hasExistingConfig) {
    try {
      const changes = defaultChanges(JSON.parse(fs.readFileSync(configPath, 'utf8')));
      if (changes.lives || changes.sound) {
        // Saved right away, so the notice shows on this start only.
        saveConfig(configPath, initialConfig);
        defaultsNotice = changes;
      }
    } catch {
      // An unreadable file already fell back to the defaults.
    }
  }
  if (!hasExistingConfig) {
    const language = detectSystemLanguage(app.getLocale());
    initialConfig.language = language;
    initialConfig.profiles = initialConfig.profiles.map((profile) => ({
      ...profile,
      label: localizeProfileLabel(profile.label, language),
    }));
  }
  setMessageLanguage(initialConfig.language);
  const windowBg = ({ theme, palette }: AppConfig) =>
    theme === 'light' ? '#f2f5f9' : PALETTE_BACKGROUNDS[palette ?? DEFAULT_APP_PALETTE];
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  const window = new BaseWindow({
    width: Math.min(1600, workArea.width),
    height: Math.min(960, workArea.height),
    minWidth: 900,
    minHeight: 600,
    title: 'MithHub',
    icon: path.join(__dirname, '../assets/icon.png'),
    // Electron reopens the window where it was: size, position and maximized or not.
    name: 'main',
    windowStatePersistence: true,
    backgroundColor: windowBg(initialConfig),
    show: false,
  });
  const uiView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, '../preload/controls.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  const controls = uiView.webContents;
  const sizeControls = (bounds: { width: number; height: number } = window.getContentBounds()) => {
    uiView.setBounds({ x: 0, y: 0, width: bounds.width, height: bounds.height });
  };
  window.contentView.addChildView(uiView);
  sizeControls();

  let closing = false;
  let forceQuitting = false;
  let statePending = false;
  /** A state change that happened while nobody could see the window, sent once it comes back. */
  let stateDeferred = false;
  const windowHidden = () => window.isDestroyed() || window.isMinimized() || !window.isVisible();
  let activeSection: ActiveSection = 'games';

  let syncControlBridge: ((mode: ControlBridgeMode | undefined) => void) | undefined;
  let awake: number | null = null;
  /** Only the PC stays awake; the screen may still turn off. Ends by itself when the hub closes. */
  const syncKeepAwake = (on: boolean): void => {
    if (on && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension');
    else if (!on && awake !== null) {
      powerSaveBlocker.stop(awake);
      awake = null;
    }
  };
  syncKeepAwake(initialConfig.keepAwake === true);
  const persistConfig = (config: AppConfig) => {
    const saved = saveConfig(configPath, config);
    syncKeepAwake(saved.keepAwake === true);
    setMessageLanguage(saved.language);
    syncControlBridge?.(saved.controlBridge);
    if (!window.isDestroyed()) {
      window.setBackgroundColor(windowBg(saved));
    }
    return saved;
  };
  const discovery = new LiveDiscoveryService();

  let panels!: PanelManager;
  let lives!: LiveManager;
  let updater!: AppUpdater;
  let extensions!: ExtensionManager;
  let hunteraEco!: HunteraEcoManager;
  let misterfcEco!: MisterFcEcoManager;
  let timers!: TimerManager;
  let tray!: AppTray;
  let metrics!: ResourceMonitor;
  let accountWatch!: AccountWatch;
  let autoHunt: AutoHuntEngine | undefined;
  let newVersion: string | null = null;

  const getSnapshot = (): ViewerStateSnapshot => ({
    ...panels.baseSnapshot,
    // Everything about the streams goes in `lives`: saved pictures, points and redemptions are not sent twice.
    config: { ...panels.currentConfig, lives: undefined },
    activeSection,
    lives: lives.snapshot,
    update: updater.snapshot,
    newVersionReady: newVersion !== null,
    extensions: extensions.snapshot,
    hunteraEco: hunteraEco.snapshot,
    misterfcEco: misterfcEco.snapshot,
    pokeIdleSummary: toPokeIdleView(
      pokeIdleSummary.snapshot,
      panels.currentConfig.games.find((g) => g.id === 'pokeidle')?.goalByProfile,
    ),
    valorIdle: valorIdle.snapshot,
    valorActions: { jobs: valorActions.snapshot, farm: valorFarm.snapshot },
    attention: accountWatch.attention,
    happenings: accountWatch.happenings,
    defaultsNotice,
    autoHunt: autoHunt?.snapshot ?? {},
    history: accountWatch.recentHistory,
    totals: accountWatch.totals,
    timers: timers.snapshot,
  });

  const emitState = () => {
    if (
      closing ||
      statePending ||
      !panels ||
      !lives ||
      !updater ||
      !extensions ||
      !hunteraEco ||
      !misterfcEco ||
      !timers ||
      !accountWatch
    ) {
      return;
    }
    if (windowHidden()) {
      stateDeferred = true;
      return;
    }
    statePending = true;
    queueMicrotask(() => {
      statePending = false;
      if (!closing && !controls.isDestroyed()) {
        controls.send(IPC_CHANNELS.onStateChanged, getSnapshot());
      }
    });
  };
  const flushDeferredState = () => {
    if (!stateDeferred || windowHidden()) return;
    stateDeferred = false;
    emitState();
  };

  const setActiveSection = (section: ActiveSection) => {
    if (activeSection === section) return;
    if (section !== 'games' && section !== 'home' && section !== 'profile' && panels.currentConfig.hiddenTabs?.includes(section)) return;
    activeSection = section;
    panels.setSectionActive(section === 'games');
    lives.setActive(section === 'lives');
    emitState();
  };

  const universalAlertCooldowns = new Map<string, number>();

  const pokeIdleSummary = new PokeIdleSummaryManager(
    () =>
      activeSection === 'home' ||
      activeSection === 'profile' ||
      (panels.summaryActive && panels.currentConfig.activeGameId === 'pokeidle'),
    () => emitState(),
    path.join(app.getPath('userData'), 'pokeidle-ritmo.json'),
  );
  const valorIdle = new ValorIdleManager(
    path.join(app.getPath('userData'), 'valoridle-jogo'),
    path.join(app.getPath('home'), 'ValorIdle', 'dados', 'saves'),
    () => emitState(),
    () => panels.currentConfig.valorMarket ?? defaultValorMarket(),
  );
  const valorGame: ValorGameDeps = {
    read: (profileId) => valorIdle.readSave(profileId),
    press: (profileId, action) => valorIdle.press(profileId, action),
    inspect: (profileId) => valorIdle.inspect(profileId),
    runExclusive: (profileId, work) => valorIdle.runExclusive(profileId, work),
    onChange: () => emitState(),
  };
  const valorActions = new ValorActions({ ...valorGame, keep: (profileId) => valorIdle.keepIds(profileId), keepHeroes: (profileId) => valorIdle.keepHeroes(profileId) });
  const valorFarm = new ValorFarm({
    ...valorGame,
    enabled: () => {
      const game = panels.currentConfig.games.find((g) => g.id === VALOR_GAME_ID);
      return (game?.profileIds ?? []).filter((id) => game?.valorFarmByProfile?.[id] === true);
    },
    turnOff: (profileId) => {
      const current = panels.currentConfig;
      const games = current.games.map((game) => {
        if (!game.valorFarmByProfile?.[profileId]) return game;
        const { [profileId]: _off, ...rest } = game.valorFarmByProfile;
        return { ...game, valorFarmByProfile: Object.keys(rest).length > 0 ? rest : undefined };
      });
      panels.setConfig(persistConfig({ ...current, games }));
    },
    simulated: (profileId) => {
      const found = valorIdle.snapshot.analyses[profileId]?.stages;
      return found ? { power: found.power, rows: found.best } : null;
    },
    simulate: (profileId) => valorIdle.simulateStages(profileId),
    notify: (profileId, body) => {
      const name = panels.currentConfig.profiles.find((p) => p.id === profileId)?.label ?? profileId;
      if (Notification.isSupported()) new Notification({ title: `ValorIdle · ${name}`, body }).show();
    },
  });

  panels = new PanelManager(
    window,
    initialConfig,
    emitState,
    persistConfig,
    sizeControls,
    (gameId, wc, profileId) => {
      if (gameId === 'pokeidle') {
        discovery.observePokeIdleWebContents(wc);
        pokeIdleSummary.observe(profileId, wc);
      } else if (gameId === 'pokeaway') {
        discovery.observePokeAwayWebContents(wc);
      } else if (gameId === VALOR_GAME_ID) {
        valorIdle.observe(profileId, wc);
      }
    },
    () => setActiveSection('lives'),
    // With the Streams tab off, the game opens its own stream window as a browser would.
    (gameId, channel) =>
      !panels.currentConfig.hiddenTabs?.includes('lives') &&
      lives.openChannelFromGame(gameId, channel),
    (kind, payload) => {
      if (!hunteraEco) return;
      const alertsCfg = hunteraEco.snapshot.alerts;
      if (!alertsCfg.discordWebhookEnabled) return;
      if (kind === 'crash' && !alertsCfg.universalCrashDiscord) return;
      if (kind === 'notification' && !alertsCfg.universalNotificationsDiscord) return;
      const now = Date.now();
      const cooldownMs = kind === 'crash' ? 120_000 : 60_000;
      const key =
        kind === 'crash'
          ? `crash:${payload.gameId}:${payload.profileId}`
          : `notif:${payload.gameId}:${payload.profileId}:${payload.title.toLowerCase()}`;
      if (!shouldForwardUniversalAlert(universalAlertCooldowns, key, now, cooldownMs)) {
        return;
      }
      const formatted =
        kind === 'crash'
          ? formatUniversalCrashNotice({
              gameName: payload.gameName,
              profileLabel: payload.profileLabel,
              reason: payload.title,
              autoRecovering: payload.autoRecovering === true,
            })
          : formatUniversalGameNotification({
              gameName: payload.gameName,
              profileLabel: payload.profileLabel,
              title: payload.title,
              body: payload.body,
            });
      void hunteraEco.sendExternalDiscordNotice(formatted.title, formatted.description);
    },
  );

  lives = new LiveManager(
    window,
    discovery,
    {
      getConfig: () => panels.currentConfig,
      getGameWebContents: (gameId) => panels.getGameWebContents(gameId),
    },
    emitState,
    (updater: (prev: LivesConfig) => LivesConfig) => {
      const current = panels.currentConfig;
      const nextLives = updater(current.lives ?? getDefaultLivesConfig());
      const saved = persistConfig({ ...current, lives: nextLives });
      panels.setConfig(saved);
      return saved;
    },
    () => panels.currentConfig,
    path.join(app.getPath('userData'), 'lives-historico.json'),
    (index) => {
      const targetGame = panels.currentConfig.games[index];
      if (targetGame) {
        setActiveSection('games');
        panels.switchGame(targetGame.id);
      }
    },
  );

  const syncTrayUpdateState = () => {
    if (!tray || !updater) return;
    const snap = updater.snapshot;
    const version =
      (snap.status === 'available' || snap.status === 'ready') && snap.latestVersion
        ? snap.latestVersion
        : null;
    tray.setUpdateAvailable(version);
  };

  updater = new AppUpdater(window, () => {
    syncTrayUpdateState();
    emitState();
  }, isLocalBuild(process.execPath));
  updater.startAutoCheck();

  extensions = new ExtensionManager(
    window,
    () => panels.currentConfig.profiles,
    emitState,
  );
  void extensions.syncAllProfiles().catch(() => {});

  hunteraEco = new HunteraEcoManager(
    window,
    () => panels.currentConfig.profiles,
    emitState,
    (profileId) => {
      const hunteraGame = panels.currentConfig.games.find(
        (g) => g.id === 'huntera' || g.url.toLowerCase().includes('huntera.com.br'),
      );
      if (hunteraGame) {
        setActiveSection('games');
        panels.switchGame(hunteraGame.id);
        panels.setFocusedProfile(profileId);
      }
    },
    initialConfig.hunteraAlerts,
    (nextAlerts) => {
      setAllowGameNotifications(
        nextAlerts.discordWebhookEnabled && nextAlerts.universalNotificationsDiscord,
      );
      const saved = persistConfig({ ...panels.currentConfig, hunteraAlerts: nextAlerts });
      panels.setConfig(saved);
    },
  );
  setAllowGameNotifications(
    hunteraEco.snapshot.alerts.discordWebhookEnabled &&
      hunteraEco.snapshot.alerts.universalNotificationsDiscord,
  );

  misterfcEco = new MisterFcEcoManager(
    window,
    () => panels.currentConfig.profiles,
    emitState,
    (profileId) => {
      const mfcGame = panels.currentConfig.games.find(
        (g) => g.id === 'misterfc' || g.url.toLowerCase().includes('misterfc.io'),
      );
      if (mfcGame) {
        setActiveSection('games');
        panels.switchGame(mfcGame.id);
        panels.setFocusedProfile(profileId);
      }
    },
    (title, description) => hunteraEco.sendExternalDiscordNotice(title, description),
  );

  const requestFullQuit = () => {
    forceQuitting = true;
    if (!window.isDestroyed()) {
      window.close();
    } else {
      app.quit();
    }
  };
  app.on('before-quit', () => {
    forceQuitting = true;
  });
  /** PokeIdle pages that grew too much, the heaviest first. */
  const heavyPages = (): string[] => {
    const size = new Map(app.getAppMetrics().map((metric) => [metric.pid, (metric.memory.privateBytes ?? metric.memory.workingSetSize) / 1024]));
    return panels
      .getPanelProcessIds()
      .filter(({ gameId, pid }) => gameId === 'pokeidle' && (size.get(pid) ?? 0) > HEAVY_PAGE_MB)
      .sort((a, b) => size.get(b.pid)! - size.get(a.pid)!)
      .map(({ profileId }) => profileId);
  };
  const reloadedAt = new Map<string, number>();
  const heavyTimer = setInterval(() => {
    if (panels.currentConfig.reloadHeavy === false) return;
    const due = heavyPages().find(
      (profileId) => Date.now() - (reloadedAt.get(profileId) ?? 0) >= RELOAD_AGAIN_MS && !autoHunt?.log(profileId).some(({ result }) => result === 'pending'),
    );
    if (!due) return;
    reloadedAt.set(due, Date.now());
    panels.reloadPanel('pokeidle', due);
  }, 60_000);

  const versionTimer = setInterval(() => {
    const found = app.isPackaged ? newerLocalVersion(process.execPath) : null;
    if (found === newVersion) return;
    newVersion = found;
    emitState();
  }, 60_000);

  // Electron saves a minimized window as not maximized: closing the hub, or the PC, from the tray would forget it.
  const maximizedMark = path.join(app.getPath('userData'), 'janela-maximizada');
  tray = new AppTray(window, {
    onMaximizedHidden: (hidden) => {
      try {
        if (hidden) fs.writeFileSync(maximizedMark, '');
        else fs.rmSync(maximizedMark, { force: true });
      } catch {
        // Only the size of the window.
      }
    },
    getLanguage: () => panels.currentConfig.language ?? 'pt-BR',
    isGlobalMuted: () => panels.currentConfig.globalMuted,
    onToggleGlobalMute: () => {
      panels.toggleGlobalMute(persistConfig);
      tray.refreshMenu();
    },
    onHibernateInactive: () => panels.hibernateInactiveGames(),
    onCheckUpdates: () => {
      void updater.checkForUpdates(true);
    },
    onInstallUpdate: () => {
      void updater.installUpdate();
    },
    onQuit: requestFullQuit,
  });
  if (fs.existsSync(maximizedMark)) tray.maximizeOnShow();
  syncTrayUpdateState();

  metrics = new ResourceMonitor(
    window,
    app.getPath('userData'),
    (snapshot) => {
      if (!closing && !controls.isDestroyed()) {
        controls.send(IPC_CHANNELS.onMetricsChanged, snapshot);
      }
    },
    {
      getPanelProcessIds: () => panels.getPanelProcessIds(),
      getLiveProcessIds: () => lives.getLiveProcessIds(),
    },
  );
  metrics.start();

  timers = new TimerManager(
    window,
    initialConfig.timers,
    (nextTimers) => {
      const saved = persistConfig({ ...panels.currentConfig, timers: nextTimers });
      panels.setConfig(saved);
    },
    emitState,
    (gameId) => {
      if (panels.currentConfig.games.some((g) => g.id === gameId)) {
        setActiveSection('games');
        panels.switchGame(gameId);
      }
    },
    (title, description) => hunteraEco.sendExternalDiscordNotice(title, description),
    (gameId) => panels.currentConfig.games.find((g) => g.id === gameId)?.name,
  );

  autoHunt = new AutoHuntEngine({
    file: path.join(app.getPath('userData'), 'auto-xp.json'),
    config: () => panels.currentConfig,
    account: (profileId) => pokeIdleSummary.snapshot.profiles[profileId],
    lastInputAt: (profileId) => panels.lastInputAt('pokeidle', profileId),
    press: (profileId, step) => panels.pressGame('pokeidle', profileId, step),
    navigate: (profileId, url) => panels.openHuntShortcut('pokeidle', profileId, url),
    reload: (profileId) => {
      // Offline, a page that is waiting for the connection would become an error page.
      if (!net.isOnline()) return;
      try {
        panels.reloadPanel('pokeidle', profileId);
      } catch {
        // The account was closed meanwhile.
      }
    },
    forgetShortcut: (profileId) => panels.forgetHuntShortcut('pokeidle', profileId),
    turnOff: (profileId) => {
      const current = panels.currentConfig;
      const games = current.games.map((game) => {
        if (game.id !== 'pokeidle' || !game.autoHuntByProfile?.[profileId]) return game;
        const { [profileId]: _off, ...rest } = game.autoHuntByProfile;
        return { ...game, autoHuntByProfile: Object.keys(rest).length > 0 ? rest : undefined };
      });
      panels.setConfig(persistConfig({ ...current, games }));
    },
    onChange: emitState,
  });

  accountWatch = new AccountWatch({
    window,
    historyFile: path.join(app.getPath('userData'), 'historico.json'),
    happeningsFile: path.join(app.getPath('userData'), 'acontecimentos.json'),
    huntMoves: () =>
      (panels.currentConfig.games.find((g) => g.id === 'pokeidle')?.profileIds ?? []).flatMap((profileId) =>
        (autoHunt?.log(profileId) ?? [])
          .filter((move) => Date.now() - move.at <= HAPPENINGS_KEPT_MS)
          .map(({ at, fromName, toName, result }) => ({ kind: 'hunt' as const, at, profileId, fromName, toName, result })),
      ),
    lastLiveSwitch: () => lives.snapshot.check?.lastSwitch ?? null,
    read: () => ({
      pokeidle: pokeIdleSummary.snapshot.profiles,
      valoridle: valorIdle.snapshot.profiles,
      valorBoss: Object.fromEntries(Object.entries(valorIdle.snapshot.analyses).map(([profileId, { boss }]) => [profileId, boss])),
      stranded: autoHunt?.stranded(Date.now(), false) ?? [],
      abandoned: autoHunt?.stranded(Date.now(), true) ?? [],
      keepFalling: autoHunt?.keepFalling ?? [],
      // With the automatic reload on, it is being solved.
      heavy: panels.currentConfig.reloadHeavy === false ? heavyPages() : [],
      autoHuntStopped: Object.entries(autoHunt?.snapshot ?? {})
        .filter(([, status]) => status.stoppedAfterFailures)
        .map(([profileId]) => profileId),
    }),
    openAccounts: () => panels.openAccountKeys,
    alertsEnabled: () => panels.currentConfig.hubAlerts !== false,
    goodNewsInput: () => ({ pokeidle: pokeIdleSummary.snapshot.profiles, valoridle: valorIdle.snapshot.profiles, analyses: valorIdle.snapshot.analyses }),
    goodNewsOn: (kind) => goodNewsOn(panels.currentConfig.goodNews, kind),
    describe: (gameId, profileId) => {
      const { games, profiles } = panels.currentConfig;
      const game = games.find((g) => g.id === gameId)?.name ?? gameId;
      return `${game} · ${profiles.find((p) => p.id === profileId)?.label ?? profileId}`;
    },
    openAccount: (gameId, profileId) => {
      if (!panels.currentConfig.games.some((g) => g.id === gameId)) return;
      setActiveSection('games');
      panels.switchGame(gameId);
      panels.setFocusedProfile(profileId);
    },
    sendDiscord: (title, description) => void hunteraEco.sendExternalDiscordNotice(title, description),
    onStateChange: emitState,
  });

  const unregisterIpc = registerIpc(
    controls,
    panels,
    lives,
    updater,
    extensions,
    hunteraEco,
    misterfcEco,
    timers,
    tray,
    metrics,
    getSnapshot,
    setActiveSection,
    persistConfig,
    valorIdle,
    () => {
      const target = newerLocalVersion(process.execPath);
      if (!target) return;
      app.relaunch({ execPath: target, args: process.argv.slice(1) });
      requestFullQuit();
    },
    {
      ranking: (profileId) => pokeIdleSummary.ranking(profileId),
      autoHuntLog: (profileId) => autoHunt?.log(profileId) ?? [],
      autoHuntToggled: (profileId, enabled) => autoHunt?.toggled(profileId, enabled),
      goToHunt: (profileId, slug) => autoHunt?.goTo(profileId, slug) ?? false,
    },
    { actions: valorActions, farm: valorFarm },
  );

  let controlBridgeMode: ControlBridgeMode = 'off';
  let closeControlBridge: (() => void) | undefined;
  // Every change restarts the server with a new port and token, so old access stops working.
  syncControlBridge = (mode = 'off') => {
    if (mode === controlBridgeMode) return;
    closeControlBridge?.();
    closeControlBridge = undefined;
    controlBridgeMode = mode;
    if (mode === 'off') return;
    closeControlBridge = startControlBridge(panels, app.getPath('userData'), () => ({
      huntera: hunteraEco.snapshot.profiles,
      misterfc: misterfcEco.snapshot.profiles,
      pokeidle: pokeIdleSummary.snapshot.profiles,
      valoridle: valorIdle.snapshot.profiles,
    }), mode);
  };
  syncControlBridge(initialConfig.controlBridge);
  const stopControlBridge = () => {
    syncControlBridge = undefined;
    closeControlBridge?.();
  };
  app.once('before-quit', stopControlBridge);

  controls.setWindowOpenHandler(() => ({ action: 'deny' }));
  controls.on('will-frame-navigate', (event) => event.preventDefault());
  controls.on('will-redirect', (event) => event.preventDefault());
  controls.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      event.preventDefault();
      if (!window.isDestroyed()) {
        window.setFullScreen(!window.isFullScreen());
      }
    } else if (
      (input.control || input.meta) &&
      input.shift &&
      input.key.toLowerCase() === 'i'
    ) {
      event.preventDefault();
      controls.toggleDevTools();
    }
  });
  const relayoutTimers = new Set<ReturnType<typeof setTimeout>>();
  const clearRelayoutTimers = () => {
    for (const timer of relayoutTimers) clearTimeout(timer);
    relayoutTimers.clear();
  };
  let lastLayoutWidth = -1;
  let lastLayoutHeight = -1;
  const relayout = (force = false) => {
    if (closing || window.isDestroyed()) return;
    const bounds = window.getContentBounds();
    if (!force && bounds.width === lastLayoutWidth && bounds.height === lastLayoutHeight) {
      return;
    }
    lastLayoutWidth = bounds.width;
    lastLayoutHeight = bounds.height;
    sizeControls(bounds);
    panels.layout();
    lives.layout();
  };
  const scheduleRelayout = (forceNow = true) => {
    relayout(forceNow);
    clearRelayoutTimers();
    for (const delayMs of [60, 180, 420, 900]) {
      const timer = setTimeout(() => {
        relayoutTimers.delete(timer);
        relayout(false);
      }, delayMs);
      relayoutTimers.add(timer);
    }
  };
  controls.on('did-finish-load', () => scheduleRelayout(true));
  window.on('resize', () => scheduleRelayout(true));
  window.on('resized', () => scheduleRelayout(true));
  window.on('show', () => {
    flushDeferredState();
    // Readings pause while hidden; the Usage numbers must not be stale when the window comes back.
    void metrics.refresh();
    scheduleRelayout(true);
    tray.refreshMenu();
    updater.checkIfStale();
  });
  window.on('restore', () => {
    flushDeferredState();
    void metrics.refresh();
    scheduleRelayout(true);
    updater.checkIfStale();
  });
  window.on('hide', () => {
    tray.refreshMenu();
  });
  window.on('close', (event) => {
    const minimizeToTray = panels.currentConfig.minimizeToTray !== false;
    if (!forceQuitting && minimizeToTray && tray.available) {
      event.preventDefault();
      tray.hideToTray(true);
    }
  });
  // A window brought back already maximized may skip 'restore' on Windows.
  window.on('maximize', () => {
    flushDeferredState();
    scheduleRelayout(true);
  });
  window.on('focus', flushDeferredState);
  window.on('unmaximize', () => scheduleRelayout(true));
  window.on('enter-full-screen', () => {
    flushDeferredState();
    scheduleRelayout(true);
  });
  window.on('leave-full-screen', () => scheduleRelayout(true));
  let usedAt = Date.now();
  /** Nobody using the hub for a while: the summary takes the place of the games, which keep running. */
  const simpleTimer = setInterval(() => {
    const now = Date.now();
    if (window.isFocused() && powerMonitor.getSystemIdleTime() * 1000 < AUTO_SIMPLE_LOOK_MS) usedAt = now;
    const { summaryGameIds = [], activeGameId, autoSimple } = panels.currentConfig;
    const { summaryActive, summaryAvailable, modalOpen } = panels.baseSnapshot;
    if (autoSimple === false || now - usedAt < AUTO_SIMPLE_MS || !summaryAvailable || summaryActive || modalOpen) return;
    if (!summaryGameIds.includes(activeGameId)) {
      panels.setConfig(persistConfig({ ...panels.currentConfig, summaryGameIds: [...summaryGameIds, activeGameId] }));
    }
    panels.setFocusedProfile(null);
  }, AUTO_SIMPLE_LOOK_MS);
  const autoOpenTimers = new Set<NodeJS.Timeout>();
  const clearAutoOpenTimers = () => {
    for (const t of autoOpenTimers) clearTimeout(t);
    autoOpenTimers.clear();
  };

  window.on('closed', () => {
    closing = true;
    clearInterval(versionTimer);
    clearInterval(heavyTimer);
    clearInterval(simpleTimer);
    clearRelayoutTimers();
    clearAutoOpenTimers();
    stopControlBridge();
    app.removeListener('before-quit', stopControlBridge);
    unregisterIpc();
    metrics.dispose();
    tray.dispose();
    timers.dispose();
    hunteraEco.dispose();
    misterfcEco.dispose();
    accountWatch.dispose();
    autoHunt?.dispose();
    valorFarm.dispose();
    valorActions.dispose();
    valorIdle.dispose();
    pokeIdleSummary.dispose();
    extensions.dispose();
    updater.dispose();
    lives.dispose();
    panels.dispose();
    if (!controls.isDestroyed()) controls.close();
    app.quit();
  });

  void controls.loadFile(path.join(__dirname, '../renderer/index.html')).then(() => {
    if (!window.isDestroyed()) {
      const startHidden =
        shouldStartMinimized() &&
        panels.currentConfig.minimizeToTray !== false &&
        tray.available;
      if (startHidden) {
        tray.hideToTray(false);
      } else {
        window.show();
      }
      scheduleRelayout(true);

      // Stagger auto-open favorite games so startup CPU/RAM stays smooth
      const autoOpenGames = panels.currentConfig.games.filter(
        (g) =>
          g.autoOpenOnStart === true &&
          g.id !== panels.currentConfig.activeGameId &&
          g.launchMode !== 'external',
      );
      autoOpenGames.forEach((g, idx) => {
        const timer = setTimeout(() => {
          autoOpenTimers.delete(timer);
          if (closing || window.isDestroyed()) return;
          panels.ensureGame(g.id);
          emitState();
        }, 900 * (idx + 1));
        autoOpenTimers.add(timer);
      });
    }
  }).catch((error: unknown) => {
    if (closing) return;
    console.error(L`Falha ao carregar os controles do MithHub`, error);
    window.destroy();
  });
  return window;
}
