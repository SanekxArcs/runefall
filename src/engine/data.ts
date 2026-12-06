// Static game data: dice layouts and rune powers.

export type FaceKind = 'axe' | 'arrow' | 'helm' | 'shield' | 'hand';
export interface Face {
  kind: FaceKind;
  gold: boolean;
}

const f = (kind: FaceKind, gold = false): Face => ({ kind, gold });

/**
 * Six bone dice. Every die has an axe, an arrow, a helm, a shield and a hand,
 * plus one extra face that differs per die. Two faces on each die are gilded:
 * a gilded face grants one rune token when it is resolved.
 * Face order maps to cube sides: front, back, right, left, top, bottom.
 */
export const DICE: Face[][] = [
  [f('axe', true), f('arrow'), f('helm'), f('shield', true), f('hand'), f('axe')],
  [f('axe'), f('arrow', true), f('helm'), f('shield'), f('hand', true), f('axe')],
  [f('axe'), f('arrow'), f('helm', true), f('shield'), f('hand'), f('arrow', true)],
  [f('axe', true), f('arrow'), f('helm'), f('shield'), f('hand', true), f('arrow')],
  [f('axe'), f('arrow', true), f('helm'), f('shield', true), f('hand'), f('helm')],
  [f('axe'), f('arrow'), f('helm', true), f('shield'), f('hand', true), f('shield')],
];

export const MAX_HP = 15;
export const ROLLS_PER_ROUND = 3;
export const POWERS_PER_PLAYER = 3;

export type PowerId =
  | 'shatter'
  | 'serpent'
  | 'ironoath'
  | 'berserk'
  | 'volley'
  | 'frostward'
  | 'thunder'
  | 'mead'
  | 'laststand'
  | 'tithe';

export interface PowerDef {
  id: PowerId;
  name: string;
  /** Short title shown under the name. */
  epithet: string;
  /** Elder Futhark glyph used as the power's emblem. */
  rune: string;
  timing: 'pre' | 'post';
  /** Lower resolves first within the same timing. */
  priority: number;
  costs: [number, number, number];
  values: [number, number, number];
  describe: (v: number | string) => string;
  hue: number;
}

export const POWERS: Record<PowerId, PowerDef> = {
  shatter: {
    id: 'shatter',
    name: 'Руна Руйнації',
    epithet: 'Розколи кістки',
    rune: 'ᚺ',
    timing: 'pre',
    priority: 0,
    costs: [4, 7, 10],
    values: [1, 2, 3],
    describe: (v) => `Перед боєм розколює ${v} атакувальн${Number(v)===1?'ий кубик':'і кубики'} суперника (спершу сокири, потім стріли).`,
    hue: 280,
  },
  serpent: {
    id: 'serpent',
    name: 'Крадіжка Змія',
    epithet: 'Кільця жадоби',
    rune: 'ᛊ',
    timing: 'pre',
    priority: 1,
    costs: [2, 4, 6],
    values: [2, 4, 6],
    describe: (v) => `Перед боєм краде до ${v} жетонів у суперника.`,
    hue: 140,
  },
  ironoath: {
    id: 'ironoath',
    name: 'Залізна Клятва',
    epithet: 'Стіна роду',
    rune: 'ᛇ',
    timing: 'pre',
    priority: 2,
    costs: [3, 5, 8],
    values: [1, 2, 3],
    describe: (v) => `+${v} шолом і +${v} щит у цьому раунді.`,
    hue: 210,
  },
  berserk: {
    id: 'berserk',
    name: 'Кров Берсерка',
    epithet: 'Червоний туман',
    rune: 'ᚢ',
    timing: 'pre',
    priority: 2,
    costs: [4, 6, 9],
    values: [2, 3, 5],
    describe: (v) => `+${v} сокир у цьому раунді.`,
    hue: 5,
  },
  volley: {
    id: 'volley',
    name: 'Залп Мисливця',
    epithet: 'Крізь щілини',
    rune: 'ᛏ',
    timing: 'pre',
    priority: 2,
    costs: [3, 5, 7],
    values: [2, 4, 6],
    describe: (v) => `До ${v} твоїх стріл ігнорують щити суперника.`,
    hue: 95,
  },
  frostward: {
    id: 'frostward',
    name: 'Крижаний Оберіг',
    epithet: 'Шкіра з льоду',
    rune: 'ᛁ',
    timing: 'pre',
    priority: 2,
    costs: [4, 6, 9],
    values: [2, 4, 6],
    describe: (v) => `Поглинає перші ${v} шкоди, яку ти отримаєш у цьому раунді.`,
    hue: 190,
  },
  thunder: {
    id: 'thunder',
    name: 'Знак Грому',
    epithet: 'Небесний вогонь',
    rune: 'ᚦ',
    timing: 'post',
    priority: 1,
    costs: [4, 7, 11],
    values: [2, 4, 7],
    describe: (v) => `Після бою б'є суперника на ${v} шкоди.`,
    hue: 45,
  },
  mead: {
    id: 'mead',
    name: 'Мед Зцілення',
    epithet: 'Золотий напій',
    rune: 'ᛒ',
    timing: 'post',
    priority: 2,
    costs: [3, 6, 9],
    values: [2, 4, 6],
    describe: (v) => `Після бою відновлює ${v} здоров'я.`,
    hue: 30,
  },
  laststand: {
    id: 'laststand',
    name: 'Останній Рубіж',
    epithet: 'Кров за кров',
    rune: 'ᛉ',
    timing: 'post',
    priority: 0,
    costs: [3, 5, 8],
    values: [3, 5, 8],
    describe: (v) => `Після бою повертає суперникові шкоду, яку ти отримав у цьому раунді (до ${v}).`,
    hue: 345,
  },
  tithe: {
    id: 'tithe',
    name: 'Десятина Ворона',
    epithet: 'Блиск повертається',
    rune: 'ᚠ',
    timing: 'post',
    priority: 3,
    costs: [1, 2, 3],
    values: [1, 2, 3],
    describe: (v) => `Після бою +${v} жетон(и) за кожну твою золоту грань.`,
    hue: 50,
  },
};

export const POWER_IDS = Object.keys(POWERS) as PowerId[];

export const FACE_LABEL: Record<FaceKind, string> = {
  axe: 'Сокира: удар зблизька, блокує шолом',
  arrow: 'Стріла: удар здалеку, блокує щит',
  helm: 'Шолом: блокує одну сокиру',
  shield: 'Щит: блокує одну стрілу',
  hand: 'Рука: краде один жетон',
};
