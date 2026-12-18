import { isHunteraGame } from './huntera';
import type { GameConfig } from './types';

export const VALOR_GAME_ID = 'valoridle';

/** Games with a light read-only screen that can replace the panels. */
export function supportsProfileSummary(game: GameConfig): boolean {
  return (
    game.launchMode !== 'external' &&
    game.profileIds.length > 0 &&
    (game.id === 'pokeidle' ||
      game.id === VALOR_GAME_ID ||
      (game.profileIds.length > 1 && isHunteraGame(game)))
  );
}
