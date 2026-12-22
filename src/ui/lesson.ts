import type { PowerId } from '../engine/data';
import type { Key } from '../i18n';

// The script of the training match. Pure: given what is on the board and what was already read,
// it says which hint to show. `ok` hints stop the game until they are read; the others wait for
// the player to do what they say.

export interface Step {
  id: string;
  text: Key;
  title?: Key;
  ok?: boolean;
  /** CSS selector of what the hint is about. */
  target?: string;
  /** Selector of the panel the hint sits over, when it must not cover the target's surroundings. */
  at?: string;
  /** Also show what every dice face does. */
  faces?: boolean;
}

export interface BoardFacts {
  phase: string;
  /** It is the learner's throw. */
  mine: boolean;
  rolls: number;
  hasRolled: boolean;
  rolling: boolean;
  /** Dice picked to keep this throw. */
  keeping: number;
  /** The rune picker is waiting for the learner. */
  picking: boolean;
  chosen: boolean;
  lacking: boolean;
  /** Battle playback: before the first beat, running, or over. */
  battle: 'intro' | 'running' | 'done' | null;
}

export function boardStep(b: BoardFacts, seen: ReadonlySet<string>): Step | null {
  if (b.phase === 'roll') {
    if (b.rolling) return null;
    if (!seen.has('hud')) return { id: 'hud', title: 'learn.hud.title', text: 'learn.hud', ok: true, target: '.plate.bottom' };
    if (!b.mine) return { id: 'foe', text: 'learn.foeTurn', target: '.plate.top', at: '.plate.bottom' };
    const dock = '.dock';
    if (!b.hasRolled) {
      const text: Key = b.rolls === 0 ? 'learn.roll1' : b.rolls === 1 ? 'learn.roll2' : 'learn.roll3';
      return { id: `roll${b.rolls}`, text, target: dock };
    }
    if (b.rolls >= 3) return { id: 'last', text: 'learn.last', target: dock };
    if (!seen.has('faces')) return { id: 'faces', title: 'learn.faces.title', text: 'learn.faces', faces: true, ok: true, target: dock };
    if (b.keeping) return { id: 'kept', text: 'learn.kept', target: dock };
    return { id: `keep${b.rolls}`, text: b.rolls === 1 ? 'learn.keep1' : 'learn.keep2', target: dock };
  }
  if (b.phase === 'favor') {
    if (!b.picking) return null;
    if (!seen.has('runes')) return { id: 'runes', title: 'learn.runes.title', text: 'learn.runes', ok: true, target: '.picker' };
    if (!b.chosen) return { id: 'choose', text: 'learn.choose', target: '.picker' };
    return b.lacking ? { id: 'lacking', text: 'learn.lacking', target: '.picker' } : { id: 'cast', text: 'learn.cast', target: '.picker' };
  }
  if (b.battle === 'intro' && !seen.has('battle')) return { id: 'battle', title: 'learn.battle.title', text: 'learn.battle', ok: true };
  if (b.battle === 'done' && !seen.has('sum')) return { id: 'sum', title: 'learn.sum.title', text: 'learn.sum', ok: true, target: '.dock' };
  return null;
}

/** What a rune is for, in one word, for the draft lesson. */
export type Role = 'attack' | 'defence' | 'tokens' | 'hinder';
export const ROLE: Record<PowerId, Role> = {
  trick: 'hinder',
  thief: 'hinder',
  vengeance: 'defence',
  doom: 'hinder',
  bloodpledge: 'hinder',
  plenty: 'attack',
  skald: 'tokens',
  watch: 'defence',
  wisdom: 'tokens',
  might: 'attack',
  fury: 'attack',
  grip: 'defence',
  hunt: 'attack',
  unbroken: 'defence',
  aim: 'attack',
  thunder: 'attack',
  apple: 'defence',
  offering: 'tokens',
};

/** A first hand that shows the three uses: hit, heal, earn. */
export const FIRST_HAND: PowerId[] = ['thunder', 'apple', 'skald'];
/** Enough to cast any of the first hand's runes in the first round, even after the opponent's hands steal a few. */
export const LEARN_TOKENS: [number, number] = [12, 3];

export function draftStep(picked: number, seen: ReadonlySet<string>): Step {
  if (!seen.has('what')) return { id: 'what', title: 'learn.what.title', text: 'learn.what', ok: true };
  if (!seen.has('card')) return { id: 'card', title: 'learn.card.title', text: 'learn.card', ok: true, target: '.draft-grid .card' };
  if (picked >= 3) return { id: 'take', text: 'learn.take', target: '.draft-footer .btn.primary', at: '.draft-footer' };
  return { id: 'pick', text: 'learn.pick', target: '.draft-slots', at: '.draft-footer' };
}

const KEY = 'rf-learned';
export const hasLearned = () => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return true;
  }
};
export const setLearned = () => {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    /* ignore */
  }
};
