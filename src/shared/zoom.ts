import type { GameConfig, ProfileId } from './types';

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 5;

export function isValidZoom(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= MIN_ZOOM && value <= MAX_ZOOM;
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
