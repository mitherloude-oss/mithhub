import { goodNewsOn } from '../shared/good-news';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { app, BaseWindow, Menu, net, Notification, powerMonitor, powerSaveBlocker, screen, WebContentsView } from 'electron';
import { defaultChanges, loadConfig, saveConfig, validateAndNormalizeConfig } from '../config/store';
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
import { applyLaunchAtLogin } from './startup';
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
import { ValorTrades } from './valor-trade';
import { ValorFarm } from './valoridle-farm';
import { ValorIdleManager } from './valoridle';
import { defaultValorMarket } from '../shared/valor-market';
import { HEAVY_PAGE_MB } from '../shared/hub-alerts';
import { VALOR_HOLD_MS } from '../shared/page-sleep';
import { allUltra, ecoGameIds, ecoLevelOf, ULTRA_SHOWS_HUMAN_CHECK, wantsUltra, withEcoLevel } from '../shared/eco-level';
import { PokeIdleUltra } from './pokeidle-ultra';
import { dueForReload, handsOff, pageKey, pagesOverLimit } from '../shared/memory-watch';
import { VALOR_GAME_ID } from '../shared/summary';
import { PanelManager } from './views';
import { L, setMessageLanguage } from '../shared/messages';

const AUTO_SIMPLE_MS = 10 * 60_000;
const AUTO_SIMPLE_LOOK_MS = 30_000;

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
  /** Set once every manager exists; the saved choice is applied then. */
  let syncSlow: ((config: AppConfig) => void) | undefined;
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
  let saveRetry: ReturnType<typeof setTimeout> | undefined;
  let saveFailures = 0;
  const persistConfig = (config: AppConfig) => {
    clearTimeout(saveRetry);
    let saved: AppConfig;
    try {
      saved = saveConfig(configPath, config);
      saveFailures = 0;
    } catch (error) {
      // Held by an antivirus or a full disk: the choice counts now and is written as soon as it can.
      saved = validateAndNormalizeConfig(config);
      saveFailures += 1;
      console.error('[config] not saved', error);
      if (saveFailures === 5 && Notification.isSupported()) {
        new Notification({ title: 'MithHub', body: L`Não estou conseguindo salvar as configurações. Veja se o disco está cheio.` }).show();
      }
      saveRetry = setTimeout(() => persistConfig(panels?.currentConfig ?? config), Math.min(60_000, 2_000 * saveFailures));
    }
    syncKeepAwake(saved.keepAwake === true);
    setMessageLanguage(saved.language);
    syncControlBridge?.(saved.controlBridge);
    syncSlow?.(saved);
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
  /** ValorIdle accounts that stopped saving, and whether they were asleep: kept awake until the page loads again. */
  const sleepless = new Map<string, boolean>();
  const wakeValor = (profileId: string): Promise<void> => (panels ? panels.wake(VALOR_GAME_ID, profileId, VALOR_HOLD_MS) : Promise.resolve());
  const valorStalled = (profileId: string): void => {
    if (!panels) return;
    const wasAsleep = panels.isAsleep(VALOR_GAME_ID, profileId);
    panels.keepAwake(VALOR_GAME_ID, profileId, true);
    if (sleepless.has(profileId)) return;
    sleepless.set(profileId, wasAsleep);
    console.warn(`[valoridle] ${profileId} stopped saving${wasAsleep ? ' while asleep' : ''}: kept awake until it loads again`);
    // Only worth telling when sleeping may be the cause; a stuck game has its own alert at 15 minutes.
    if (!wasAsleep || panels.currentConfig.hubAlerts === false || !Notification.isSupported()) return;
    const name = panels.currentConfig.profiles.find((p) => p.id === profileId)?.label ?? profileId;
    new Notification({ title: `ValorIdle · ${name}`, body: L`O jogo parou de salvar com a página escondida. O hub vai deixá-la acordada até ela recarregar.` }).show();
  };
  // It stopped while awake and saves again: sleep was not the cause. Released in its turn, never in the middle of a job.
  const valorSaving = (profileId: string): void => {
    if (sleepless.get(profileId) !== false) return;
    void valorIdle.onPage(profileId, async () => void sleepless.delete(profileId)).catch(() => undefined);
  };
  const valorIdle = new ValorIdleManager(
    path.join(app.getPath('userData'), 'valoridle-jogo'),
    path.join(app.getPath('home'), 'ValorIdle', 'dados', 'saves'),
    () => emitState(),
    () => panels.currentConfig.valorMarket ?? defaultValorMarket(),
    { wake: wakeValor, stalled: valorStalled, saving: valorSaving, hold: (profileId, on) => {
      if (on || !sleepless.has(profileId)) panels.keepAwake(VALOR_GAME_ID, profileId, on);
    }, accounts: () => {
      const { games, profiles } = panels.currentConfig;
      const game = games.find(({ id }) => id === VALOR_GAME_ID);
      return profiles.filter(({ id }) => game?.profileIds.includes(id)).map(({ id, label }) => ({ id, label, off: game?.valorAltOffByProfile?.[id] === true }));
    }, fixed: (profileId) => panels.currentConfig.valorFixed?.[profileId] },
  );
  const valorGame: ValorGameDeps = {
    read: (profileId) => valorIdle.readSave(profileId),
    press: (profileId, action) => valorIdle.press(profileId, action),
    inspect: (profileId) => valorIdle.inspect(profileId),
    // A job or a press keeps the page awake from start to end; woken first, so it has drawn again.
    runExclusive: valorIdle.onPage,
    onChange: () => emitState(),
    wake: wakeValor,
  };
  const valorActions = new ValorActions({ ...valorGame, spend: (profileId, order, go) => valorIdle.spend(profileId, order, go), keep: (profileId) => valorIdle.keepIds(profileId), keepHeroes: (profileId) => valorIdle.keepHeroes(profileId), fixed: (profileId) => panels.currentConfig.valorFixed?.[profileId], keepPets: (profileId) => valorIdle.keepPets(profileId), glance: (profileId) => valorIdle.glance(profileId) });
  const valorTrades = new ValorTrades({
    ...valorGame,
    look: (profileId) => valorIdle.tradePage(profileId),
    tap: (profileId, button) => valorIdle.tapTrade(profileId, button),
    put: (profileId, put, go) => valorIdle.putInTrade(profileId, put, go),
    accept: (profileId, order, go) => valorIdle.acceptTrade(profileId, order, go),
    accepts: () => panels.currentConfig.valorTradeAccept === true,
    labelOf: (profileId) => panels.currentConfig.profiles.find(({ id }) => id === profileId)?.label ?? profileId,
    traded: (profileId, save) => valorIdle.traded(profileId, save),
    onChange: (run) => {
      valorIdle.trading = run;
      emitState();
    },
  });
  const valorFarm = new ValorFarm({
    ...valorGame,
    glance: (profileId) => valorIdle.glance(profileId),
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
    simulate: (profileId, workers) => valorIdle.simulateStages(profileId, workers),
    inLine: (profileId) => valorIdle.farmInLine(profileId),
    inputAt: (profileId) => panels.lastInputAt(VALOR_GAME_ID, profileId),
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
        // The game's ULTRA hides its own human check along with everything else: the person has to see it to answer.
        wc.on('dom-ready', () => void wc.insertCSS(ULTRA_SHOWS_HUMAN_CHECK).catch(() => undefined));
      } else if (gameId === 'pokeaway') {
        discovery.observePokeAwayWebContents(wc);
      } else if (gameId === VALOR_GAME_ID) {
        valorIdle.observe(profileId, wc);
        // A page loaded again may sleep again, as the panel forgets its keepAwake.
        wc.on('did-start-navigation', (event) => {
          if (event.isMainFrame && !event.isSameDocument) sleepless.delete(profileId);
        });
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
      void hunteraEco.sendExternalDiscordNotice(formatted.title, formatted.description, undefined, kind === 'notification');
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
  /** Memory of each process in MB, by pid. */
  const pageSizes = (): Map<number, number> =>
    new Map(app.getAppMetrics().map((metric) => [metric.pid, (metric.memory.privateBytes ?? metric.memory.workingSetSize) / 1024]));
  /** Pages of a game that grew too much, the heaviest first. */
  const heavyPages = (gameId: string, sizes = pageSizes()): string[] => pagesOverLimit(sizes, panels.getPanelProcessIds(), gameId, HEAVY_PAGE_MB);
  const reloadedAt = new Map<string, number>();
  /** Last safety check of each heavy ValorIdle account, so a page never safe does not block the others. */
  const valorTriedAt = new Map<string, number>();
  const valorWhy = new Map<string, string>();
  let valorChecking = false;
  const valorBusy = (profileId: string): boolean => valorFarm.isBusy(profileId) || valorActions.busy(profileId);
  /**
   * One ValorIdle account per look, reloaded only right after the game saved, with no fight, nobody
   * playing and nothing of the hub going on in it; otherwise it is tried again at a next look.
   */
  const reloadHeavyValor = async (sizes: Map<number, number>): Promise<void> => {
    const due = dueForReload(VALOR_GAME_ID, heavyPages(VALOR_GAME_ID, sizes), reloadedAt, Date.now()).sort(
      (a, b) => (valorTriedAt.get(a) ?? 0) - (valorTriedAt.get(b) ?? 0),
    )[0];
    // Driven by the control bridge or on screen with the keyboard: someone is on it.
    if (!due || valorBusy(due) || panels.isInUse(VALOR_GAME_ID, due)) return;
    valorChecking = true;
    valorTriedAt.set(due, Date.now());
    try {
      const { ok, why } = await valorIdle.reloadCheck(due, panels.lastInputAt(VALOR_GAME_ID, due));
      const stillOk = ok && !closing && panels.currentConfig.reloadHeavy !== false && net.isOnline() && !valorBusy(due) && !panels.isInUse(VALOR_GAME_ID, due);
      if (!stillOk) {
        const reason = ok ? 'busy' : why;
        if (valorWhy.get(due) !== reason) console.log(`[valoridle] ${due}: heavy page not reloaded yet (${reason})`);
        valorWhy.set(due, reason);
        return;
      }
      valorWhy.delete(due);
      reloadedAt.set(pageKey(VALOR_GAME_ID, due), Date.now());
      console.log(`[valoridle] ${due}: page over ${HEAVY_PAGE_MB} MB reloaded right after a save`);
      panels.reloadPanel(VALOR_GAME_ID, due);
    } catch {
      // The account was closed meanwhile.
    } finally {
      valorChecking = false;
    }
  };
  const pokeUltra = new PokeIdleUltra(path.join(app.getPath('userData'), 'pokeidle-ultra.json'));
  /** Nobody playing or driving the account, and no map move or rescue of Auto XP going on. */
  const pokeFree = (profileId: string, now: number): boolean =>
    handsOff(now, [panels.lastInputAt('pokeidle', profileId)]) &&
    !panels.isInUse('pokeidle', profileId) &&
    !autoHunt?.isBusy(profileId) &&
    !pokeIdleSummary.waitsForPerson(profileId);
  let ultraOnAt = 0;
  const ultraTimer = setInterval(() => {
    if (!net.isOnline()) return;
    const now = Date.now();
    const config = panels.currentConfig;
    const pages = panels.pagesOf('pokeidle').map(({ profileId, contents }) => {
      const want = wantsUltra({
        ultraEco: ecoLevelOf(config, 'pokeidle') === 'ultra',
        windowHidden: windowHidden(),
        numbersOnly: config.summaryGameIds?.includes('pokeidle') === true,
        openAlone: panels.isDisplayed('pokeidle', profileId),
      });
      // Turning it on waits for a free account, one a minute; giving it back only waits for a map move to end.
      // A page waiting for the person (human check, account open in another place) is never loaded again.
      const free = want ? now - ultraOnAt >= 60_000 && pokeFree(profileId, now) : !autoHunt?.isBusy(profileId) && !pokeIdleSummary.waitsForPerson(profileId);
      return { profileId, contents, want, free };
    });
    void pokeUltra.step(pages).then((profileId) => {
      if (!profileId || closing) return;
      if (pages.find((page) => page.profileId === profileId)?.want) ultraOnAt = Date.now();
      reloadedAt.set(pageKey('pokeidle', profileId), Date.now());
      panels.reloadPanel('pokeidle', profileId);
    }).catch(() => undefined);
  }, 2_000);
  const heavyTimer = setInterval(() => {
    // Offline, a page that is reloaded would become an error page.
    if (panels.currentConfig.reloadHeavy === false || !net.isOnline()) return;
    const sizes = pageSizes();
    const now = Date.now();
    const poke = dueForReload('pokeidle', heavyPages('pokeidle', sizes), reloadedAt, now).find(
      (profileId) => pokeFree(profileId, now),
    );
    if (poke) {
      reloadedAt.set(pageKey('pokeidle', poke), now);
      panels.reloadPanel('pokeidle', poke);
      return;
    }
    if (!valorChecking) void reloadHeavyValor(sizes);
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
    ultraEcoGames: () => {
      const config = panels.currentConfig;
      return ecoGameIds(config).map((id) => ({ id, name: config.games.find((g) => g.id === id)?.name ?? id, on: ecoLevelOf(config, id) === 'ultra' }));
    },
    onSetUltraEco: (gameIds, on) => {
      panels.setConfig(persistConfig(withEcoLevel(panels.currentConfig, on ? 'ultra' : 'off', gameIds)));
      if (on && gameIds.includes(panels.currentConfig.activeGameId)) panels.setFocusedProfile(null);
      tray.refreshMenu();
    },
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
      getMode: () => {
        const config = panels.currentConfig;
        const onGames = activeSection === 'games' && !windowHidden();
        return {
          level: allUltra(config) ? 'ultra' : !onGames ? 'other' : panels.summaryActive ? 'eco' : 'games',
          byGame: Object.fromEntries(ecoGameIds(config).map((id) => [id, ecoLevelOf(config, id)])),
          pokeUltra: Object.entries(pokeIdleSummary.snapshot.profiles).filter(([, account]) => account?.ultra === true).map(([id]) => id),
        };
      },
    },
  );
  metrics.start();
  metrics.startDiary(path.join(app.getPath('userData'), 'consumo-diario.jsonl'));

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
    account: (profileId) => pokeIdleSummary.account(profileId),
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
    online: () => net.isOnline(),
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
    read: () => {
      // With the automatic reload on, it is being solved.
      const sizes = panels.currentConfig.reloadHeavy === false ? pageSizes() : null;
      return {
        pokeidle: pokeIdleSummary.snapshot.profiles,
        valoridle: valorIdle.snapshot.profiles,
        valorBoss: Object.fromEntries(Object.entries(valorIdle.snapshot.analyses).map(([profileId, { boss }]) => [profileId, boss])),
        stranded: autoHunt?.stranded(Date.now(), false) ?? [],
        abandoned: autoHunt?.stranded(Date.now(), true) ?? [],
        keepFalling: autoHunt?.keepFalling ?? [],
        heavy: sizes ? heavyPages('pokeidle', sizes) : [],
        valorHeavy: sizes ? heavyPages(VALOR_GAME_ID, sizes) : [],
        autoHuntStopped: Object.entries(autoHunt?.snapshot ?? {})
          .filter(([, status]) => status.stoppedAfterFailures)
          .map(([profileId]) => profileId),
      };
    },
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
      // The person clicked: the new version opens on the screen even when this one started hidden with Windows.
      app.relaunch({ execPath: target, args: process.argv.slice(1).filter((arg) => arg !== '--minimized') });
      requestFullQuit();
    },
    {
      ranking: (profileId) => pokeIdleSummary.ranking(profileId),
      autoHuntLog: (profileId) => autoHunt?.log(profileId) ?? [],
      autoHuntToggled: (profileId, enabled) => autoHunt?.toggled(profileId, enabled),
      goToHunt: (profileId, slug) => autoHunt?.goTo(profileId, slug) ?? false,
    },
    { actions: valorActions, farm: valorFarm, trades: valorTrades },
  );

  /**
   * Each game in Ultra Eco draws and is read less; out of it, it goes back to its normal pace. The streams and the
   * usage numbers belong to no game: they slow down only when every game is there. Nothing happens without a change.
   */
  syncSlow = (config): void => {
    const slow = new Set(ecoGameIds(config).filter((id) => ecoLevelOf(config, id) === 'ultra'));
    const everything = allUltra(config);
    panels.setNight(slow);
    valorFarm.setNight(slow.has(VALOR_GAME_ID));
    valorIdle.setNight(slow.has(VALOR_GAME_ID), everything);
    pokeIdleSummary.setNight(slow.has('pokeidle'));
    lives.setNight(everything);
    metrics.setNight(everything);
  };
  // Each version lives in its own folder: starting with Windows must point to the one in use.
  if (app.isPackaged && process.platform === 'win32' && panels.currentConfig.launchAtLogin === true) {
    applyLaunchAtLogin(true, panels.currentConfig.launchAtLoginMinimized !== false);
  }
  // The saved choice comes back on opening.
  syncSlow(panels.currentConfig);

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

  const screenFalls: number[] = [];
  // The hub's own screen fell: the games go on, and without it nobody could reach them.
  controls.on('render-process-gone', (_event, { reason }) => {
    if (closing || reason === 'clean-exit') return;
    console.error(`[hub] screen gone: ${reason}`);
    const now = Date.now();
    while (screenFalls.length > 0 && now - screenFalls[0] > 10 * 60_000) screenFalls.shift();
    screenFalls.push(now);
    // The new screen starts with nothing open over the games.
    panels.setModalOpen(false);
    panels.setSidePanel(false);
    lives.setModalOpen(false);
    setTimeout(() => {
      if (!closing && !controls.isDestroyed()) controls.reload();
    }, screenFalls.length > 3 ? 60_000 : 500);
  });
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
    clearInterval(ultraTimer);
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
    valorTrades.stop();
    valorActions.dispose();
    valorIdle.dispose();
    pokeIdleSummary.dispose();
    extensions.dispose();
    updater.dispose();
    lives.dispose();
    if (saveFailures > 0) {
      try {
        saveConfig(configPath, panels.currentConfig);
      } catch {
        // The disk still refuses.
      }
    }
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
