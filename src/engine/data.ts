// Static game data: dice layouts and rune powers.

export type FaceKind = 'axe' | 'arrow' | 'helm' | 'shield' | 'hand';
export interface Face {
  kind: FaceKind;
  gold: boolean;
}

const f = (kind: FaceKind, gold = false): Face => ({ kind, gold });

/**
 * Six bone dice. Each has two axes, an arrow, a helm, a shield and a hand;
 * the gilded (bordered) faces differ per die and grant one token when resolved.
 * Face order maps to cube sides: front, back, right, left, top, bottom.
 */
export const DICE: Face[][] = [
  [f('arrow', true), f('hand', true), f('axe'), f('shield'), f('axe'), f('helm')],
  [f('arrow'), f('helm'), f('axe'), f('shield', true), f('axe'), f('hand', true)],
  [f('hand'), f('shield'), f('axe'), f('arrow', true), f('axe'), f('helm', true)],
  [f('hand', true), f('axe'), f('arrow'), f('shield'), f('axe'), f('helm', true)],
  [f('hand'), f('arrow', true), f('axe'), f('shield', true), f('axe'), f('helm')],
  [f('hand'), f('helm', true), f('axe'), f('shield', true), f('axe'), f('arrow')],
];

export const MAX_HP = 15;
export const ROLLS_PER_ROUND = 3;
export const POWERS_PER_PLAYER = 3;
/** Powers with priority up to this value are paid and applied before combat. */
export const PRE_COMBAT_MAX_PRIORITY = 5;
/** Long games escalate: from this round on every axe and arrow attack gets extra hits. */
export const SURGE_FROM_ROUND = 10;
/** The extra hits grow by one every this many rounds. */
export const SURGE_EVERY = 5;

export type PowerId =
  | 'thunder'
  | 'plenty'
  | 'skald'
  | 'offering'
  | 'trick'
  | 'watch'
  | 'thief'
  | 'wisdom'
  | 'might'
  | 'doom'
  | 'fury'
  | 'grip'
  | 'vengeance'
  | 'bloodpledge'
  | 'hunt'
  | 'unbroken'
  | 'apple'
  | 'aim';

/** Rune numbers and look. Names and texts live in the i18n dictionaries (src/i18n), keyed by id. */
export interface PowerDef {
  id: PowerId;
  /** Elder Futhark glyph used as the power's emblem. */
  rune: string;
  priority: number;
  costs: [number, number, number];
  values: [number, number, number];
  /** The player chooses how much health to sacrifice. */
  sacrifice?: boolean;
  hue: number;
}

const P = (d: PowerDef) => d;

export const POWERS: Record<PowerId, PowerDef> = {
  trick: P({ id: 'trick', rune: 'ᛚ', priority: 2, costs: [3, 7, 10], values: [1, 2, 3], hue: 140 }),
  thief: P({ id: 'thief', rune: 'ᛈ', priority: 1, costs: [2, 3, 6], values: [1, 2, 3], hue: 200 }),
  vengeance: P({ id: 'vengeance', rune: 'ᚹ', priority: 1, costs: [5, 8, 11], values: [1, 2, 3], hue: 320 }),
  doom: P({ id: 'doom', rune: 'ᛋ', priority: 3, costs: [3, 4, 6], values: [2, 3, 4], hue: 260 }),
  bloodpledge: P({ id: 'bloodpledge', rune: 'ᛏ', priority: 3, costs: [0, 1, 2], values: [7, 10, 13], sacrifice: true, hue: 0 }),
  plenty: P({ id: 'plenty', rune: 'ᛃ', priority: 4, costs: [6, 9, 10], values: [2, 3, 4], hue: 95 }),
  skald: P({ id: 'skald', rune: 'ᛒ', priority: 4, costs: [1, 3, 4], values: [3, 4, 5], hue: 45 }),
  watch: P({ id: 'watch', rune: 'ᚺ', priority: 4, costs: [6, 9, 11], values: [1, 2, 4], hue: 190 }),
  wisdom: P({ id: 'wisdom', rune: 'ᛗ', priority: 4, costs: [1, 3, 5], values: [1, 2, 3], hue: 170 }),
  might: P({ id: 'might', rune: 'ᚢ', priority: 4, costs: [3, 6, 8], values: [2, 4, 6], hue: 25 }),
  fury: P({ id: 'fury', rune: 'ᚱ', priority: 4, costs: [6, 10, 15], values: [1.5, 2, 3], hue: 5 }),
  grip: P({ id: 'grip', rune: 'ᚾ', priority: 4, costs: [4, 8, 12], values: [1, 2, 3], hue: 280 }),
  hunt: P({ id: 'hunt', rune: 'ᛁ', priority: 4, costs: [6, 10, 14], values: [1, 2, 3], hue: 210 }),
  unbroken: P({ id: 'unbroken', rune: 'ᛉ', priority: 4, costs: [3, 6, 8], values: [1, 2, 3], hue: 55 }),
  aim: P({ id: 'aim', rune: 'ᛇ', priority: 4, costs: [1, 2, 3], values: [2, 3, 4], hue: 120 }),
  thunder: P({ id: 'thunder', rune: 'ᚦ', priority: 6, costs: [7, 10, 12], values: [2, 4, 7], hue: 48 }),
  apple: P({ id: 'apple', rune: 'ᛞ', priority: 7, costs: [7, 9, 11], values: [2, 4, 7], hue: 105 }),
  offering: P({ id: 'offering', rune: 'ᛟ', priority: 7, costs: [0, 1, 2], values: [4, 6, 7], sacrifice: true, hue: 350 }),
};

export const POWER_IDS = Object.keys(POWERS) as PowerId[];

export const isPreCombat = (id: PowerId) => POWERS[id].priority <= PRE_COMBAT_MAX_PRIORITY;
