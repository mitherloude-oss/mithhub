import type { LiveActivity } from './live-log';
import type { LiveRedeemChoice, LiveRedemption } from './live-redeem';
import type { LiveCheckMinutes, LiveCheckReport } from './live-rotation';

export type ActiveSection = 'home' | 'profile' | 'games' | 'lives' | 'catalog';

/** Tabs people can switch off in Settings. */
export type OptionalTab = Exclude<ActiveSection, 'games' | 'home' | 'profile'>;

export const OPTIONAL_TABS: readonly OptionalTab[] = ['catalog', 'lives'];

export type LivePlatform = 'twitch' | 'kick';

export type LiveLayoutMode = 'hidden' | 'mini' | 'grid';

export type LivePlayerStatus = 'playing' | 'player-muted' | 'paused' | 'unknown';

export type LiveAuthStatus = 'authenticated' | 'anonymous' | 'unknown';

export const LIVES_PARTITION = 'persist:lives';
export const LIVES_ISOLATED_PROFILE_KEY = '__isolated__';

/** A stream's page asks whether to start in 160p; src/preload/live.ts has the same text. */
export const LIVE_LOW_QUALITY_CHANNEL = 'idle-viewer:live-low-quality';

/** Of all accounts together. */
export const MAX_OPEN_LIVE_STREAMS = 48;
/** Streams each account can keep open; the person picks, and the screen shows the memory it takes. */
export const MAX_LIVES_PER_ACCOUNT = 12;
/** Twitch credits points in this many streams of an account at the same time. */
const TWITCH_AT_ONCE = 2;
/** One Twitch and one Kick: most of the bonus for a fraction of the memory. */
export const DEFAULT_MAX_OPEN_LIVE_STREAMS = 2;
/** Older versions saved their default even when the player never picked a number. */
export const OLD_DEFAULT_MAX_OPEN_LIVE_STREAMS: readonly number[] = [4, 6];
/** Choices offered in the Streams tab and in the Usage window. */
export const LIVE_STREAM_LIMIT_CHOICES: readonly number[] = [1, 2, 3, 4, 6, 8, 10, 12];

export interface PinnedLiveChannel {
  platform: LivePlatform;
  slug: string;
  name?: string;
}

export interface LivesConfig {
  layoutMode: LiveLayoutMode;
  muteByDefault: boolean;
  lowQualityTwitch?: boolean;
  /** Eco mode for live streams: blocks chat WS/emotes/avatars while keeping drops/video alive. */
  ecoMode?: boolean;
  /** Clicks the bonus chest Twitch shows every 15 minutes or so; on unless turned off. */
  autoClaimChests?: boolean;
  /** Minutes between looks at the open streams, which replace the ones that ended; 10 unless changed. */
  checkMinutes?: LiveCheckMinutes;
  /** Opens the live partners when the hub starts; on unless turned off. */
  openOnStart?: boolean;
  /** Channel pictures already found, by channel id. */
  avatars?: Record<string, string>;
  maxOpenStreams: number;
  /** The player picked the number, so a new default must not replace it. */
  maxOpenStreamsChosen?: boolean;
  /** Profile ID whose Electron partition is shared by Lives (`null` = isolated `persist:lives`). */
  sessionProfileId?: string | null;
  /** Other accounts that also keep streams open, each with its own login: profile ID and how many (1 to 12). */
  livesByAccount?: Record<string, number>;
  /** PokeIdle bonuses each account buys by itself with its channel points; nothing unless chosen. */
  redeemByAccount?: Record<string, LiveRedeemChoice>;
  /** The last ones bought: whose turn is next, and what the screen shows. */
  redemptions?: LiveRedemption[];
  /** Per-profile game IDs selected for loading online lives (key = profileId or '__isolated__'; omitted = all supported games). */
  enabledGamesByProfile?: Record<string, string[]>;
  /** Last channel points seen, per session profile and channel id. */
  pointsByProfile?: Record<string, Record<string, number>>;
  pinnedChannels: PinnedLiveChannel[];
}

export interface LiveChannel {
  id: string;
  platform: LivePlatform;
  slug: string;
  name: string;
  url: string;
  gameIds: string[];
  live: boolean | null;
  viewers?: number;
  rewardsReady?: boolean;
  pinned: boolean;
  source: 'auto' | 'manual';
  updatedAt: number;
}

export interface LiveSourceDiagnostic {
  gameId: string;
  gameName: string;
  status: 'ok' | 'auth-required' | 'waiting-game' | 'error';
  liveCount: number;
  totalCount: number;
  message?: string;
}

