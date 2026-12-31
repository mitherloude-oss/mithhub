import { GOOD_NEWS } from '../shared/good-news';
import { readDataFile, writeDataFile } from './safe-file';
import { normalizeLanguage } from '../shared/i18n';
import { normalizeHunteraAlertsConfig } from '../shared/huntera';
import { normalizeReminderTimers } from '../shared/timers';
import {
  buildLiveChannelId,
  DEFAULT_MAX_OPEN_LIVE_STREAMS,
  OLD_DEFAULT_MAX_OPEN_LIVE_STREAMS,
  GAMES_WITH_LIVE_DISCOVERY,
  LIVES_ISOLATED_PROFILE_KEY,
  LIVES_PARTITION,
  MAX_LIVES_PER_ACCOUNT,
  OPTIONAL_TABS,
  type LiveLayoutMode,
  type LivePlatform,
  type LivesConfig,
  type PinnedLiveChannel,
} from '../shared/lives';
import { cleanRedeemChoice, normalizeRedemptions, type LiveRedeemChoice } from '../shared/live-redeem';
import { DEFAULT_LIVE_CHECK_MINUTES, isAvatarUrl, LIVE_CHECK_CHOICES } from '../shared/live-rotation';
import { ecoGameIds, ecoLevelOf, withEcoLevel } from '../shared/eco-level';
import { APP_LOOKS, DEFAULT_APP_LOOK } from '../shared/look';
import { APP_PALETTES, DEFAULT_APP_PALETTE } from '../shared/palette';
import { cleanValorMarket } from '../shared/valor-market';
import { cleanFuseGoals } from '../shared/valoridle-actions';
import { cleanFixedAccounts } from '../shared/valor-fixed';
import { cleanModes } from '../shared/valor-cycle';
import {
  HUB_SWITCHES,
  CONTROL_BRIDGE_MODES,
  LAYOUT_MODES,
  type AccountGoal,
  type AppConfig,
  type AppTheme,
  type GameConfig,
  type LayoutMode,
  type ProfileConfig,
  type ProfileId,
} from '../shared/types';
import {
  createDefaultConfig,
  DEFAULT_GAMES,
  DEFAULT_LIVES_CONFIG,
  DEFAULT_PROFILES,
} from './defaults';
import { accountLimitFor } from '../shared/catalog';
import { isValidZoom } from '../shared/zoom';

const MAX_GAME_PROFILES = 8;
const VALID_LAYOUT_MODES = new Set<string>(LAYOUT_MODES);
const DEFAULT_GAMES_BY_ID = new Map<string, GameConfig>(
  DEFAULT_GAMES.map((game) => [game.id, game]),
);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Checks whether a string is a valid HTTP or HTTPS URL.
 * Rejects dangerous or local schemes such as `javascript:`, `file:`, or `data:`.
 */
