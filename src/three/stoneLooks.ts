// Rune stones (the three powers on the table) as plain data: no three.js here, so menus can read
// it without loading the 3D code. Shapes and materials are in ./props.

export type StoneId = 'stone-slate' | 'stone-birch' | 'stone-iron' | 'stone-ice' | 'stone-ember' | 'stone-bone' | 'stone-gold';

export interface StoneLook {
  /** CSS background of the preview in the settings. */
  swatch: string;
}

export const STONE_LOOKS: Record<StoneId, StoneLook> = {
  'stone-slate': { swatch: 'linear-gradient(150deg,#6a727e,#4b5059 55%,#2c3036)' },
  'stone-birch': { swatch: 'radial-gradient(circle at 38% 32%,#f0e6d2,#cbb89a 60%,#7a664a)' },
  'stone-iron': { swatch: 'radial-gradient(circle at 38% 32%,#7e848a,#484e54 60%,#22262a)' },
  'stone-ice': { swatch: 'radial-gradient(circle at 38% 32%,#f0faff,#9cc8e0 60%,#3c6c8a)' },
  'stone-ember': { swatch: 'radial-gradient(circle at 38% 32%,#5a3a2c,#2a1a14 60%,#ff7a2a)' },
  'stone-bone': { swatch: 'radial-gradient(circle at 38% 32%,#f6ecd4,#dcc89e 60%,#96804f)' },
  'stone-gold': { swatch: 'radial-gradient(circle at 38% 32%,#fff1a8,#d0982c 60%,#70490c)' },
};