export interface LivePanelRect {
  channelId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  headerHeight: number;
}

/** Channel points as the site writes them ("12.345", "1.2K", "1,2 mil"); null when nobody is logged in. */
export function parseChannelPoints(text: string): number | null {
  const match = /(\d[\d.,\u00a0\u202f ]*)\s*(mil|mi|k|m)?/i.exec(text);
  if (!match) return null;
  const unit = { mil: 1e3, k: 1e3, mi: 1e6, m: 1e6 }[match[2]?.toLowerCase() ?? ''];
  const digits = match[1].replace(/[\u00a0\u202f ]/g, '');
  const value = unit ? Number(digits.replace(',', '.')) * unit : Number(digits.replace(/[.,]/g, ''));
  return Number.isFinite(value) ? Math.round(value) : null;
}

/** Channels where the account already has points come first, so each reward arrives sooner. */
export function sortByChannelPoints<T extends { id: string }>(channels: readonly T[], points: Record<string, number>): T[] {
  return [...channels].sort((a, b) => (points[b.id] ?? 0) - (points[a.id] ?? 0));
}

/** One account that can keep streams open. */
export interface LiveAccountState {
  /** Profile ID, or '__isolated__' for the login kept apart from the games. */
  id: string;
  main: boolean;
  /** How many streams it may keep open; 0 is off. */
  max: number;
  open: number;
  auth: Record<LivePlatform, LiveAuthStatus>;
  /** Bonuses it buys with channel points. */
  redeem: LiveRedeemChoice;
  /** The last one bought. */
  lastRedemption: LiveRedemption | null;
  /** What each platform is waiting for, or why it could not buy; null when nothing is chosen there. */
  redeemNotes: Record<LivePlatform, { text: string; problem: boolean } | null>;
}

export interface LivePanelRuntimeState {
  /** Account whose login this stream uses. */
  accountId: string;
  /** Last known channel points of the logged-in account. */
  points: number | null;
  /** The balance is growing (true), stuck while it plays (false), or not known yet. */
  earning?: boolean | null;
  channelId: string;
  platform: LivePlatform;
  slug: string;
  name: string;
  url: string;
  title: string;
  gameIds: string[];
  isLoading: boolean;
  isCrashed: boolean;
  errorText: string | null;
  isMuted: boolean;
  playerStatus: LivePlayerStatus;
  zoomFactor: number;
  hasPopup: boolean;
  pinned: boolean;
  /** What the channel's own page last said; the list is used until then. */
  live: boolean | null;
  /** Another channel this page went to by itself (a raid). */
  raidedTo: string | null;
}

export interface ParsedPartnerLiveEntry {
  platform: LivePlatform;
  slug: string;
  name: string;
  url: string;
  gameId: string;
  live: boolean | null;
  viewers?: number;
  rewardsReady?: boolean;
}

/**
 * Parses the JSON body returned by Poke Away's `GET /api/streaming/partners`.
 */
export function parsePokeAwayPartnersPayload(payload: string): ParsedPartnerLiveEntry[] {
  try {
    const parsed = JSON.parse(payload) as { partners?: unknown };
    if (!Array.isArray(parsed?.partners)) return [];
    const entries: ParsedPartnerLiveEntry[] = [];
    for (const raw of parsed.partners) {
      if (!raw || typeof raw !== 'object') continue;
      const rec = raw as Record<string, unknown>;
      const provider =
        rec.provider === 'twitch' || rec.provider === 'kick' ? rec.provider : null;
      if (!provider) continue;
      const channelUrl = typeof rec.channelUrl === 'string' ? rec.channelUrl.trim() : '';
      const parsedChannel = parseLiveChannelInput(channelUrl, provider);
      if (!parsedChannel || parsedChannel.platform !== provider) continue;
      const name =
        typeof rec.displayName === 'string' && rec.displayName.trim()
          ? rec.displayName.trim()
          : parsedChannel.slug;
      const status = typeof rec.status === 'string' ? rec.status.toLowerCase() : '';
      entries.push({
        platform: parsedChannel.platform,
        slug: parsedChannel.slug,
        name,
        url: parsedChannel.url,
        gameId: 'pokeaway',
        live: status === 'online' ? true : status === 'offline' ? false : null,
        viewers: typeof rec.viewers === 'number' ? rec.viewers : undefined,
        rewardsReady: true,
      });
    }
    return entries;
  } catch {
    return [];
  }
}

