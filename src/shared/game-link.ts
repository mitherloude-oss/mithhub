import { isValidHttpUrl } from '../config/store';
import type { GameConfig, GameLaunchMode } from './types';

/** What the hub found out about a pasted link. */
export interface GameLinkInfo {
  url: string;
  name: string;
  /** The same site is already in the hub. */
  existingGameId: string | null;
  /** The same site is in the catalog, with its own rules. */
  catalogId: string | null;
  maxProfiles: number | null;
  accentColor: string | null;
  launchMode: GameLaunchMode | null;
}

/** The address of a game pasted by the player: only https, the same safe-URL rule as the settings. */
export function parseGameLink(raw: unknown): URL | null {
  if (typeof raw !== 'string' || !isValidHttpUrl(raw)) return null;
  const url = new URL(raw.trim());
  return url.protocol === 'https:' && url.hostname.includes('.') ? url : null;
}

function site(host: string): string {
  return host.toLowerCase().replace(/^www\./, '');
}

/** A game with the same site, so the same game is not added twice. */
export function findSameSite<T extends { id: string; url: string }>(url: URL, games: readonly T[]): T | undefined {
  return games.find((game) => {
    try {
      return site(new URL(game.url).hostname) === site(url.hostname);
    } catch {
      return false;
    }
  });
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** The page title, else the site name: "pokeidle.io" becomes "Pokeidle". */
export function suggestGameName(html: string | null, url: URL): string {
  const title = html?.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]
    ?.replace(/&(#\d+|[a-z]+);/gi, (all, code: string) =>
      code.startsWith('#') ? (Number(code.slice(1)) <= 0x10ffff ? String.fromCodePoint(Number(code.slice(1))) : all) : (ENTITIES[code.toLowerCase()] ?? all),
    )
    .replace(/\s+/g, ' ')
    .trim();
  if (title) return title.slice(0, 40).trim();
  const label = site(url.hostname).split('.')[0] ?? url.hostname;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** PokeIdle reads `?ref=` with this rule and keeps it for the sign-up. */
const POKEIDLE_REF = /^[a-z0-9][a-z0-9_-]{1,18}[a-z0-9]$/i;

/**
 * The invite saved for a game: a full https link, or for PokeIdle also just the code. Null when it is
 * not valid; an empty text clears it.
 */
export function normalizeInvite(gameId: string, raw: string): string | null {
  const text = raw.trim();
  if (!text) return '';
  if (gameId === 'pokeidle' && POKEIDLE_REF.test(text)) return `https://pokeidle.io/?ref=${text}`;
  const url = parseGameLink(text);
  if (!url) return null;
  if (gameId === 'pokeidle') {
    const ref = url.searchParams.get('ref');
    if (ref === null || !POKEIDLE_REF.test(ref)) return null;
  }
  return url.toString();
}

/** Only an account that never entered the game opens the invite; any other opens the normal address. */
export function startAddress(game: Pick<GameConfig, 'url' | 'inviteUrl'>, accountSeen: boolean): string {
  return !accountSeen && game.inviteUrl ? game.inviteUrl : game.url;
}
