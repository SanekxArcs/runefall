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

export interface PowerDef {
  id: PowerId;
  name: string;
  /** Elder Futhark glyph used as the power's emblem. */
  rune: string;
  priority: number;
  costs: [number, number, number];
  values: [number, number, number];
  /** What the power does, in general. */
  text: string;
  /** Short effect per level. */
  level: (v: number) => string;
  /** The player chooses how much health to sacrifice. */
  sacrifice?: boolean;
  hue: number;
}

const P = (d: PowerDef) => d;

export const POWERS: Record<PowerId, PowerDef> = {
  trick: P({
    id: 'trick', name: 'Підступ', rune: 'ᛚ', priority: 2, costs: [4, 8, 12], values: [1, 2, 3],
    text: 'Блокує кубики суперника на цей раунд (спершу сокири, потім стріли і руки)',
    level: (v) => `${v} ${v === 1 ? 'кубик' : 'кубики'}`, hue: 140,
  }),
  thief: P({
    id: 'thief', name: 'Крадій Рун', rune: 'ᚦ', priority: 1, costs: [1, 3, 5], values: [1, 2, 3],
    text: 'Знижує рівень руни, яку суперник закликав цього раунду',
    level: (v) => `-${v} ${v === 1 ? 'рівень' : 'рівні'}`, hue: 200,
  }),
  vengeance: P({
    id: 'vengeance', name: 'Клятва Помсти', rune: 'ᚹ', priority: 1, costs: [4, 7, 10], values: [1, 2, 3],
    text: 'Кожен жетон, який суперник витратить на руну, лікує тебе',
    level: (v) => `+${v} ♥ за жетон`, hue: 320,
  }),
  doom: P({
    id: 'doom', name: 'Вирок Долі', rune: 'ᛋ', priority: 3, costs: [2, 4, 6], values: [2, 3, 4],
    text: 'Знищує жетони суперника за кожну твою стрілу',
    level: (v) => `-${v} за стрілу`, hue: 260,
  }),
  bloodpledge: P({
    id: 'bloodpledge', name: 'Застава Крові', rune: 'ᛏ', priority: 3, costs: [0, 1, 2], values: [6, 8, 10],
    text: 'Жертвуєш здоровʼя, щоб знищити жетони суперника',
    level: (v) => `-${v} за ♥`, sacrifice: true, hue: 0,
  }),
  plenty: P({
    id: 'plenty', name: 'Дар Достатку', rune: 'ᛃ', priority: 4, costs: [6, 9, 12], values: [2, 3, 4],
    text: 'Додає до грані, якої в тебе найбільше',
    level: (v) => `+${v}`, hue: 95,
  }),
  skald: P({
    id: 'skald', name: 'Пісня Скальда', rune: 'ᛒ', priority: 4, costs: [1, 3, 5], values: [3, 4, 5],
    text: 'Жетони за кожну руку на твоїх кубиках',
    level: (v) => `+${v} за руку`, hue: 45,
  }),
  watch: P({
    id: 'watch', name: 'Пильна Варта', rune: 'ᚺ', priority: 4, costs: [6, 9, 12], values: [1, 2, 3],
    text: 'Лікує за кожну атаку, яку ти заблокуєш',
    level: (v) => `+${v} ♥ за блок`, hue: 190,
  }),
  wisdom: P({
    id: 'wisdom', name: 'Мудрість Джерела', rune: 'ᛗ', priority: 4, costs: [1, 3, 5], values: [1, 2, 3],
    text: 'Жетони за кожну шкоду, яку ти отримаєш',
    level: (v) => `+${v} за шкоду`, hue: 170,
  }),
  might: P({
    id: 'might', name: 'Тиха Сила', rune: 'ᚢ', priority: 4, costs: [3, 6, 9], values: [2, 4, 6],
    text: 'Знімає шоломи суперника',
    level: (v) => `-${v} шоломи`, hue: 25,
  }),
  fury: P({
    id: 'fury', name: 'Лють Валькірії', rune: 'ᚱ', priority: 4, costs: [7, 11, 16], values: [1.5, 2, 3],
    text: 'Множить твої сокири (з округленням угору)',
    level: (v) => `сокири ×${String(v).replace('.', ',')}`, hue: 5,
  }),
  grip: P({
    id: 'grip', name: 'Хватка Мороку', rune: 'ᚾ', priority: 4, costs: [5, 9, 13], values: [1, 2, 3],
    text: 'Кожна шкода від твоїх сокир лікує тебе',
    level: (v) => `+${v} ♥ за удар`, hue: 280,
  }),
  hunt: P({
    id: 'hunt', name: 'Зимове Полювання', rune: 'ᛁ', priority: 4, costs: [7, 11, 15], values: [1, 2, 3],
    text: 'Кожна твоя стріла влучає кілька разів',
    level: (v) => `+${v} за стрілу`, hue: 210,
  }),
  unbroken: P({
    id: 'unbroken', name: 'Незламність', rune: 'ᛉ', priority: 4, costs: [4, 7, 10], values: [1, 2, 3],
    text: 'Кожен твій шолом і щит блокує більше',
    level: (v) => `+${v} за кубик`, hue: 55,
  }),
  aim: P({
    id: 'aim', name: 'Влучність', rune: 'ᛇ', priority: 4, costs: [1, 2, 3], values: [2, 3, 4],
    text: 'Твої стріли ігнорують щити суперника',
    level: (v) => `${v} стріли`, hue: 120,
  }),
  thunder: P({
    id: 'thunder', name: 'Громовий Удар', rune: 'ᚦ', priority: 6, costs: [6, 10, 14], values: [2, 4, 6],
    text: 'Після бою бʼє суперника',
    level: (v) => `${v} шкоди`, hue: 48,
  }),
  apple: P({
    id: 'apple', name: 'Молодильне Яблуко', rune: 'ᛁ', priority: 7, costs: [6, 9, 12], values: [2, 4, 6],
    text: 'Після бою лікує тебе',
    level: (v) => `+${v} ♥`, hue: 105,
  }),
  offering: P({
    id: 'offering', name: 'Кривава Жертва', rune: 'ᛟ', priority: 7, costs: [0, 1, 2], values: [4, 6, 8],
    text: 'Після бою жертвуєш здоровʼя і отримуєш жетони',
    level: (v) => `+${v} за ♥`, sacrifice: true, hue: 350,
  }),
};

export const POWER_IDS = Object.keys(POWERS) as PowerId[];

export const isPreCombat = (id: PowerId) => POWERS[id].priority <= PRE_COMBAT_MAX_PRIORITY;