/**
 * Parses the payload returned by MisterFC's `acao('live.state')`.
 */
export function parseMisterFcLiveState(data: unknown): {
  enabled: boolean;
  entries: ParsedPartnerLiveEntry[];
} {
  if (!data || typeof data !== 'object') {
    return { enabled: false, entries: [] };
  }
  const rec = data as Record<string, unknown>;
  const enabled = Boolean(rec.ligado);
  const rawList = Array.isArray(rec.parceiros) ? rec.parceiros : [];
  const entries: ParsedPartnerLiveEntry[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const login = typeof p.login === 'string' ? p.login.trim() : '';
    if (!login) continue;
    const parsedChannel = parseLiveChannelInput(login, 'twitch');
    if (!parsedChannel) continue;
    const name =
      typeof p.nome === 'string' && p.nome.trim() ? p.nome.trim() : parsedChannel.slug;
    entries.push({
      platform: 'twitch',
      slug: parsedChannel.slug,
      name,
      url: parsedChannel.url,
      gameId: 'misterfc',
      live: Boolean(p.aoVivo),
      viewers: typeof p.espectadores === 'number' ? p.espectadores : undefined,
      rewardsReady: true,
    });
  }
  return { enabled, entries };
}

export const GAMES_WITH_LIVE_DISCOVERY = new Set([
  'pokeidle',
  'farmricochet',
  'uoidle',
  'pokeaway',
  'misterfc',
  'mineidle',
]);

export function resolveLiveProfileKey(profileId: string | null | undefined): string {
  if (typeof profileId === 'string' && profileId.trim().length > 0) {
    return profileId.trim();
  }
  return LIVES_ISOLATED_PROFILE_KEY;
}

export function getSupportedLiveGameIds(
  games: ReadonlyArray<{ id: string }>,
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const game of games) {
    if (GAMES_WITH_LIVE_DISCOVERY.has(game.id) && !seen.has(game.id)) {
      seen.add(game.id);
      result.push(game.id);
    }
  }
  return result;
}

export function resolveEnabledLiveGameIds(
  enabledGamesByProfile: Record<string, string[]> | undefined,
  profileId: string | null | undefined,
  supportedGameIds: readonly string[],
): string[] {
  const key = resolveLiveProfileKey(profileId);
  if (!enabledGamesByProfile || !Object.prototype.hasOwnProperty.call(enabledGamesByProfile, key)) {
    return [...supportedGameIds];
  }
  const saved = enabledGamesByProfile[key];
  if (!Array.isArray(saved)) return [...supportedGameIds];
  const allowed = new Set(supportedGameIds);
  const seen = new Set<string>();
  const resolved: string[] = [];
  for (const rawId of saved) {
    if (typeof rawId === 'string' && allowed.has(rawId) && !seen.has(rawId)) {
      seen.add(rawId);
      resolved.push(rawId);
    }
  }
  return resolved;
}

export function filterLiveChannelsByEnabledGames(
  channels: readonly LiveChannel[],
  enabledGameIds: readonly string[],
): LiveChannel[] {
  if (enabledGameIds.length === 0) return [];
  const allowed = new Set(enabledGameIds);
  return channels.filter((ch) => ch.gameIds.some((gid) => allowed.has(gid)));
}

const RESERVED_LIVE_SLUGS = new Set([
  'login',
  'signup',
  'register',
  'oauth',
  'oauth2',
  'authorize',
  'auth',
  'api',
  'settings',
  'directory',
  'browse',
  'following',
  'downloads',
  'videos',
  'clips',
  'p',
  'u',
  'jobs',
  'turbo',
  'terms',
  'privacy',
  'help',
  'categories',
  'search',
  'subscriptions',
  'inventory',
  'drops',
  'wallet',
  'dashboard',
  'popout',
  'embed',
  'moderator',
  'transactions',
]);

/**
 * Strictly detects direct Twitch/Kick channel URLs safe to redirect from game
 * windows into the Lives tab. Explicitly ignores OAuth (`id.twitch.tv`,
 * `id.kick.com`), login/settings pages, VODs, clips, and multi-segment URLs.
 */
export function parseInterceptableLiveChannelUrl(
  rawUrl: string,
): { platform: LivePlatform; slug: string; url: string } | null {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl.trim())) return null;
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    let platform: LivePlatform | null = null;
    if (host === 'twitch.tv' || host === 'm.twitch.tv') {
      platform = 'twitch';
    } else if (host === 'kick.com') {
      platform = 'kick';
    }
    if (!platform) return null;

    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length !== 1) return null;
    const slug = segments[0].trim();
    if (!/^[a-zA-Z0-9_-]{2,40}$/.test(slug)) return null;
    if (RESERVED_LIVE_SLUGS.has(slug.toLowerCase())) return null;

    return {
      platform,
      slug,
      url: buildLiveChannelUrl(platform, slug),
    };
  } catch {
    return null;
  }
}

