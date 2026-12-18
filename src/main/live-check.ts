import { net } from 'electron';
import { readKickChannel, readTwitchPage, type LiveLook } from '../shared/live-rotation';
import type { LivePlatform } from '../shared/lives';
import { getCleanChromeUserAgent } from './sessions';

const TIMEOUT_MS = 8_000;
let userAgent: string | null = null;

/** Asks the public page of a channel, without any login, whether it is live and which picture it uses. */
export async function checkLiveChannel(platform: LivePlatform, slug: string, rawUserAgent: string): Promise<LiveLook> {
  userAgent ??= getCleanChromeUserAgent(rawUserAgent);
  const name = encodeURIComponent(slug.toLowerCase());
  const kick = platform === 'kick';
  let reached = false;
  try {
    const response = await net.fetch(kick ? `https://kick.com/api/v2/channels/${name}` : `https://www.twitch.tv/${name}`, {
      headers: { 'User-Agent': userAgent, Accept: kick ? 'application/json' : 'text/html' },
      credentials: 'omit',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    reached = true;
    if (!response.ok) return { reached, live: null, avatar: null };
    return { reached, ...(kick ? readKickChannel(await response.json()) : readTwitchPage(await response.text())) };
  } catch {
    return { reached, live: null, avatar: null };
  }
}
