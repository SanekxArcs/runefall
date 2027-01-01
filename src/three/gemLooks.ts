import { drawn, linear, radial } from './swatch';

// Life stones (the health pile) as plain data: no three.js here, so menus can read it without
// loading the 3D code. Shapes and materials are in ./gems.

export type GemId = 'gem-emerald' | 'gem-ruby' | 'gem-amber' | 'gem-amethyst' | 'gem-ice' | 'gem-ember' | 'gem-moon';

export interface GemLook {
  /** CSS background of the preview in the settings. */
  swatch: string;
  /** Sparks when a stone grows or breaks: their heart and their halo. */
  spark: [inner: string, outer: string];
  /** The light inside a stone in the moment it breaks. */
  hit: string;
  /** Colour of the "+3" over a healed pile. */
  text: string;
  /** Light it throws on the table, heart and halo. */
  halo?: [string, string];
}

export const GEM_LOOKS: Record<GemId, GemLook> = {
  'gem-emerald': { swatch: drawn(`<defs>${linear('g', [[0, '#8ff5c2'], [45, '#12905a'], [100, '#06402a']])}</defs><path d='M30 14H70L95 40V62L70 86H30L5 62V40Z' fill='url(#g)'/><path d='M36 30H64L78 44V56L64 68H36L22 56V44Z' fill='#4fd89a' fill-opacity='.55'/><path d='M36 30 30 14M64 30 70 14M78 44 95 40M78 56 95 62M64 68 70 86M36 68 30 86M22 56 5 62M22 44 5 40' stroke='#c8ffe2' stroke-opacity='.6' stroke-width='1.5'/>`), spark: ['rgba(230,255,235,1)', 'rgba(40,210,140,.8)'], hit: '#ff3020', text: '#3dffa0' },
  'gem-ruby': { swatch: drawn(`<defs>${linear('g', [[0, '#ff7a80'], [45, '#c4101f'], [100, '#4c0410']])}</defs><path d='M50 3C60 26 84 42 84 64A34 33 0 0 1 16 64C16 42 40 26 50 3Z' fill='url(#g)'/><path d='M50 30 68 54 62 76H38L32 54Z' fill='#ff5a60' fill-opacity='.6'/><path d='M50 30V3M68 54 84 62M62 76 72 88M38 76 28 88M32 54 16 62' stroke='#ffc4c4' stroke-opacity='.65' stroke-width='1.5'/>`), spark: ['rgba(255,225,225,1)', 'rgba(255,50,70,.8)'], hit: '#ff5040', text: '#ff9fae' },
  'gem-amber': { swatch: drawn(`<defs>${radial('g', [[0, '#ffd070'], [45, '#f09a1c'], [100, '#8a3204']], 45, 45)}</defs><path d='M22 24C40 8 74 10 88 32S90 78 66 86 18 84 9 62 10 34 22 24Z' fill='url(#g)'/><g fill='#3a1604' stroke='#3a1604' stroke-width='2.4' stroke-linecap='round'><ellipse cx='42' cy='54' rx='10' ry='6' transform='rotate(-24 42 54)'/><circle cx='56' cy='47' r='6'/><circle cx='66' cy='42' r='4.5'/><path fill='none' d='M54 42 48 32 42 30M60 42 60 30M48 47 38 40 32 42M52 54 54 66 50 72M58 52 66 62M44 60 40 70'/></g><ellipse cx='32' cy='28' rx='12' ry='4.5' fill='#fff' fill-opacity='.65' transform='rotate(-28 32 28)'/>`), spark: ['rgba(255,245,210,1)', 'rgba(255,160,40,.8)'], hit: '#ffa030', text: '#ffc060' },
  'gem-amethyst': { swatch: drawn(`<defs>${linear('g', [[0, '#e6b8ff'], [45, '#8434cc'], [100, '#2e0c58']])}</defs><g fill='url(#g)' stroke='#f0d8ff' stroke-opacity='.55' stroke-width='1.2'><path d='M30 88 6 56 8 36 24 40 44 82Z'/><path d='M70 88 94 54 91 34 76 39 56 82Z'/><path d='M34 90 22 28 32 8 44 22 50 88Z'/><path d='M64 90 76 30 66 12 56 24 50 88Z'/><path d='M38 94 36 30 50 3 64 30 62 94Z'/></g><path d='M50 3 54 34 52 94 62 94 64 30Z' fill='#3c1070' fill-opacity='.55'/>`), spark: ['rgba(245,230,255,1)', 'rgba(170,80,255,.8)'], hit: '#c050ff', text: '#d3a2ff' },
  'gem-ice': { swatch: drawn(`<defs>${linear('g', [[0, '#e6f8ff'], [45, '#8accea'], [100, '#3f92bc']])}${radial('h', [[0, '#ff8a86'], [45, '#dc1c34'], [100, '#8c0a20']])}</defs><path d='M22 8 80 6 93 20 94 78 80 93 20 94 6 80 7 22Z' fill='url(#g)' stroke='#f4fcff' stroke-width='2.5' stroke-linejoin='round'/><path d='M24 24 76 23 78 76 23 77Z' fill='#2f86b4' fill-opacity='.55' stroke='#dff6ff' stroke-opacity='.7' stroke-width='1.5'/><path d='M22 8 24 24 7 22M80 6 76 23 93 20M94 78 78 76 80 93M20 94 23 77 6 80' fill='none' stroke='#f4fcff' stroke-width='1.6'/><path d='M50 74C36 62 29 53 29 43 29 30 44 28 50 39 56 28 71 30 71 43 71 53 64 62 50 74Z' fill='url(#h)' stroke='#5c0616' stroke-width='1.5'/>`), spark: ['rgba(255,255,255,1)', 'rgba(110,210,255,.8)'], hit: '#60c8ff', text: '#a8e8ff' },
  'gem-ember': { swatch: drawn(`<defs>${radial('g', [[0, '#5a4a44'], [60, '#2a201d'], [100, '#120a08']])}</defs><path d='M28 12 62 6 90 30 94 62 70 90 32 92 7 66 9 34Z' fill='url(#g)'/><path d='M28 12 40 34 9 34M40 34 62 28 62 6M62 28 74 48 94 62M74 48 90 30M74 48 56 66 70 90M56 66 32 60 40 34M32 60 7 66M32 60 32 92' fill='none' stroke='#ff6a14' stroke-width='4.5' stroke-linejoin='round'/><path d='M40 34 62 28 74 48 56 66 32 60Z' fill='none' stroke='#ffd070' stroke-width='1.5'/>`), spark: ['rgba(255,240,190,1)', 'rgba(255,100,20,.85)'], hit: '#ff7a20', halo: ['rgba(255,120,30,.75)', 'rgba(230,60,5,.34)'], text: '#ff9a50' },
  'gem-moon': { swatch: drawn(`<defs>${radial('g', [[0, '#a8b8e6'], [60, '#7486be'], [100, '#3c4878']])}</defs><circle cx='50' cy='50' r='43' fill='#8c8a84'/><g fill='#dcd8ce'>${Array.from({ length: 12 }, (_, i) => `<circle cx='${(50 + 43 * Math.cos((i * Math.PI) / 6)).toFixed(1)}' cy='${(50 + 43 * Math.sin((i * Math.PI) / 6)).toFixed(1)}' r='5.5'/>`).join('')}</g><circle cx='50' cy='50' r='36' fill='url(#g)'/><path d='M60 20A32 32 0 1 0 78 66A27 27 0 1 1 60 20Z' fill='#f6faff'/>`), spark: ['rgba(255,255,255,1)', 'rgba(150,180,255,.8)'], hit: '#a8c0ff', text: '#dbe6ff' },
};