export interface LivesSnapshot {
  activity: LiveActivity;
  /** Newest first: all of today, and at least the last 20. */
  redemptions: LiveRedemption[];
  autoClaimChests: boolean;
  checkMinutes: LiveCheckMinutes;
  openOnStart: boolean;
  check: LiveCheckReport;
  avatars: Record<string, string>;
  /** Channel points of the active session, by channel id. */
  points: Record<string, number>;
  layoutMode: LiveLayoutMode;
  muteByDefault: boolean;
  lowQualityTwitch: boolean;
  ecoMode: boolean;
  hibernatedCount: number;
  maxOpenStreams: number;
  sessionProfileId: string | null;
  /** The main account first, then every other profile of the hub. */
  accounts: LiveAccountState[];
  /** Game IDs with live discovery that exist in the user's hub. */
  supportedGameIds: string[];
  /** Effective game IDs selected to load online lives for the active session profile. */
  enabledGameIds: string[];
  auth: Record<LivePlatform, LiveAuthStatus>;
  isDiscovering: boolean;
  lastDiscoveredAt: number | null;
  discoveredChannels: LiveChannel[];
  sources: LiveSourceDiagnostic[];
  openChannelIds: string[];
  focusedChannelId: string | null;
  catalogOpen: boolean;
  toolbarHeight: number;
  panelRects: LivePanelRect[];
  panels: Record<string, LivePanelRuntimeState>;
  lastNotification?: { id: number; message: string; kind: 'info' | 'error' } | null;
}

export interface LoadOnlineLivesResult {
  openedCount: number;
  liveFoundCount: number;
  authPrompted: LivePlatform[];
  message: string;
}

export function buildLiveChannelId(platform: LivePlatform, slug: string): string {
  return `${platform}:${slug.trim().toLowerCase()}`;
}

export function buildLiveChannelUrl(platform: LivePlatform, slug: string): string {
  const clean = encodeURIComponent(slug.trim());
  return platform === 'twitch'
    ? `https://www.twitch.tv/${clean}`
    : `https://kick.com/${clean}`;
}

export function parseLiveChannelInput(
  rawInput: string,
  fallbackPlatform: LivePlatform = 'twitch',
): { platform: LivePlatform; slug: string; url: string } | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const maybeUrl = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^(?:www\.)?(?:twitch\.tv|kick\.com)\//i.test(trimmed)
      ? `https://${trimmed}`
      : null;

  if (maybeUrl) {
    try {
      const parsed = new URL(maybeUrl);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const segments = parsed.pathname.split('/').filter(Boolean);
      const slug = segments[0]?.trim();
      if (!slug || !/^[a-zA-Z0-9_-]{2,40}$/.test(slug)) return null;
      if (host === 'twitch.tv' || host === 'm.twitch.tv') {
        return { platform: 'twitch', slug, url: buildLiveChannelUrl('twitch', slug) };
      }
      if (host === 'kick.com') {
        return { platform: 'kick', slug, url: buildLiveChannelUrl('kick', slug) };
      }
      return null;
    } catch {
      return null;
    }
  }

  const cleanSlug = trimmed.replace(/^@/, '');
  if (!/^[a-zA-Z0-9_-]{2,40}$/.test(cleanSlug)) return null;
  return {
    platform: fallbackPlatform,
    slug: cleanSlug,
    url: buildLiveChannelUrl(fallbackPlatform, cleanSlug),
  };
}

/**
 * Selects up to `maxOpen` live channels balancing across platforms (Twitch & Kick)
 * and games so high-viewer channels on one platform never starve the other.
 * When at least one live platform is already authenticated, prioritizes
 * authenticated platforms first.
 */
