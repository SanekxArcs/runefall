// Life stones (the health pile) as plain data: no three.js here, so menus can read it without
// loading the 3D code. Shapes and materials are in ./props.

export type GemId = 'gem-emerald' | 'gem-ruby' | 'gem-amber' | 'gem-amethyst' | 'gem-ice' | 'gem-ember' | 'gem-moon';

export interface GemLook {
  /** CSS background of the preview in the settings. */
  swatch: string;
}

export const GEM_LOOKS: Record<GemId, GemLook> = {
  'gem-emerald': { swatch: 'radial-gradient(circle at 38% 30%,#7ff0b8,#0a7a4c 55%,#06402a)' },
  'gem-ruby': { swatch: 'radial-gradient(circle at 38% 32%,#ff9a9a,#a8121e 60%,#3c040a)' },
  'gem-amber': { swatch: 'radial-gradient(circle at 38% 32%,#ffe09a,#d07a10 60%,#5a2c04)' },
  'gem-amethyst': { swatch: 'radial-gradient(circle at 38% 32%,#dcb0ff,#6c2aa8 60%,#260a44)' },
  'gem-ice': { swatch: 'radial-gradient(circle at 38% 32%,#ffffff,#9ad0ec 60%,#3a6a8c)' },
  'gem-ember': { swatch: 'radial-gradient(circle at 38% 32%,#ffe08a,#e04a10 60%,#2a0c04)' },
  'gem-moon': { swatch: 'radial-gradient(circle at 38% 32%,#ffffff,#b8c4e0 60%,#5a6488)' },
};
