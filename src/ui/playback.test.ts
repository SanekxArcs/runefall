import { describe, expect, it } from 'vitest';
import { GameState, ResolveEvent, Seat, newGame } from '../engine/engine';
import { Playback, eventMark, isBanned, shownHp, shownSnap, shownTokens, snapBefore, toBeats } from './playback';

type Pair = [number, number];
const at = (hp: Pair, tokens: Pair = [0, 0]) => ({ hp, tokens });

const gold = (p: Seat, snap = at([15, 15]), dice: number[] = [0]): ResolveEvent => ({ t: 'gold', p, dice, amount: dice.length, ...snap });
const steal = (p: Seat, snap = at([15, 15]), dice: number[] = [0]): ResolveEvent => ({ t: 'steal', p, dice, amount: dice.length, ...snap });
const trick = (p: Seat, targets: number[], snap = at([15, 15])): ResolveEvent => ({ t: 'power', p, power: 'trick', level: 0, ok: true, cost: 3, text: '', targets, ...snap });
const heal = (p: Seat, amount: number, snap: ReturnType<typeof at>): ResolveEvent => ({ t: 'effect', p, power: 'watch', kind: 'heal', amount, ...snap });
const clash = (p: Seat, snap = at([15, 15]), dice: { hitDice?: number[]; blockDice?: number[]; blocked?: number } = {}): ResolveEvent => ({
  t: 'clash', kind: 'melee', p, hitDice: [], extraHits: 0, blockDice: [], extraBlocks: 0, pierced: 0, blocked: 0, dmg: 0, absorbed: 0, ...dice, ...snap,
});

/** A resolved round: the state already holds the numbers after its last event. */
function round(events: ResolveEvent[], before: GameState['before'] = at([15, 15], [4, 6])): GameState {
  const s = newGame(['A', 'B']);
  const end = events[events.length - 1];
  s.phase = 'resolve';
  s.events = events;
  s.before = before;
  s.players.forEach((p, i) => {
    p.hp = end.hp[i];
    p.tokens = end.tokens[i];
  });
  return s;
}

const playing = (s: GameState, step: number, landed = step < 0, ticks: Pair = [0, 0]): Playback => ({ beats: toBeats(s.events), step, landed, ticks });

describe('playback beats', () => {
  it('the gold of both players is one beat', () => {
    const events = [gold(0), gold(1), clash(0)];
    expect(toBeats(events)).toEqual([
      { events: [events[0], events[1]], last: 1 },
      { events: [events[2]], last: 2 },
    ]);
  });

  it('gold does not merge across another event', () => {
    expect(toBeats([gold(0), clash(0), gold(1)]).map((b) => b.last)).toEqual([0, 1, 2]);
  });

  it('nothing happened, no beats', () => {
    expect(toBeats([])).toEqual([]);
  });
});

