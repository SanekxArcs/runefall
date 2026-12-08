import { describe, expect, it } from 'vitest';
import { apply, newGame, GameState, Seat } from './engine';

const seq = (vals: number[]) => {
  let i = 0;
  return () => vals[i++ % vals.length];
};

function toFavor(rng: () => number): GameState {
  let s = newGame(['A', 'B']);
  s = apply(s, { type: 'draft', by: 0, powers: ['thunder', 'apple', 'fury'] }, rng);
  s = apply(s, { type: 'draft', by: 1, powers: ['watch', 'unbroken', 'thief'] }, rng);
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
    let s = toFavor(seq([0.7]));
    // face index 4 on every die is a plain axe
    s = apply(s, { type: 'pick', by: 0, pick: null });
    s = apply(s, { type: 'pick', by: 1, pick: null });
    expect(s.phase).toBe('resolve');
    expect(s.players[0].hp).toBe(9);
    expect(s.players[1].hp).toBe(9);
    expect(s.events.some((e) => e.t === 'gold')).toBe(false);
  });

  it('multiplies axes with fury and cancels with thief', () => {
    let s = toFavor(seq([0.7]));
    s.players[0].tokens = 20;
    s.players[1].tokens = 20;
    s = apply(s, { type: 'pick', by: 0, pick: { power: 'fury', level: 1 } });
    s = apply(s, { type: 'pick', by: 1, pick: null });
    expect(s.players[1].hp).toBe(15 - 12);

    let t = toFavor(seq([0.7]));
    t.players[0].tokens = 20;
    t.players[1].tokens = 20;
    t = apply(t, { type: 'pick', by: 0, pick: { power: 'fury', level: 1 } });
    t = apply(t, { type: 'pick', by: 1, pick: { power: 'thief', level: 1 } });
    expect(t.players[1].hp).toBe(15 - 6);
    expect(t.players[0].tokens).toBe(20); // cancelled power costs nothing
  });

  it('heals per block with watch', () => {
    // 0.5 -> face 3: shields on dice 0-5 except die 3 (shield too) — all shields
    let s = toFavor(seq([0.5]));
    s.players[1].tokens = 10;
    s = apply(s, { type: 'pick', by: 1, pick: { power: 'watch', level: 0 } });
    s = apply(s, { type: 'pick', by: 0, pick: null });
    expect(s.players[1].hp).toBe(15);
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

describe('round end', () => {
  const lowHp = (hpA: number, hpB: number) => {
    const s = toFavor(seq([0.7])); // every die shows an axe, nobody blocks
    s.players[0].hp = hpA;
    s.players[1].hp = hpB;
    return s;
  };

  it('plays the whole round before deciding: both fall means a draw', () => {
    let s = lowHp(3, 3);
    s = apply(s, { type: 'pick', by: 0, pick: null });
    s = apply(s, { type: 'pick', by: 1, pick: null });
    expect(s.events.filter((e) => e.t === 'clash')).toHaveLength(2);
    expect(s.winner).toBe('draw');
  });

  it('a fallen player still strikes back in the same round', () => {
    let s = lowHp(3, 10);
    s = apply(s, { type: 'pick', by: 0, pick: null });
    s = apply(s, { type: 'pick', by: 1, pick: null });
    // seat 0 falls, but its axes still land
    expect(s.players[1].hp).toBe(4);
    expect(s.winner).toBe(1);
  });

  it('late runes still fire after combat and can turn a loss into a draw', () => {
    let s = lowHp(3, 8);
    s.players[0].tokens = 10;
    s = apply(s, { type: 'pick', by: 0, pick: { power: 'thunder', level: 0 } });
    s = apply(s, { type: 'pick', by: 1, pick: null });
    expect(s.players[1].hp).toBe(0);
    expect(s.winner).toBe('draw');
  });
});
