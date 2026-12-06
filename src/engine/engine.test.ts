import { describe, expect, it } from 'vitest';
import { apply, newGame, GameState, Seat } from './engine';

const seq = (vals: number[]) => {
  let i = 0;
  return () => vals[i++ % vals.length];
};

function toFavor(rng: () => number): GameState {
  let s = newGame(['A', 'B']);
  s = apply(s, { type: 'draft', by: 0, powers: ['thunder', 'mead', 'berserk'] }, rng);
  s = apply(s, { type: 'draft', by: 1, powers: ['frostward', 'ironoath', 'serpent'] }, rng);
  expect(s.phase).toBe('coin');
  s = apply(s, { type: 'coinDone', by: 0 }, rng);
  expect(s.phase).toBe('roll');
  for (let k = 0; k < 6; k++) {
    const t = s.turn as Seat;
    s = apply(s, { type: 'roll', by: t }, rng);
    s = apply(s, { type: 'endTurn', by: t }, rng);
  }
  return s;
}

describe('engine', () => {
  it('runs a full round to the favor phase', () => {
    const s = toFavor(seq([0.1, 0.5, 0.9, 0.3]));
    expect(s.phase).toBe('favor');
    expect(s.players.every((p) => p.dice.every((d) => d.kept))).toBe(true);
  });

  it('resolves damage and keeps hp in range', () => {
    let s = toFavor(seq([0.01]));
    // face 0 on all dice: axes for everyone
    s = apply(s, { type: 'pick', by: 0, pick: null });
    s = apply(s, { type: 'pick', by: 1, pick: null });
    expect(s.phase).toBe('resolve');
    expect(s.players[0].hp).toBe(9);
    expect(s.players[1].hp).toBe(9);
    // dice 0 and 3 have gilded axes
    expect(s.events.some((e) => e.t === 'gold')).toBe(true);
  });

  it('fails a power without tokens', () => {
    let s = toFavor(seq([0.4]));
    s = apply(s, { type: 'pick', by: 0, pick: { power: 'thunder', level: 2 } });
    s = apply(s, { type: 'pick', by: 1, pick: null });
    const e = s.events.find((x) => x.t === 'power');
    expect(e && e.t === 'power' && e.ok).toBe(false);
  });

  it('plays until someone wins', () => {
    const rng = seq([0.01, 0.02, 0.03]);
    let s = toFavor(rng);
    for (let r = 0; r < 10 && s.phase !== 'over'; r++) {
      s = apply(s, { type: 'pick', by: 0, pick: null });
      s = apply(s, { type: 'pick', by: 1, pick: null });
      s = apply(s, { type: 'continue', by: 0 });
      s = apply(s, { type: 'continue', by: 1 });
      if (s.phase === 'roll') {
        for (let k = 0; k < 6; k++) {
          const t = s.turn as Seat;
          s = apply(s, { type: 'roll', by: t }, rng);
          s = apply(s, { type: 'endTurn', by: t }, rng);
        }
      }
    }
    expect(s.phase).toBe('over');
  });
});
