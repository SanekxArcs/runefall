// Display text for game data that the engine keeps language-agnostic: runes (by PowerId) and
// campaign foes (saga foes by id, generated foes by the pool indices they were made from).
import { DAILY_FIGHTS, Foe } from '../engine/campaign';
import type { FaceKind, PowerId } from '../engine/data';
import { Key, fmtDec, t, tKey, tn } from './index';

export const powerName = (id: PowerId): string => tKey(`power.${id}.name`) || id;
export const powerText = (id: PowerId): string => tKey(`power.${id}.text`);
/** Short effect of one level, e.g. "+3 ♥" or "2 кубики" (`v` is the level's value). */
export const powerLevel = (id: PowerId, v: number): string => tn(`power.${id}.level` as Key, v, { v: fmtDec(v) });

export const faceName = (k: FaceKind): string => t(`face.${k}` as Key);

export interface FoeText {
  name: string;
  title: string;
  blurb: string;
  taunt: string;
  reward: string;
  /** A trial foe's extra edge (its starting purse). */
  note?: string;
}

/** Everything a foe says or is called, in the current language. */
export function foeText(foe: Foe): FoeText {
  const note = foe.tokens && foe.tokens[1] > 0 ? t('foe.purse', { n: foe.tokens[1] }) : undefined;
  const g = foe.gen;
  if (foe.kind === 'saga' || !g) {
    const k = (f: string) => tKey(`foe.${foe.id}.${f}`);
    return { name: k('name'), title: k('title'), blurb: k('blurb'), taunt: k('taunt'), reward: k('reward'), note };
  }
  return {
    name: `${tKey(`gen.first.${g.first}`)} ${tKey(`gen.epithet.${g.epithet}`)}`,
    title: t('foe.genTitle', { theme: tKey(`gen.theme.${g.theme}`), where: tKey(`gen.where.${g.where}`) }),
    blurb: tKey(`gen.blurb.${g.blurb}`),
    taunt: tKey(`gen.taunt.${g.taunt}`),
    reward:
      foe.kind === 'daily'
        ? t('foe.dailyReward', { i: foe.index + 1, n: DAILY_FIGHTS })
        : t('foe.trialReward', { n: foe.index + 1 }),
    note,
  };
}

export const foeName = (foe: Foe) => foeText(foe).name;
