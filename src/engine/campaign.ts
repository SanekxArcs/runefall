// Single-player campaign: the Saga ladder of fixed foes, then endless Trials against generated ones.
// Pure data and progress logic; the screen lives in ui/Campaign.tsx.
import { MAX_HP, POWERS_PER_PLAYER, PowerId } from './data';
import { BotProfile, scaledProfile, seeded } from './bot';
import type { Rng } from './engine';

export interface Foe {
  id: string;
  /** 'saga' foes have a place on the ladder; 'trial' foes are generated from a seed. */
  kind: 'saga' | 'trial';
  /** Place on the ladder, or the streak a trial foe was made for. */
  index: number;
  name: string;
  title: string;
  blurb: string;
  runes: PowerId[];
  profile: BotProfile;
  /** Starting health: [player, foe]. */
  hp: [number, number];
  reward: string;
  /** 0 = easy, 1 = normal, 2 = hard (and a bit beyond). */
  strength: number;
}

interface SagaDef {
  id: string;
  name: string;
  title: string;
  blurb: string;
  runes: [PowerId, PowerId, PowerId];
  strength: number;
  hp: [number, number];
  reward: string;
}

const SAGA_DEFS: SagaDef[] = [
  {
    id: 'gunnvald', name: 'Гуннвальд Сіть', title: 'Рибалка з фіорду', strength: 0, hp: [15, 10],
    runes: ['aim', 'apple', 'plenty'],
    blurb: 'Каже, що кістки кидав ще на батьковому човні, але частіше кидає їх у воду.',
    reward: 'Гачок з китової кістки',
  },
  {
    id: 'solvi', name: 'Сольві Прядка', title: 'Пряля з долини', strength: 0.25, hp: [15, 11],
    runes: ['wisdom', 'watch', 'apple'],
    blurb: 'Пряде нитки долі для сусідів і терпляче чекає, поки ти помилишся.',
    reward: 'Веретено з ясена',
  },
  {
    id: 'eyolf', name: 'Еййольф Ведмежа Шкура', title: 'Берсерк з лісу', strength: 0.45, hp: [15, 12],
    runes: ['fury', 'grip', 'might'],
    blurb: 'Рветься в бій раніше, ніж упадуть кістки, і рідко думає про захист.',
    reward: 'Кіготь печерного ведмедя',
  },
  {
    id: 'ragna', name: 'Рагна Дубовий Щит', title: 'Щитова діва', strength: 0.65, hp: [15, 13],
    runes: ['unbroken', 'watch', 'thunder'],
    blurb: 'Її стіна щитів не прогиналась ні перед бурею, ні перед ярлом.',
    reward: 'Умбон з її щита',
  },
  {
    id: 'hallvard', name: 'Гальвард Медоуст', title: 'Скальд з медової зали', strength: 0.85, hp: [15, 14],
    runes: ['skald', 'wisdom', 'thunder'],
    blurb: 'Кожну твою поразку він уже склав у вісу і співатиме її до весни.',
    reward: 'Струна з його арфи',
  },
  {
    id: 'viglaf', name: 'Віглаф Лисячий Сміх', title: 'Ошуканець з торжища', strength: 1, hp: [15, 15],
    runes: ['trick', 'thief', 'doom'],
    blurb: 'Продає фальшиві амулети і краде руни просто з-під пальців.',
    reward: 'Мідний амулет (майже справжній)',
  },
  {
    id: 'ingvild', name: 'Інгвільд Сніжна Тятива', title: 'Мисливиця з перевалу', strength: 1.2, hp: [15, 15],
    runes: ['hunt', 'aim', 'apple'],
    blurb: 'Взимку вона влучає в білку за сто кроків, а ти більший за білку.',
    reward: 'Оперення з совиного пера',
  },
  {
    id: 'sveinn', name: 'Свейн Червона Долоня', title: 'Жрець кривавих обітниць', strength: 1.4, hp: [15, 15],
    runes: ['offering', 'bloodpledge', 'thunder'],
    blurb: 'Платить власною кровʼю за кожен жетон і не шкодує про жодну краплю.',
    reward: 'Чаша з чорного рогу',
  },
  {
    id: 'ulfrik', name: 'Ульфрік Вовчий Зуб', title: 'Ватажок вовчої зграї', strength: 1.6, hp: [15, 15],
    runes: ['fury', 'hunt', 'thief'],
    blurb: 'Його зграя полює разом: сокири спереду, стріли з боків.',
    reward: 'Намисто з вовчих іклів',
  },
  {
    id: 'groa', name: 'Гроа Туманна', title: 'Віщунка з болота', strength: 1.8, hp: [15, 15],
    runes: ['doom', 'trick', 'wisdom'],
    blurb: 'Бачить, які руни ти покличеш, ще до того, як ти сам вирішиш.',
    reward: 'Камінь з діркою, крізь який видно долю',
  },
  {
    id: 'harek', name: 'Гарек Залізна Брова', title: 'Ярл прибережних земель', strength: 2, hp: [14, 15],
    runes: ['might', 'fury', 'apple'],
    blurb: 'Тримає узбережжя тридцять зим і не програв жодного двобою на своїй землі.',
    reward: 'Срібна гривна ярла',
  },
  {
    id: 'sigrun', name: 'Сігрун Буревісниця', title: 'Капітанка драккара', strength: 2.2, hp: [14, 15],
    runes: ['thunder', 'plenty', 'watch'],
    blurb: 'Веде свій корабель крізь шторм і кличе блискавку, коли їй нудно.',
    reward: 'Флюгер з її драккара',
  },
  {
    id: 'hrimgar', name: 'Грімгар Попелобородий', title: 'Володар Крижаного Трону', strength: 2.5, hp: [13, 15],
    runes: ['thunder', 'fury', 'thief'],
    blurb: 'Останній на шляху саги: його кістки вирізані з льоду, що не тане.',
    reward: 'Корона з вічного льоду: ти завершив Сагу',
  },
];

