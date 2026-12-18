import { parseInterceptableLiveChannelUrl, sortByChannelPoints, type LiveAuthStatus, type LiveChannel, type LivePlatform } from './lives';

/** Minutes between two looks at the open streams; 0 switches the whole thing off. */
export const LIVE_CHECK_CHOICES = [0, 10, 15] as const;
export type LiveCheckMinutes = (typeof LIVE_CHECK_CHOICES)[number];
export const DEFAULT_LIVE_CHECK_MINUTES: LiveCheckMinutes = 10;

/** A stream that dropped often comes back within a minute: it has to be off in two looks in a row. */
export const LIVE_CONFIRM_MS = 60_000;

/** What the last look at the open streams found. */
export interface LiveCheckReport {
  /** Last look that got an answer. */
  at: number | null;
  running: boolean;
  /** Neither site answered the last look, so nothing was decided. */
  offline: boolean;
  /** Streams that ended with nothing live to put in their place. */
  waiting: string[];
  /** The last stream the hub replaced. */
  lastSwitch: { at: number; fromName: string; toName: string; toId: string } | null;
}

/** One look at the public page of a channel. `live` is null when the page did not say. */
export interface LiveLook {
  /** The site answered, with anything. */
  reached: boolean;
  live: boolean | null;
  avatar: string | null;
}

/**
 * Live or not after a look at an open stream. The channel's own page has the last word. The game's list,
 * which can be late, only counts when the site answered without saying and the video is not playing;
 * without internet nothing is known.
 */
export function judgeLook(look: Pick<LiveLook, 'reached' | 'live'>, listed: boolean | null | undefined, playing: boolean): boolean | null {
  if (look.live !== null) return look.live;
  if (!look.reached) return null;
  return listed === false && playing ? null : listed ?? null;
}

/** Favorites first, then the channels where the account has more points. */
export function rankLiveChannels(channels: readonly LiveChannel[], points: Record<string, number>): LiveChannel[] {
  return sortByChannelPoints(channels, points).sort((a, b) => Number(b.pinned) - Number(a.pinned));
}

/** The channel a page went to by itself (a raid), or null while it is still on its own. */
export function channelLeftFor(url: string, platform: LivePlatform, slug: string): string | null {
  const now = parseInterceptableLiveChannelUrl(url);
  if (!now) return null;
  // Kick writes the same channel with _ or -.
  const same = (value: string): string => (platform === 'kick' ? value.toLowerCase().replace(/_/g, '-') : value.toLowerCase());
  return now.platform === platform && same(now.slug) === same(slug) ? null : now.slug;
}

const AVATAR_URL = /^https:\/\/(static-cdn\.jtvnw\.net\/jtv_user_pictures|files\.kick\.com\/images\/user)\/[\w\-./%]+$/;

export function isAvatarUrl(value: unknown): value is string {
  return typeof value === 'string' && value.length < 300 && AVATAR_URL.test(value);
}

/** Live or not, and the channel's picture, from its public Twitch page. */
export function readTwitchPage(html: string): { live: boolean | null; avatar: string | null } {
  const tag = /<meta\b[^>]*\bproperty=["']og:image["'][^>]*>/i.exec(html)?.[0] ?? '';
  const image = /\bcontent=["']([^"']+)["']/i.exec(tag)?.[1] ?? '';
  const avatar = isAvatarUrl(image) ? image.replace(/-300x300\.(\w+)$/, '-70x70.$1') : null;
  if (/"isLiveBroadcast"\s*:\s*true/i.test(html)) return { live: true, avatar };
  // Without a channel picture this is a generic page (removed channel, block, error): it says nothing.
  return { live: avatar ? false : null, avatar };
}

/** The same from Kick's public channel data. */
export function readKickChannel(data: unknown): { live: boolean | null; avatar: string | null } {
  if (data === null || typeof data !== 'object') return { live: null, avatar: null };
  const { livestream, user } = data as { livestream?: { is_live?: unknown } | null; user?: { profile_pic?: unknown } | null };
  const avatar = isAvatarUrl(user?.profile_pic) ? user.profile_pic : null;
  if (livestream === undefined) return { live: null, avatar };
  return { live: livestream !== null && livestream.is_live !== false, avatar };
}

/**
 * Who takes the place of each stream that ended: the best one live on the same platform, since bonuses
 * are per platform, and only then the other one. Channels without a login earn nothing, so they come last.
 */
export function planLiveSwitch(
  ended: ReadonlyArray<{ id: string; platform: LivePlatform }>,
  openIds: readonly string[],
  candidates: readonly LiveChannel[],
  auth: Record<LivePlatform, LiveAuthStatus>,
): Array<{ from: string; to: LiveChannel }> {
  const taken = new Set(openIds);
  const plan: Array<{ from: string; to: LiveChannel }> = [];
  for (const { id, platform } of ended) {
    const free = candidates.filter((channel) => channel.live === true && !taken.has(channel.id));
    const to =
      free.find((channel) => channel.platform === platform && auth[platform] === 'authenticated') ??
      free.find((channel) => auth[channel.platform] === 'authenticated') ??
      free.find((channel) => channel.platform === platform);
    if (!to) continue;
    taken.add(to.id);
    plan.push({ from: id, to });
  }
  return plan;
}
