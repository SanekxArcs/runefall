// Dice bowls as plain data (no three.js here, so menus can read it without loading the 3D code).
// Shapes and materials are in ./bowls. Every bowl has the same inside: only the look differs.

export type BowlId = 'bowl-ash' | 'bowl-clay' | 'bowl-bronze' | 'bowl-shield' | 'bowl-bone' | 'bowl-ember' | 'bowl-rune' | 'bowl-serpent';

export interface BowlLook {
  /**
   * Main colour of the inside, what the dice are seen against. Always a middle tone: pale dice
   * (bone, pearl) and dark ones (iron, obsidian) both have to stand out from it.
   */
  inside: [number, number, number];
  /** CSS background of the round preview in the settings (seen from above). */
  swatch: string;
}

/** A round preview: the inside, a thin shadow, then the rim's own ornament. */
const top = (inside: string, rim: string) => `radial-gradient(circle,${inside} 0 48%,#1a100a 53%,#0000 56%),${rim}`;

export const BOWL_LOOKS: Record<BowlId, BowlLook> = {
  'bowl-ash': {
    inside: [142, 97, 61],
    swatch: top('#8e613d', 'repeating-conic-gradient(#d6a052 0 8deg,#6e4a1f 8deg 15deg)'),
  },
  'bowl-clay': {
    inside: [96, 124, 100],
    swatch: top('#607c64', 'radial-gradient(circle,#a8603c 0 60%,#232a30 63% 80%,#4a5a62 83%,#1a1f24 88%)'),
  },
  'bowl-bronze': {
    inside: [112, 122, 98],
    swatch: top('#707a62', 'repeating-conic-gradient(#f0c070 0 7deg,#a8692c 7deg 22.5deg)'),
  },
  'bowl-shield': {
    inside: [98, 120, 128],
    swatch: top('#627880', 'radial-gradient(circle,#0000 0 86%,#4a4d50 88%),repeating-conic-gradient(#8e2a20 0 45deg,#d8c8a0 45deg 90deg)'),
  },
  'bowl-bone': {
    inside: [150, 100, 78],
    swatch: top('#96644e', 'repeating-conic-gradient(from -11deg,#5a4630 0 3deg,#efe4c8 6deg 17deg,#5a4630 22.5deg)'),
  },
  'bowl-ember': {
    inside: [126, 112, 103],
    swatch: top('#7e7067', 'repeating-conic-gradient(from 9deg,#2a2624 0 26deg,#ff8a2a 28deg 30deg,#2a2624 32deg 45deg)'),
  },
  'bowl-rune': {
    inside: [124, 124, 124],
    swatch: top('#7c7c7c', 'repeating-conic-gradient(#8a8c8e 0 12deg,#a03a28 13deg 17deg,#8a8c8e 18deg 30deg)'),
  },
  'bowl-serpent': {
    inside: [112, 126, 142],
    swatch: top('#707e8e', 'repeating-conic-gradient(#0000 0 9deg,#0b1424 10deg 12deg),conic-gradient(#3dffa0,#35b8ff,#9a5cff,#35b8ff,#3dffa0)'),
  },
};