export function selectTargetLiveChannels(
  liveCandidates: readonly LiveChannel[],
  auth: Record<LivePlatform, LiveAuthStatus>,
  maxOpen: number,
): { selected: LiveChannel[]; skippedUnauthenticatedPlatforms: LivePlatform[] } {
  const limit = Math.max(1, maxOpen);
  if (liveCandidates.length === 0) {
    return { selected: [], skippedUnauthenticatedPlatforms: [] };
  }

  const byPlatform: Record<LivePlatform, LiveChannel[]> = {
    twitch: liveCandidates.filter((c) => c.platform === 'twitch'),
    kick: liveCandidates.filter((c) => c.platform === 'kick'),
  };

  const platformsWithLives = (['twitch', 'kick'] as const).filter(
    (p) => byPlatform[p].length > 0,
  );
  const authedPlatforms = platformsWithLives.filter((p) => auth[p] === 'authenticated');
  const unauthedPlatforms = platformsWithLives.filter((p) => auth[p] !== 'authenticated');

  // If the user already authenticated at least one platform that has live streams,
  // fill exclusively from authenticated platforms first (avoiding unwanted login popups
  // for a platform the user hasn't connected).
  const activePlatforms = authedPlatforms.length > 0 ? authedPlatforms : platformsWithLives;
  const skippedUnauthenticatedPlatforms =
    authedPlatforms.length > 0 ? unauthedPlatforms : [];

  const selected: LiveChannel[] = [];
  const seen = new Set<string>();

  const tryPush = (ch: LiveChannel): boolean => {
    if (selected.length >= limit || seen.has(ch.id)) return false;
    seen.add(ch.id);
    selected.push(ch);
    return true;
  };

  // With room for two or more, the best stream of each platform comes first: bonuses are per platform.
  if (limit >= 2) {
    for (const platform of activePlatforms) {
      const best = byPlatform[platform][0];
      if (best) tryPush(best);
    }
  }

  // Build round-robin buckets per (game, platform) so every game AND both platforms
  // (Twitch & Kick) receive fair coverage before any single game or platform takes extra slots.
  const buckets: LiveChannel[][] = [];
  const bucketByKey = new Map<string, LiveChannel[]>();

  // Discover distinct games in appearance order while interleaving platforms per game.
  const seenGames: string[] = [];
  for (const ch of liveCandidates) {
    if (!activePlatforms.includes(ch.platform)) continue;
    const gids = ch.gameIds.length > 0 ? ch.gameIds : ['other'];
    for (const g of gids) {
      if (!seenGames.includes(g)) seenGames.push(g);
    }
  }

  for (const gameId of seenGames) {
    for (const platform of activePlatforms) {
      const key = `${gameId}:${platform}`;
      const list = byPlatform[platform].filter((c) => c.gameIds.includes(gameId));
      if (list.length > 0) {
        bucketByKey.set(key, list);
        buckets.push(list);
      }
    }
  }

  // Round-robin across all (game, platform) buckets:
  // Round 0 covers 1 stream from EVERY (game, platform) pair (up to all 6 pairs:
  // PokeIdle/Farm Ricochet/UOIdle × Twitch/Kick).
  // Subsequent rounds distribute any remaining slots evenly across all buckets.
  const maxBucketLen = Math.max(...buckets.map((b) => b.length), 0);
  for (let round = 0; round < maxBucketLen && selected.length < limit; round += 1) {
    for (const bucket of buckets) {
      const ch = bucket[round];
      if (ch) tryPush(ch);
    }
  }

  // Final safety pass in case any channel wasn't matched by game buckets
  for (const platform of activePlatforms) {
    for (const ch of byPlatform[platform]) {
      if (selected.length >= limit) break;
      tryPush(ch);
    }
  }

  return { selected, skippedUnauthenticatedPlatforms };
}

/**
 * What one more "load" opens without going over the limit. Open streams still live take a slot
 * (one that ended does not), and a platform with nothing open comes first.
 */
export function planLiveLoad(
  liveCandidates: readonly LiveChannel[],
  auth: Record<LivePlatform, LiveAuthStatus>,
  maxOpen: number,
  openChannelIds: readonly string[],
  discovered: readonly LiveChannel[],
): { toOpen: LiveChannel[]; occupied: string[]; skippedUnauthenticatedPlatforms: LivePlatform[] } {
  const limit = Math.max(1, maxOpen);
  const known = new Map(discovered.map((channel) => [channel.id, channel]));
  const occupied = openChannelIds.filter((id) => known.get(id)?.live !== false);
  const open = new Set(openChannelIds);
  const remaining = liveCandidates.filter((channel) => !open.has(channel.id));
  const { selected, skippedUnauthenticatedPlatforms } = selectTargetLiveChannels(remaining, auth, Math.max(1, remaining.length));
  const covered = new Set(occupied.map((id) => id.split(':')[0]));
  const first = (['twitch', 'kick'] as const)
    .filter((platform) => !covered.has(platform))
    .map((platform) => selected.find((channel) => channel.platform === platform))
    .filter((channel): channel is LiveChannel => channel !== undefined);
  const ranked = [...first, ...selected.filter((channel) => !first.includes(channel))];
  // Past what Twitch credits at once, another Twitch stream only comes when there is no Kick one left.
  let twitch = occupied.filter((id) => id.startsWith('twitch:')).length;
  const late = new Set(ranked.filter((channel) => channel.platform === 'twitch' && (twitch += 1) > TWITCH_AT_ONCE));
  const ordered = [...ranked.filter((channel) => !late.has(channel)), ...late];
  return { toOpen: ordered.slice(0, Math.max(0, limit - occupied.length)), occupied, skippedUnauthenticatedPlatforms };
}

