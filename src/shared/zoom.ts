import type { GameConfig, ProfileId } from './types';

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 5;

export function isValidZoom(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= MIN_ZOOM && value <= MAX_ZOOM;
}

/**
 * Page size each of these games needs to be whole on the screen; they do not shrink by themselves.
 * ValorIdle, measured on 25/12/2026: menu, fight and team end at 891 px with pets and the economy mode
 * the hub turns on side by side. Under 1200 px wide the team breaks into two rows and needs 1044 or more.
 */
const NEEDED_SIZE: Record<string, { width: number; height: number }> = {
  valoridle: { width: 1200, height: 892 },
};
const MIN_FIT = 0.5;

/** Zoom that fits the game in its place, or null when the person chose one or the game adapts by itself. */
export function fitZoomFor(game: GameConfig, profileId: ProfileId, width: number, height: number): number | null {
  const needed = NEEDED_SIZE[game.id];
  if (!needed || width <= 0 || height <= 0) return null;
  if ((game.zoomByProfile?.[profileId] ?? game.zoomFactor) !== undefined) return null;
  const fit = Math.min(1, width / needed.width, height / needed.height);
  return Math.max(MIN_FIT, Math.floor(fit * 100) / 100);
}

/** Back to the zoom the hub picks by itself: of one screen, or of the whole game. */
export function withoutZoom(game: GameConfig, profileId?: ProfileId): GameConfig {
  const { zoomFactor, zoomByProfile, ...rest } = game;
  if (profileId === undefined) return rest;
  const others = Object.fromEntries(Object.entries(zoomByProfile ?? {}).filter(([id]) => id !== profileId));
  return {
    ...rest,
    ...(zoomFactor === undefined ? {} : { zoomFactor }),
    ...(Object.keys(others).length > 0 ? { zoomByProfile: others } : {}),
  };
}

/** Saved zoom for one screen: its own value if it has one, else the whole game's. */
export function savedZoomFor(game: GameConfig, profileId: ProfileId): number {
  return game.zoomByProfile?.[profileId] ?? game.zoomFactor ?? 1;
}

/** Sets the zoom of every screen of the game, replacing individual values. */
export function withGameZoom(game: GameConfig, zoomFactor: number): GameConfig {
  const { zoomByProfile: _replaced, ...rest } = game;
  return { ...rest, zoomFactor };
}

/** Sets the zoom of a single screen. */
export function withPanelZoom(game: GameConfig, profileId: ProfileId, zoomFactor: number): GameConfig {
  return { ...game, zoomByProfile: { ...game.zoomByProfile, [profileId]: zoomFactor } };
}
