// Toss coins as plain data (no three.js here, so menus can read it without loading the 3D code).
// The coin itself is built in ./coins. Every coin has a "bust" and a "cross" side: only the look differs.

export type CoinId = 'coin-silver' | 'coin-bronze' | 'coin-iron' | 'coin-raven' | 'coin-rune' | 'coin-wolf' | 'coin-bone' | 'coin-gold';

export interface CoinLook {
  /** CSS background of the round preview in the settings. */
  swatch: string;
}

export const COIN_LOOKS: Record<CoinId, CoinLook> = {
  'coin-silver': { swatch: 'radial-gradient(circle at 38% 32%,#dcdad2,#8f8d84 60%,#5e5c54)' },
  'coin-bronze': { swatch: 'radial-gradient(circle at 38% 32%,#e0a868,#8f5a2c 60%,#4a2a12)' },
  'coin-iron': { swatch: 'radial-gradient(circle at 38% 32%,#8a9096,#4c5258 60%,#22262a)' },
  'coin-raven': { swatch: 'radial-gradient(circle at 38% 32%,#6a6a80,#2a2836 60%,#0e0c14)' },
  'coin-rune': { swatch: 'radial-gradient(circle at 38% 32%,#8c9098,#565a62 60%,#2c3036)' },
  'coin-wolf': { swatch: 'radial-gradient(circle at 38% 32%,#d8dce4,#7c8494 60%,#3a4050)' },
  'coin-bone': { swatch: 'radial-gradient(circle at 38% 32%,#f6ecd4,#d8c49a 60%,#9a8052)' },
  'coin-gold': { swatch: 'radial-gradient(circle at 38% 32%,#fff1a8,#d9a032 60%,#7a5010)' },
};