/**
 * Validates that an external URL opened from the Lives UI points exclusively
 * to an HTTP(S) Twitch or Kick host.
 */
export function isAllowedLiveExternalUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'twitch.tv' ||
      host.endsWith('.twitch.tv') ||
      host === 'kick.com' ||
      host.endsWith('.kick.com')
    );
  } catch {
    return false;
  }
}

/**
 * Pure URL filter for Live Eco Mode.
 * Strictly blocks high-memory bloat (chat WebSockets, 7TV/BTTV/FFZ/Twitch emotes,
 * user avatars, badges, and video thumbnails) ONLY for non-focused Live WebContents,
 * while NEVER blocking HLS video playback, auth, GQL, Spade, or drop-tracking endpoints.
 */
/**
 * Frames a live page needs. Everything else embedded in it is ad-tracker syncing and channel widgets:
 * on Twitch those were ~25 extra processes (twitchcdn.net is not one of them: it is Twitch's own
 * integrity check, and points are not credited without it) and most of the memory of one live. Video ads still play.
 */
const LIVE_FRAME_HOSTS = /(^|\.)(twitch\.tv|twitchcdn\.net|ttvnw\.net|jtvnw\.net|kick\.com|challenges\.cloudflare\.com|arkoselabs\.com|imasdk\.googleapis\.com|hcaptcha\.com|recaptcha\.net|google\.com|stripe\.com)$/;

export function shouldBlockLiveEcoRequest(rawUrl: string, resourceType?: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  if (resourceType === 'subFrame' && /^https?:/i.test(rawUrl)) {
    try {
      if (!LIVE_FRAME_HOSTS.test(new URL(rawUrl).hostname.toLowerCase())) return true;
    } catch {
      return false;
    }
  }
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.toLowerCase();

    // Never touch HLS playlists/segments or video delivery CDNs
    if (
      path.endsWith('.m3u8') ||
      path.endsWith('.ts') ||
      path.endsWith('.m4s') ||
      host.includes('usher.ttvnw.net') ||
      host.includes('video-weaver') ||
      host.includes('video-edge') ||
      host.includes('live-video.net')
    ) {
      return false;
    }

    // Chat WebSockets (Twitch IRC WS & Kick Pusher WS)
    if (
      host === 'irc-ws.chat.twitch.tv' ||
      host === 'irc-ws-r.chat.twitch.tv' ||
      /^ws-[a-z0-9-]+\.pusher\.com$/.test(host)
    ) {
      return true;
    }

    // Third-party chat emote/badge CDNs (7TV, BetterTTV, FrankerFaceZ)
    if (
      host === 'cdn.7tv.app' ||
      host === 'events.7tv.io' ||
      host === '7tv.io' ||
      host === 'cdn.betterttv.net' ||
      host === 'api.betterttv.net' ||
      host === 'cdn.frankerfacez.com' ||
      host === 'api.frankerfacez.com'
    ) {
      return true;
    }

    // Twitch static emote, badge, avatar, boxart, and preview thumbnails
    if (host === 'static-cdn.jtvnw.net') {
      return (
        path.startsWith('/emoticons/') ||
        path.startsWith('/badges/') ||
        path.startsWith('/jtv_user_pictures/') ||
        path.startsWith('/previews-ttv/') ||
        path.startsWith('/ttv-boxart/')
      );
    }

    // Kick user avatars, channel banners, emotes, and video thumbnails
    if (host === 'files.kick.com' || host === 'images.kick.com') {
      return (
        path.startsWith('/images/user/') ||
        path.startsWith('/images/channel/') ||
        path.startsWith('/images/emotes/') ||
        path.startsWith('/video_thumbnails/')
      );
    }

    return false;
  } catch {
    return false;
  }
}