export const SAGA: Foe[] = SAGA_DEFS.map((d, index) => ({
  ...d,
  kind: 'saga',
  index,
  runes: [...d.runes],
  profile: scaledProfile(d.strength, [...d.runes]),
}));

// ---------- Trials: endless generated foes ----------

const FIRST = [
  'Асгейр', 'Бйорна', 'Вальдіс', 'Гаук', 'Даґмар', 'Ейрік', 'Ейя', 'Йорунн', 'Кнут', 'Ліва', 'Мод', 'Нарві',
  'Одд', 'Ранвейг', 'Сіґвальд', 'Сунна', 'Торід', 'Торольф', 'Тюрі', 'Ульва', 'Фрейдіс', 'Халльбйорн', 'Хельга', 'Ярні',
];
const EPITHET = [
  'Кам’яна Рука', 'Сивий Крук', 'Тихий Крок', 'Лосиний Ріг', 'Солона Борода', 'Вогняне Око', 'Ясеневий Спис',
  'Нічна Сова', 'Кривий Ніж', 'Срібний Пояс', 'Мерзла Щока', 'Білий Вовк', 'Довга Тінь', 'Залізний Зуб',
  'Морська Піна', 'Гірський Козел', 'Золота Коса', 'Чорний Дрізд', 'Короткий Меч', 'Терплячий',
];

interface Theme {
  title: string;
  pool: PowerId[];
}

const THEMES: Theme[] = [
  { title: 'Берсерк', pool: ['fury', 'grip', 'might', 'thunder', 'apple'] },
  { title: 'Щитоносець', pool: ['unbroken', 'watch', 'apple', 'thunder', 'wisdom'] },
  { title: 'Скальд', pool: ['skald', 'wisdom', 'thunder', 'plenty', 'vengeance'] },
  { title: 'Ошуканець', pool: ['trick', 'thief', 'doom', 'might', 'skald'] },
  { title: 'Мисливець', pool: ['hunt', 'aim', 'doom', 'apple', 'plenty'] },
  { title: 'Жрець крові', pool: ['offering', 'bloodpledge', 'vengeance', 'thunder', 'grip'] },
  { title: 'Віщун', pool: ['doom', 'wisdom', 'trick', 'thief', 'watch'] },
  { title: 'Ярл', pool: ['thunder', 'fury', 'might', 'apple', 'thief'] },
  { title: 'Мореплавець', pool: ['plenty', 'thunder', 'hunt', 'watch', 'aim'] },
  { title: 'Знахар', pool: ['apple', 'watch', 'grip', 'wisdom', 'unbroken'] },
];
const WHERE = ['з фіорду', 'з перевалу', 'з торжища', 'з болота', 'з північних шхер', 'з крижаних полів', 'з дубового гаю', 'з чужого драккара'];
const BLURBS = [
  'Прийшов на твій вогонь, бо чув про твої перемоги.',
  'Каже, що жодного разу не програвав у кості тверезим.',
  'Мовчить, поки кидає, і посміхається, коли ти помиляєшся.',
  'Ставить на кін свій щит і твою славу.',
  'Шукає гідного суперника від самої осені.',
  'Привезла кістки з далеких земель і не показує, з чого вони.',
];

const pickOne = <T>(xs: T[], rng: Rng): T => xs[Math.floor(rng() * xs.length)];