export function isValidHttpUrl(candidate: unknown): candidate is string {
  if (typeof candidate !== 'string') {
    return false;
  }
  const trimmed = candidate.trim();
  if (!trimmed) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function resolveUniquePartition(
  rawPartition: string | null,
  id: string,
  defaultPartition: string | undefined,
  seenPartitions: Set<string>,
): string {
  const validRaw =
    rawPartition &&
    rawPartition.startsWith('persist:') &&
    rawPartition !== LIVES_PARTITION &&
    rawPartition.slice('persist:'.length).trim().length > 0
      ? rawPartition
      : null;

  let candidate = validRaw ?? defaultPartition ?? `persist:${id}`;
  if (!seenPartitions.has(candidate)) {
    seenPartitions.add(candidate);
    return candidate;
  }

  const basePartition = `persist:${id}`;
  candidate = basePartition;
  let suffix = 2;
  while (seenPartitions.has(candidate)) {
    candidate = `${basePartition}-${suffix}`;
    suffix += 1;
  }
  seenPartitions.add(candidate);
  return candidate;
}

function normalizeProfiles(rawProfiles: unknown): ProfileConfig[] {
  if (!Array.isArray(rawProfiles)) {
    return DEFAULT_PROFILES.map((profile) => ({ ...profile }));
  }

  const seenIds = new Set<string>();
  const seenPartitions = new Set<string>();
  const normalized: ProfileConfig[] = [];

  for (const item of rawProfiles) {
    if (!isPlainObject(item)) {
      continue;
    }
    const id = asNonEmptyString(item.id);
    if (!id || seenIds.has(id)) {
      continue;
    }
    seenIds.add(id);

    const defaultMatch = DEFAULT_PROFILES.find((p) => p.id === id);
    const label = asNonEmptyString(item.label) ?? defaultMatch?.label ?? id;
    const rawPartition = asNonEmptyString(item.partition);
    const partition = resolveUniquePartition(
      rawPartition,
      id,
      defaultMatch?.partition,
      seenPartitions,
    );
    const hint =
      asNonEmptyString(item.chromeProfileHint) ?? defaultMatch?.chromeProfileHint;

    const profile: ProfileConfig = {
      id,
      label,
      partition,
    };
    if (hint) {
      profile.chromeProfileHint = hint;
    }
    normalized.push(profile);
  }

  if (normalized.length === 0) {
    return DEFAULT_PROFILES.map((profile) => ({ ...profile }));
  }

  return normalized;
}

function defaultLayoutForCount(count: number): LayoutMode {
  if (count <= 1) {
    return 'single-full';
  }
  if (count === 3) {
    return 'three-wide';
  }
  return 'grid-2x2';
}

function normalizeProfileIds(
  rawIds: unknown,
  validProfileIds: Set<string>,
  fallbackIds: readonly ProfileId[],
): ProfileId[] {
  const seen = new Set<string>();
  const result: ProfileId[] = [];

  if (Array.isArray(rawIds)) {
    for (const entry of rawIds) {
      const id = asNonEmptyString(entry);
      if (id && validProfileIds.has(id) && !seen.has(id)) {
        seen.add(id);
        result.push(id);
      }
    }
  }

  if (result.length === 0) {
    for (const fallbackId of fallbackIds) {
      if (validProfileIds.has(fallbackId) && !seen.has(fallbackId)) {
        seen.add(fallbackId);
        result.push(fallbackId);
      }
    }
  }

  if (result.length === 0) {
    const firstValid = validProfileIds.values().next().value;
    if (firstValid) {
      result.push(firstValid);
    }
  }

  return result;
}

function normalizeGame(
  rawGame: unknown,
  validProfileIds: Set<string>,
  seenGameIds: Set<string>,
): GameConfig | null {
  if (!isPlainObject(rawGame)) {
    return null;
  }

  const id = asNonEmptyString(rawGame.id);
  if (!id || seenGameIds.has(id)) {
    return null;
  }

  const defaultGame = DEFAULT_GAMES_BY_ID.get(id);
  const rawUrl = asNonEmptyString(rawGame.url);
  const url =
    rawUrl && isValidHttpUrl(rawUrl)
      ? rawUrl
      : defaultGame && isValidHttpUrl(defaultGame.url)
        ? defaultGame.url
        : null;

  if (!url) {
    return null;
  }

  seenGameIds.add(id);

  const name = asNonEmptyString(rawGame.name) ?? defaultGame?.name ?? id;

  // The catalog wins over the saved value, so a rule change reaches existing installs.
  const accountLimit = accountLimitFor(id);
  let maxProfiles = accountLimit;
  if (
    maxProfiles === undefined &&
    typeof rawGame.maxProfiles === 'number' &&
    Number.isInteger(rawGame.maxProfiles) &&
    rawGame.maxProfiles >= 1
  ) {
    maxProfiles = Math.min(rawGame.maxProfiles, MAX_GAME_PROFILES);
  } else if (maxProfiles === undefined && defaultGame?.maxProfiles !== undefined) {
    maxProfiles = Math.min(defaultGame.maxProfiles, MAX_GAME_PROFILES);
  }

  const fallbackProfiles = defaultGame?.profileIds ?? [];
  let profileIds = normalizeProfileIds(
    rawGame.profileIds,
    validProfileIds,
    fallbackProfiles,
  );

  // Someone already over a game's account limit keeps their profiles; only adding more is blocked.
  const effectiveMaxProfiles =
    accountLimit !== undefined ? MAX_GAME_PROFILES : (maxProfiles ?? MAX_GAME_PROFILES);
  if (profileIds.length > effectiveMaxProfiles) {
    profileIds = profileIds.slice(0, effectiveMaxProfiles);
  }

  const rawLayout = asNonEmptyString(rawGame.layoutMode);
  const layoutMode: LayoutMode =
    rawLayout && VALID_LAYOUT_MODES.has(rawLayout)
      ? (rawLayout as LayoutMode)
      : defaultGame?.layoutMode ?? defaultLayoutForCount(profileIds.length);

  const accentColor =
    asNonEmptyString(rawGame.accentColor) ?? defaultGame?.accentColor;

  const keepBackgroundFps =
    typeof rawGame.keepBackgroundFps === 'boolean'
      ? rawGame.keepBackgroundFps
      : defaultGame?.keepBackgroundFps;

  const launchMode =
    rawGame.launchMode === 'embedded' || rawGame.launchMode === 'external'
      ? rawGame.launchMode
      : defaultGame?.launchMode;

  const game: GameConfig = {
    id,
    name,
    url,
    profileIds,
    layoutMode,
  };

  if (maxProfiles !== undefined) {
    game.maxProfiles = maxProfiles;
  }
  if (accentColor) {
    game.accentColor = accentColor;
  }
  if (keepBackgroundFps !== undefined) {
    game.keepBackgroundFps = keepBackgroundFps;
  }
  if (launchMode !== undefined) {
    game.launchMode = launchMode;
  }
  if (typeof rawGame.autoOpenOnStart === 'boolean') {
    game.autoOpenOnStart = rawGame.autoOpenOnStart;
  }
  // 100% is what a game has without a choice; saved by older versions, it would hold the automatic zoom back.
  if (isValidZoom(rawGame.zoomFactor) && rawGame.zoomFactor !== 1) {
    game.zoomFactor = rawGame.zoomFactor;
  }
  if (isPlainObject(rawGame.zoomByProfile)) {
    const entries = Object.entries(rawGame.zoomByProfile).filter(
      (entry): entry is [string, number] => validProfileIds.has(entry[0]) && isValidZoom(entry[1]) && (entry[1] !== 1 || game.zoomFactor !== undefined),
    );
    if (entries.length > 0) game.zoomByProfile = Object.fromEntries(entries);
  }
  const inviteUrl = asNonEmptyString(rawGame.inviteUrl);
  if (inviteUrl && isValidHttpUrl(inviteUrl) && inviteUrl.startsWith('https://')) game.inviteUrl = inviteUrl;
  // Only the values that differ from the default are kept; anything unreadable is the default.
  const perProfile = <T>(raw: unknown, keep: (value: unknown) => value is T): Record<string, T> | undefined => {
    if (!isPlainObject(raw)) return undefined;
    const entries = Object.entries(raw).filter(
      (entry): entry is [string, T] => validProfileIds.has(entry[0]) && keep(entry[1]),
    );
    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
  };
  const goalByProfile = perProfile(rawGame.goalByProfile, (value): value is AccountGoal => value === 'shiny' || value === 'outland');
  if (goalByProfile) game.goalByProfile = goalByProfile;
  const mapTipsByProfile = perProfile(rawGame.mapTipsByProfile, (value): value is boolean => value === false);
  if (mapTipsByProfile) game.mapTipsByProfile = mapTipsByProfile;
  const autoHuntByProfile = perProfile(rawGame.autoHuntByProfile, (value): value is boolean => value === true);
  if (autoHuntByProfile) game.autoHuntByProfile = autoHuntByProfile;
  const valorFarmByProfile = perProfile(rawGame.valorFarmByProfile, (value): value is boolean => value === true);
  if (valorFarmByProfile) game.valorFarmByProfile = valorFarmByProfile;
  const valorAltOffByProfile = perProfile(rawGame.valorAltOffByProfile, (value): value is boolean => value === true);
  if (valorAltOffByProfile) game.valorAltOffByProfile = valorAltOffByProfile;

  return game;
}

function normalizeGames(
  rawGames: unknown,
  validProfileIds: Set<string>,
): GameConfig[] {
  if (!Array.isArray(rawGames)) {
    return DEFAULT_GAMES.map((game) => ({
      ...game,
      profileIds: normalizeProfileIds(
        game.profileIds,
        validProfileIds,
        game.profileIds,
      ).slice(0, game.maxProfiles ?? MAX_GAME_PROFILES),
    }));
  }

  const seenGameIds = new Set<string>();
  const normalized: GameConfig[] = [];

  for (const item of rawGames) {
    const game = normalizeGame(item, validProfileIds, seenGameIds);
    if (game) {
      normalized.push(game);
    }
  }

  if (normalized.length === 0) {
    return DEFAULT_GAMES.map((game) => ({
      ...game,
      profileIds: normalizeProfileIds(
        game.profileIds,
        validProfileIds,
        game.profileIds,
      ).slice(0, game.maxProfiles ?? MAX_GAME_PROFILES),
    }));
  }

  return normalized;
}

function normalizeLivesConfig(
  rawLives: unknown,
  validProfileIds: Set<string>,
): LivesConfig {
  const defaultSessionProfileId = validProfileIds.values().next().value ?? null;
  if (!isPlainObject(rawLives)) {
    return {
      ...DEFAULT_LIVES_CONFIG,
      sessionProfileId: defaultSessionProfileId,
      pinnedChannels: [],
    };
  }
  const layoutMode: LiveLayoutMode =
    rawLives.layoutMode === 'hidden' ||
    rawLives.layoutMode === 'mini' ||
    rawLives.layoutMode === 'grid'
      ? rawLives.layoutMode
      : rawLives.layoutMode === 'pocket'
        ? 'mini'
        : DEFAULT_LIVES_CONFIG.layoutMode;
  const muteByDefault =
    typeof rawLives.muteByDefault === 'boolean'
      ? rawLives.muteByDefault
      : DEFAULT_LIVES_CONFIG.muteByDefault;
  const lowQualityTwitch =
    typeof rawLives.lowQualityTwitch === 'boolean'
      ? rawLives.lowQualityTwitch
      : true;
  const maxOpenStreams =
    typeof rawLives.maxOpenStreams === 'number' &&
    Number.isInteger(rawLives.maxOpenStreams) &&
    rawLives.maxOpenStreams >= 1 &&
    rawLives.maxOpenStreams <= MAX_LIVES_PER_ACCOUNT &&
    (rawLives.maxOpenStreamsChosen === true || !OLD_DEFAULT_MAX_OPEN_LIVE_STREAMS.includes(rawLives.maxOpenStreams))
      ? rawLives.maxOpenStreams
      : DEFAULT_MAX_OPEN_LIVE_STREAMS;

  let sessionProfileId: string | null;
  if (rawLives.sessionProfileId === null || rawLives.sessionProfileId === '') {
    sessionProfileId = null;
  } else if (
    typeof rawLives.sessionProfileId === 'string' &&
    validProfileIds.has(rawLives.sessionProfileId.trim())
  ) {
    sessionProfileId = rawLives.sessionProfileId.trim();
  } else {
    sessionProfileId = defaultSessionProfileId;
  }

  const pinnedChannels: PinnedLiveChannel[] = [];
  const seen = new Set<string>();
  if (Array.isArray(rawLives.pinnedChannels)) {
    for (const item of rawLives.pinnedChannels) {
      if (!isPlainObject(item)) continue;
      const platform: LivePlatform | null =
        item.platform === 'twitch' || item.platform === 'kick' ? item.platform : null;
      const slug = asNonEmptyString(item.slug);
      if (!platform || !slug || !/^[a-zA-Z0-9_-]{2,40}$/.test(slug)) continue;
      const id = buildLiveChannelId(platform, slug);
      if (seen.has(id)) continue;
      seen.add(id);
      const name = asNonEmptyString(item.name);
      pinnedChannels.push(name ? { platform, slug, name } : { platform, slug });
    }
  }

  const enabledGamesByProfile: Record<string, string[]> = {};
  if (isPlainObject(rawLives.enabledGamesByProfile)) {
    for (const [rawKey, rawList] of Object.entries(rawLives.enabledGamesByProfile)) {
      const key = rawKey.trim();
      if (key !== LIVES_ISOLATED_PROFILE_KEY && !validProfileIds.has(key)) continue;
      if (!Array.isArray(rawList)) continue;
      const cleanList: string[] = [];
      const seenGames = new Set<string>();
      for (const item of rawList) {
        const gid = asNonEmptyString(item);
        if (!gid || !GAMES_WITH_LIVE_DISCOVERY.has(gid) || seenGames.has(gid)) continue;
        seenGames.add(gid);
        cleanList.push(gid);
      }
      enabledGamesByProfile[key] = cleanList;
    }
  }

  const result: LivesConfig = {
    layoutMode,
    muteByDefault,
    lowQualityTwitch,
    maxOpenStreams,
    sessionProfileId,
    pinnedChannels,
  };
  if (isPlainObject(rawLives.livesByAccount)) {
    const others = Object.entries(rawLives.livesByAccount).filter(
      (entry): entry is [string, number] =>
        validProfileIds.has(entry[0]) && entry[0] !== sessionProfileId && Number.isInteger(entry[1]) && Number(entry[1]) >= 1 && Number(entry[1]) <= MAX_LIVES_PER_ACCOUNT,
    );
    if (others.length > 0) result.livesByAccount = Object.fromEntries(others);
  }
  const accounts = new Set([...validProfileIds, LIVES_ISOLATED_PROFILE_KEY]);
  if (isPlainObject(rawLives.redeemByAccount)) {
    const chosen = Object.entries(rawLives.redeemByAccount)
      .map(([account, choice]) => [account, cleanRedeemChoice(choice)] as const)
      .filter((entry): entry is [string, LiveRedeemChoice] => accounts.has(entry[0]) && entry[1] !== null);
    if (chosen.length > 0) result.redeemByAccount = Object.fromEntries(chosen);
  }
  const redemptions = normalizeRedemptions(rawLives.redemptions, accounts);
  if (redemptions.length > 0) result.redemptions = redemptions;
  if (rawLives.autoClaimChests === false) result.autoClaimChests = false;
  if (rawLives.openOnStart === false) result.openOnStart = false;
  const checkMinutes = LIVE_CHECK_CHOICES.find((minutes) => minutes === rawLives.checkMinutes);
  if (checkMinutes !== undefined && checkMinutes !== DEFAULT_LIVE_CHECK_MINUTES) result.checkMinutes = checkMinutes;
  if (isPlainObject(rawLives.avatars)) {
    const known = Object.entries(rawLives.avatars).filter(
      (entry): entry is [string, string] => /^(twitch|kick):[\w-]{1,64}$/.test(entry[0]) && isAvatarUrl(entry[1]),
    );
    if (known.length > 0) result.avatars = Object.fromEntries(known.slice(-200));
  }
  const pointsByProfile: Record<string, Record<string, number>> = {};
  if (isPlainObject(rawLives.pointsByProfile)) {
    for (const [profileKey, channels] of Object.entries(rawLives.pointsByProfile)) {
      if (!(profileKey === LIVES_ISOLATED_PROFILE_KEY || validProfileIds.has(profileKey))) continue;
      if (!isPlainObject(channels)) continue;
      const known = Object.entries(channels).filter(
        (entry): entry is [string, number] =>
          /^(twitch|kick):[\w-]{1,64}$/.test(entry[0]) && Number.isInteger(entry[1]) && (entry[1] as number) >= 0,
      );
      if (known.length > 0) pointsByProfile[profileKey] = Object.fromEntries(known.slice(0, 300));
    }
  }
  if (Object.keys(pointsByProfile).length > 0) result.pointsByProfile = pointsByProfile;
  if (rawLives.maxOpenStreamsChosen === true) result.maxOpenStreamsChosen = true;
  if (Object.keys(enabledGamesByProfile).length > 0) {
    result.enabledGamesByProfile = enabledGamesByProfile;
  }
  if (typeof rawLives.ecoMode === 'boolean') {
    result.ecoMode = rawLives.ecoMode;
  }
  return result;
}

/**
 * Validates and normalizes an untrusted configuration object, merging missing
 * fields with safe defaults, rejecting unsafe URLs, and enforcing `maxProfiles`.
 */
export function validateAndNormalizeConfig(raw: unknown): AppConfig {
  if (!isPlainObject(raw)) {
    return createDefaultConfig();
  }

  const profiles = normalizeProfiles(raw.profiles);
  const validProfileIds = new Set<string>(profiles.map((p) => p.id));
  const games = normalizeGames(raw.games, validProfileIds);

  const requestedActiveId = asNonEmptyString(raw.activeGameId);
  const activeGameId =
    requestedActiveId && games.some((g) => g.id === requestedActiveId)
      ? requestedActiveId
      : games[0].id;

  const globalMutedChosen = raw.globalMutedChosen === true;
  // Games start muted. Sound left on by an older version, which never recorded a choice, goes off once.
  const globalMuted = raw.globalMuted === false && globalMutedChosen ? false : true;
  const minimizeToTray =
    typeof raw.minimizeToTray === 'boolean' ? raw.minimizeToTray : true;
  const theme: AppTheme = raw.theme === 'light' ? 'light' : 'dark';
  const palette = APP_PALETTES.find((name) => name === raw.palette);
  const language =
    raw.language !== undefined ? normalizeLanguage(raw.language, 'pt-BR') : undefined;

  const result: AppConfig = {
    version: 1,
    activeGameId,
    profiles,
    games,
    globalMuted,
    minimizeToTray,
    theme,
  };
  if (palette !== undefined && palette !== DEFAULT_APP_PALETTE) result.palette = palette;
  const look = APP_LOOKS.find((name) => name === raw.look);
  if (look !== undefined && look !== DEFAULT_APP_LOOK) result.look = look;
  if (globalMutedChosen) {
    result.globalMutedChosen = true;
  }
  if (raw.autoRecoverCrashedTabs !== undefined) {
    result.autoRecoverCrashedTabs =
      typeof raw.autoRecoverCrashedTabs === 'boolean' ? raw.autoRecoverCrashedTabs : true;
  }
  const controlBridge = CONTROL_BRIDGE_MODES.find((mode) => mode === raw.controlBridge);
  if (controlBridge !== undefined) {
    result.controlBridge = controlBridge;
  }
  if (raw.hubAlerts !== undefined) {
    result.hubAlerts = raw.hubAlerts !== false;
  }
  if (raw.goodNews && typeof raw.goodNews === 'object') {
    const off = GOOD_NEWS.filter((kind) => (raw.goodNews as Record<string, unknown>)[kind] === false);
    if (off.length > 0) result.goodNews = Object.fromEntries(off.map((kind) => [kind, false]));
  }
  if (raw.reloadHeavy === false) result.reloadHeavy = false;
  if (raw.launchAtLogin !== undefined) {
    result.launchAtLogin = typeof raw.launchAtLogin === 'boolean' ? raw.launchAtLogin : false;
  }
  if (raw.launchAtLoginMinimized !== undefined) {
    result.launchAtLoginMinimized =
      typeof raw.launchAtLoginMinimized === 'boolean' ? raw.launchAtLoginMinimized : true;
  }
  if (language !== undefined) {
    result.language = language;
  }
  if (raw.lives !== undefined) {
    result.lives = normalizeLivesConfig(raw.lives, validProfileIds);
  }
  if (raw.hunteraAlerts !== undefined) {
    result.hunteraAlerts = normalizeHunteraAlertsConfig(raw.hunteraAlerts);
  }
  if (raw.timers !== undefined) {
    result.timers = normalizeReminderTimers(raw.timers);
  }
  if (Array.isArray(raw.summaryGameIds)) {
    const requested = new Set<unknown>(raw.summaryGameIds);
    result.summaryGameIds = games.map((g) => g.id).filter((id) => requested.has(id));
  }
  if (Array.isArray(raw.ultraGameIds)) {
    const asked = { summaryGameIds: result.summaryGameIds, ultraGameIds: raw.ultraGameIds as string[] };
    const ultra = ecoGameIds(result).filter((id) => ecoLevelOf(asked, id) === 'ultra');
    if (ultra.length > 0) result.ultraGameIds = ultra;
  }
  const playerName = asNonEmptyString(raw.playerName);
  if (playerName) result.playerName = playerName.slice(0, 40);
  if (raw.funAnimations === false) result.funAnimations = false;
  if (raw.keepAwake === true) result.keepAwake = true;
  for (const key of HUB_SWITCHES) if (key !== 'firstSteps' && raw[key] === false) result[key] = false;
  if (raw.firstSteps === true) result.firstSteps = true;
  if (raw.valorMarket !== undefined) result.valorMarket = cleanValorMarket(raw.valorMarket);
  if (raw.valorFuseTo !== undefined) result.valorFuseTo = cleanFuseGoals(raw.valorFuseTo);
  if (raw.valorFixed !== undefined) result.valorFixed = cleanFixedAccounts(raw.valorFixed);
  if (raw.valorMode !== undefined) result.valorMode = cleanModes(raw.valorMode);
  if (raw.valorTradeAccept === true) result.valorTradeAccept = true;
  if (Array.isArray(raw.hiddenTabs)) {
    const hidden = new Set<unknown>(raw.hiddenTabs);
    result.hiddenTabs = OPTIONAL_TABS.filter((tab) => hidden.has(tab));
  }
  // Night mode, and then an Ultra Eco for every game at once, became a choice by game: whoever left one on stays there.
  if (raw.nightMode === true || raw.ultraEco === true) return withEcoLevel(result, 'ultra', ecoGameIds(result));
  return result;
}

/**
 * Settings forms do not know about zoom or the choices made on the account cards: a game saved from
 * them keeps those from the stored game.
 */
export function keepAccountChoices(edited: GameConfig, stored: GameConfig | undefined): GameConfig {
  return {
    ...edited,
    zoomFactor: edited.zoomFactor ?? stored?.zoomFactor,
    zoomByProfile: edited.zoomByProfile ?? stored?.zoomByProfile,
    goalByProfile: edited.goalByProfile ?? stored?.goalByProfile,
    mapTipsByProfile: edited.mapTipsByProfile ?? stored?.mapTipsByProfile,
    autoHuntByProfile: edited.autoHuntByProfile ?? stored?.autoHuntByProfile,
    valorFarmByProfile: edited.valorFarmByProfile ?? stored?.valorFarmByProfile,
    valorAltOffByProfile: edited.valorAltOffByProfile ?? stored?.valorAltOffByProfile,
  };
}

/** Defaults that changed for this saved configuration, so the player can be told once. */
export function defaultChanges(raw: unknown): { lives: boolean; sound: boolean } {
  if (!isPlainObject(raw)) return { lives: false, sound: false };
  const lives = isPlainObject(raw.lives) ? raw.lives : null;
  return {
    lives:
      lives !== null &&
      lives.maxOpenStreamsChosen !== true &&
      typeof lives.maxOpenStreams === 'number' &&
      OLD_DEFAULT_MAX_OPEN_LIVE_STREAMS.includes(lives.maxOpenStreams),
    sound: raw.globalMuted === false && raw.globalMutedChosen !== true,
  };
}

/**
 * Loads configuration from disk, returning normalized defaults if the file is
 * missing or unreadable.
 */
export function loadConfig(filePath: string): AppConfig {
  try {
    const saved = readDataFile(filePath);
    return saved === undefined ? createDefaultConfig() : validateAndNormalizeConfig(saved);
  } catch {
    return createDefaultConfig();
  }
}

/**
 * Atomically saves a validated and normalized configuration to disk by writing
 * to a sibling temporary file and renaming it into place.
 */
export function saveConfig(filePath: string, config: AppConfig): AppConfig {
  const normalized = validateAndNormalizeConfig(config);
  writeDataFile(filePath, `${JSON.stringify(normalized, null, 2)}\n`);
  return normalized;
}

/** A file this app exported: any other JSON would be read as an empty configuration and erase everything. */
export function isExportedConfig(raw: unknown): boolean {
  return isPlainObject(raw) && raw.version === 1 && Array.isArray(raw.profiles) && raw.profiles.length > 0 && Array.isArray(raw.games) && raw.games.length > 0;
}

/**
 * Returns a shareable copy of AppConfig safe to export to disk (strips sensitive
 * webhook URLs; cookies/sessions are never part of config.json).
 */
export function sanitizeConfigForExport(config: AppConfig): AppConfig {
  const normalized = validateAndNormalizeConfig(config);
  delete normalized.controlBridge;
  if (normalized.hunteraAlerts) {
    return {
      ...normalized,
      hunteraAlerts: {
        ...normalized.hunteraAlerts,
        discordWebhookEnabled: false,
        discordWebhookUrl: '',
      },
    };
  }
  return normalized;
}
