/** Color sets of the dark theme; the values live in styles.css. */
export const APP_PALETTES = ['blue', 'graphite', 'black', 'plum', 'pokedex'] as const;
export type AppPalette = (typeof APP_PALETTES)[number];
export const DEFAULT_APP_PALETTE: AppPalette = 'black';
/** Same as --bg in styles.css: what the window shows before the page paints. */
export const PALETTE_BACKGROUNDS: Record<AppPalette, string> = {
  blue: '#10141c',
  graphite: '#17191a',
  black: '#000000',
  plum: '#1c1522',
  pokedex: '#1f2329',
};
