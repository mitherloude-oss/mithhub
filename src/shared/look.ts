/** The two looks of the hub: Palco (art of the game in a wide column) and Vitrine (art on top, one column per account). */
export const APP_LOOKS = ['palco', 'vitrine'] as const;
export type AppLook = (typeof APP_LOOKS)[number];
export const DEFAULT_APP_LOOK: AppLook = 'palco';