describe('numbers on show', () => {
  // seat 1 loses 3, then seat 0 loses 2, then seat 0 heals 1
  const s = round([clash(0, at([15, 12], [4, 6])), clash(1, at([13, 12], [2, 6])), heal(0, 1, at([14, 12], [2, 9]))]);

  it('the reveal shows the round as it started', () => {
    const pb = playing(s, -1);
    expect(snapBefore(s, pb)).toBeNull();
    expect(shownSnap(s, pb)).toBe(s.before);
    expect([shownHp(s, pb, 0), shownHp(s, pb, 1)]).toEqual([15, 15]);
    expect([shownTokens(s, pb, 0), shownTokens(s, pb, 1)]).toEqual([4, 6]);
  });

  it('health drops one per hit and stops at the result of the beat', () => {
    const hits = [0, 1, 2, 3, 7].map((n) => shownHp(s, playing(s, 0, false, [0, n]), 1));
    expect(hits).toEqual([15, 14, 13, 12, 12]);
    expect(shownHp(s, playing(s, 0, false, [0, 2]), 0)).toBe(15);
    expect(shownHp(s, playing(s, 0, true), 1)).toBe(12);
  });

  it('a new beat starts from the numbers of the last one', () => {
    const pb = playing(s, 1);
    expect(snapBefore(s, pb)).toBe(s.events[0]);
    expect([shownHp(s, pb, 0), shownHp(s, pb, 1)]).toEqual([15, 12]);
    expect(shownHp(s, playing(s, 1, true), 0)).toBe(13);
  });

  it('a heal shows only when it lands', () => {
    expect(shownHp(s, playing(s, 2), 0)).toBe(13);
    expect(shownHp(s, playing(s, 2, true), 0)).toBe(14);
  });

  it('tokens change when the beat lands', () => {
    expect(shownTokens(s, playing(s, 1), 0)).toBe(4);
    expect(shownTokens(s, playing(s, 1, true), 0)).toBe(2);
  });

  it('a beat of two golds lands on the numbers of the second', () => {
    const g = round([gold(0, at([15, 15], [5, 6])), gold(1, at([15, 15], [5, 7])), clash(0, at([15, 14], [5, 7]))]);
    expect(shownTokens(g, playing(g, 0), 1)).toBe(6);
    expect(shownTokens(g, playing(g, 0, true), 1)).toBe(7);
    expect(snapBefore(g, playing(g, 1))).toBe(g.events[1]);
  });

  it('without a playback, or a snapshot to start from, the players hold the numbers', () => {
    expect(shownSnap(s, null)).toBeNull();
    expect([shownHp(s, null, 0), shownHp(s, null, 1)]).toEqual([14, 12]);
    expect([shownTokens(s, null, 0), shownTokens(s, null, 1)]).toEqual([2, 9]);
    const bare = round(s.events, null);
    for (const step of [-1, 0]) {
      expect(shownHp(bare, playing(bare, step), 0)).toBe(14);
      expect(shownTokens(bare, playing(bare, step), 1)).toBe(9);
    }
  });
});

describe('banned dice', () => {
  it('two tricks in one round cross out one side at a time', () => {
    // the golds share a beat, so beats and events are numbered differently
    const s = round([gold(0), gold(1), trick(0, [2]), trick(1, [4]), clash(0)]);
    s.shattered = [[4], [2]];
    const crossed = (step: number, landed?: boolean) => {
      const pb = playing(s, step, landed);
      return [isBanned(s, pb, 0, 4), isBanned(s, pb, 1, 2)];
    };
    expect(crossed(-1)).toEqual([false, false]);
    expect(crossed(0, true)).toEqual([false, false]);
    expect(crossed(1)).toEqual([false, false]);
    expect(crossed(1, true)).toEqual([false, true]);
    expect(crossed(2)).toEqual([false, true]);
    expect(crossed(2, true)).toEqual([true, true]);
    expect(crossed(3)).toEqual([true, true]);
    // only the banned die, never its neighbours or the same die of the other side
    expect(isBanned(s, playing(s, 3), 0, 2)).toBe(false);
  });

  it('all of them are crossed out when nothing plays', () => {
    const s = round([trick(0, [2])]);
    s.shattered = [[], [2]];
    expect(isBanned(s, null, 1, 2)).toBe(true);
    expect(isBanned(s, null, 0, 2)).toBe(false);
  });
});

describe('dice marks', () => {
  it('gold and steals mark the dice of whoever takes them', () => {
    expect(eventMark([gold(0, undefined, [1])], 0, 1)).toBe('gold');
    expect(eventMark([gold(0, undefined, [1])], 1, 1)).toBeNull();
    expect(eventMark([gold(0, undefined, [1]), gold(1, undefined, [3])], 1, 3)).toBe('gold');
    expect(eventMark([steal(1, undefined, [2])], 1, 2)).toBe('steal');
    expect(eventMark([steal(1, undefined, [2])], 0, 2)).toBeNull();
  });

  it('a trick marks the dice of the other side', () => {
    expect(eventMark([trick(0, [5])], 1, 5)).toBe('target');
    expect(eventMark([trick(0, [5])], 0, 5)).toBeNull();
  });

  it('a clash marks the attackers and only as many blockers as it needed', () => {
    const e = [clash(0, undefined, { hitDice: [0, 1], blockDice: [2, 3, 4], blocked: 2 })];
    expect([0, 1, 2].map((i) => eventMark(e, 0, i))).toEqual(['attack', 'attack', null]);
    expect([0, 2, 3, 4].map((i) => eventMark(e, 1, i))).toEqual([null, 'block', 'block', null]);
  });

  it('no events, no marks', () => {
    expect(eventMark([], 0, 0)).toBeNull();
  });
});