/** Strength of a trial foe for a given streak: starts like a normal bot and climbs past hard. */
export const trialStrength = (streak: number) => Math.min(2.5, 1 + streak * 0.15);

/** A trial foe made from `seed`, scaled by the current `streak`. Same seed and streak, same foe. */
export function trialFoe(seed: number, streak: number): Foe {
  const rng = seeded(seed * 2654435761 + streak * 97 + 17);
  const theme = pickOne(THEMES, rng);
  const pool = [...theme.pool];
  const runes: PowerId[] = [];
  while (runes.length < POWERS_PER_PLAYER) runes.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  const strength = trialStrength(streak);
  const foeHp = Math.min(MAX_HP, 12 + streak);
  const playerHp = Math.max(12, MAX_HP - Math.floor(streak / 4));
  const name = `${pickOne(FIRST, rng)} ${pickOne(EPITHET, rng)}`;
  return {
    id: `trial-${seed}-${streak}`,
    kind: 'trial',
    index: streak,
    name,
    title: `${theme.title} ${pickOne(WHERE, rng)}`,
    blurb: pickOne(BLURBS, rng),
    runes,
    profile: scaledProfile(strength, [...runes]),
    hp: [playerHp, foeHp],
    reward: `Серія: ${streak + 1}`,
    strength,
  };
}

// ---------- Progress ----------

export interface CampaignProgress {
  /** Index of the furthest saga foe that can be fought. */
  unlocked: number;
  /** Wins per foe id. */
  wins: Record<string, number>;
  /** Current trial streak and the best one ever. */
  streak: number;
  bestStreak: number;
  /** Seed of the current trial run. */
  trialSeed: number;
}

export const STORAGE_KEY = 'rf-campaign';

export const freshProgress = (): CampaignProgress => ({
  unlocked: 0,
  wins: {},
  streak: 0,
  bestStreak: 0,
  trialSeed: 1 + Math.floor(Math.random() * 1e9),
});

const nonNeg = (x: unknown, d = 0) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : d);

/** Accepts anything (e.g. a stale or edited localStorage value) and returns valid progress. */
export function sanitize(raw: unknown): CampaignProgress {
  const base = freshProgress();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<CampaignProgress>;
  const wins: Record<string, number> = {};
  if (r.wins && typeof r.wins === 'object') {
    for (const [k, v] of Object.entries(r.wins)) if (typeof k === 'string' && nonNeg(v) > 0) wins[k] = nonNeg(v);
  }
  return {
    unlocked: Math.min(SAGA.length - 1, nonNeg(r.unlocked)),
    wins,
    streak: nonNeg(r.streak),
    bestStreak: nonNeg(r.bestStreak),
    trialSeed: nonNeg(r.trialSeed, base.trialSeed) || base.trialSeed,
  };
}

export function loadProgress(): CampaignProgress {
  try {
    const s = localStorage.getItem(STORAGE_KEY);
    return sanitize(s ? JSON.parse(s) : null);
  } catch {
    return freshProgress();
  }
}

export function saveProgress(p: CampaignProgress) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
  } catch {
    /* storage may be blocked: progress just lives for this visit */
  }
}

/** The whole saga is beaten once the last foe has a win. */
export const sagaDone = (p: CampaignProgress) => (p.wins[SAGA[SAGA.length - 1].id] ?? 0) > 0;

/** Trials open after the saga is done. */
export const trialsOpen = sagaDone;

/** Progress after a finished game against `foe`. Pure: returns a new object. */
export function recordResult(p: CampaignProgress, foe: Foe, won: boolean): CampaignProgress {
  const n: CampaignProgress = { ...p, wins: { ...p.wins } };
  if (foe.kind === 'saga') {
    if (won) {
      n.wins[foe.id] = (n.wins[foe.id] ?? 0) + 1;
      if (foe.index === n.unlocked) n.unlocked = Math.min(SAGA.length - 1, foe.index + 1);
    }
    return n;
  }
  // a trial counts only for the foe of the current streak (not a rematch of an older one)
  if (foe.index !== p.streak) return n;
  if (won) {
    n.streak = p.streak + 1;
    n.bestStreak = Math.max(p.bestStreak, n.streak);
  } else {
    n.streak = 0;
    n.trialSeed = (Math.imul(p.trialSeed, 48271) >>> 0) % 2147483647 || 1;
  }
  return n;
}

/** The trial foe waiting at the current streak. */
export const currentTrial = (p: CampaignProgress) => trialFoe(p.trialSeed, p.streak);

/** Load, record and save in one go. Returns the new progress. */
export function recordAndSave(foe: Foe, won: boolean): CampaignProgress {
  const n = recordResult(loadProgress(), foe, won);
  saveProgress(n);
  return n;
}
