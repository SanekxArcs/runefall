import { drawn, linear } from './swatch';

// Rune stones (the three powers on the table) as plain data: no three.js here, so menus can read
// it without loading the 3D code. Shapes and materials are in ./stones.

export type StoneId = 'stone-slate' | 'stone-birch' | 'stone-iron' | 'stone-ice' | 'stone-ember' | 'stone-bone' | 'stone-gold';

export interface StoneLook {
  /** CSS background of the preview in the settings. */
  swatch: string;
  /** Main colour of the face, and of the dark bed the rune lies in (burnt, cut or inlaid). */
  face: [number, number, number];
  bed: [number, number, number];
}

/** The same rune on every preview, in its dark bed. */
const rune = (color: string, bed: string) =>
  [[bed, 13], [color, 6]].map(([c, w]) => `<path d='M42 74V30M42 40 60 48 42 60' fill='none' stroke='${c}' stroke-width='${w}' stroke-linejoin='round' stroke-linecap='round'/>`).join('');

export const STONE_LOOKS: Record<StoneId, StoneLook> = {
  'stone-slate': { swatch: drawn(`<defs>${linear('g', [[0, '#767d88'], [55, '#4b5059'], [100, '#2c3036']])}</defs><path d='M19 97V34C20 16 34 4 50 3S80 16 81 34V97Z' fill='url(#g)'/>${rune('#ffd86a', '#22252b')}`), face: [74, 80, 90], bed: [24, 25, 30] },
  'stone-birch': { swatch: drawn(`<defs>${linear('g', [[0, '#faf2e0'], [55, '#e2d4b8'], [100, '#a88a62']])}</defs><path d='M17 6 28 3 38 7 50 3 62 6 72 2 84 6 80 50 84 95 72 98 60 94 48 98 36 94 27 98 16 95 20 50Z' fill='url(#g)'/><path d='M22 18H36M66 12H78M24 40H30M70 34H79M21 62H29M72 66H80M24 84H42M60 88H76' stroke='#4a3626' stroke-width='2.2'/><path d='M26 10 34 15M74 10 66 15M26 91 34 86M74 91 66 86' stroke='#b82a1e' stroke-width='3.5' stroke-linecap='round'/>${rune('#ffd24a', '#2c160a')}`), face: [214, 204, 184], bed: [38, 20, 12] },
  'stone-iron': { swatch: drawn(`<defs>${linear('g', [[0, '#5c626e'], [55, '#3a3e48'], [100, '#22252c']])}${linear('b', [[0, '#f0f3f8'], [100, '#9aa2ae']])}</defs><path d='M11 20Q50-12 89 20Q76 28 76 42V58Q76 72 89 80Q50 112 11 80Q24 72 24 58V42Q24 28 11 20Z' fill='url(#b)'/><path d='M19 24Q50 4 81 24Q74 31 74 42V58Q74 69 81 76Q50 96 19 76Q26 69 26 58V42Q26 31 19 24Z' fill='url(#g)'/><path d='M25 27Q50 11 75 27M25 73Q50 89 75 73M31 34V66M69 34V66' fill='none' stroke='#e6e8ea' stroke-width='2'/><g fill='none' stroke='#aab1bc' stroke-width='2.6'>${[31, 43, 55, 67].map((y) => `<ellipse cx='16' cy='${y + 1}' rx='4' ry='6'/><ellipse cx='84' cy='${y + 1}' rx='4' ry='6'/>`).join('')}</g>${rune('#ffd24a', '#0e0d0f')}`), face: [48, 52, 62], bed: [14, 13, 15] },
  'stone-ice': { swatch: drawn(`<defs>${linear('g', [[0, '#d8f4ff'], [45, '#4a9cc4'], [100, '#a4dcf0']])}</defs><path d='M18 20 26 6 34 19 42 4 50 17 58 2 66 18 75 6 82 20 84 52 80 90 66 98 50 92 34 97 20 90 16 54Z' fill='url(#g)'/><path d='M18 20 34 34 26 60 20 90M82 20 68 36 84 52M26 60 16 54M68 88 74 66 84 60' fill='none' stroke='#fff' stroke-opacity='.85' stroke-width='1.8'/>${rune('#ffd24a', '#08263e')}`), face: [104, 168, 204], bed: [6, 30, 54] },
  'stone-ember': { swatch: drawn(`<defs>${linear('g', [[0, '#52443e'], [55, '#2c2320'], [100, '#140c0a']])}</defs><path d='M22 8 50 3 80 9 84 50 79 92 50 98 20 92 16 48Z' fill='#ff6a14'/><path d='M36 6 50 4 66 6 82 28 83 50 81 70 66 95 50 97 36 95 18 70 17 48 19 28Z' fill='url(#g)'/><path d='M22 9 31 7 19 22ZM78 10 70 8 81 23ZM20 91 30 94 18 76ZM79 91 70 94 81 76Z' fill='#2c2320'/><path d='M19 40 28 46 24 58M82 44 74 52 78 64M40 96 44 86' stroke='#ff5a14' stroke-width='2.2' fill='none'/>${rune('#ffd24a', '#0c0706')}`), face: [40, 34, 31], bed: [10, 7, 7] },
  'stone-bone': { swatch: drawn(`<defs>${linear('g', [[0, '#fbf2da'], [55, '#e6d4aa'], [100, '#a88c58']])}</defs><path d='M22 98 18 92 20 40 14 34 13 27 21 26 13 21C14 6 36 2 40 18 44 27 56 27 60 18 64 2 86 6 87 21L79 26 87 27 86 34 80 40 82 92 78 98Z' fill='url(#g)'/><g fill='none' stroke='#4a2c18' stroke-width='1.8'><circle cx='27' cy='16' r='3.5'/><circle cx='73' cy='16' r='3.5'/><path d='M30 36V90H70V36'/></g><path d='M25 42V90M75 42V90' stroke='#4a2c18' stroke-width='4' stroke-dasharray='1.5 5' stroke-linecap='round'/>${rune('#ffd24a', '#2e180c')}`), face: [222, 204, 166], bed: [40, 22, 12] },
  'stone-gold': { swatch: drawn(`<defs>${linear('g', [[0, '#fff0a0'], [50, '#d2922a'], [100, '#70460c']])}</defs><path d='M17 97V26C18 10 32 3 50 3S82 10 83 26V97Z' fill='url(#g)'/><path d='M28 86V32C29 20 38 15 50 15S71 20 72 32V86Z' fill='#121a3a' stroke='#ffe79a' stroke-width='2.5' stroke-dasharray='2.5 1.5'/><g fill='#c8102a'><circle cx='50' cy='9' r='3.4'/><circle cx='23' cy='91' r='3'/><circle cx='77' cy='91' r='3'/></g>${rune('#ffd24a', '#070814')}`), face: [18, 24, 50], bed: [7, 8, 20] },
};

/** Colours of a rune on a stone, by the hue of its power: what is painted and what shines out of it. */
export function runeInk(_id: StoneId, hue: number) {
  return {
    core: `hsl(${hue} 86% 55%)`,
    lip: `hsl(${hue} 55% 30%)`,
    light: { halo: `hsl(${hue} 90% 45%)`, core: `hsl(${hue} 95% 51%)` },
  };
}
