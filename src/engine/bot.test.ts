import { describe, expect, it } from 'vitest';
import { BOT_LEVELS, BotLevel, botDraft, botKeep, botPick } from './bot';
import { apply, newGame, GameState, Seat } from './engine';
import { ROLLS_PER_ROUND } from './data';

/** Plays a whole game bot against bot through the real rules. */
function playOut(a: BotLevel, b: BotLevel, seed: number): GameState {
  let x = seed;
  const rng = () => {
    x = (x * 1664525 + 1013904223) % 4294967296;
    return x / 4294967296;
  };
  const lv: [BotLevel, BotLevel] = [a, b];
  let s = newGame(['A', 'B']);
  s = apply(s, { type: 'draft', by: 0, powers: botDraft(a, rng) }, rng);
  s = apply(s, { type: 'draft', by: 1, powers: botDraft(b, rng) }, rng);
  s = apply(s, { type: 'coinDone', by: 0 }, rng);
  for (let guard = 0; guard < 2000 && s.phase !== 'over'; guard++) {
    if (s.phase === 'roll') {
      const t = s.turn as Seat;
      s = apply(s, { type: 'roll', by: t }, rng);
      const keep = botKeep(s, t, lv[t], rng);
      if (s.players[t].rolls < ROLLS_PER_ROUND) for (const i of keep) s = apply(s, { type: 'toggle', by: t, die: i });
      s = apply(s, { type: 'endTurn', by: t });
    } else if (s.phase === 'favor') {
      for (const t of [0, 1] as Seat[]) s = apply(s, { type: 'pick', by: t, pick: botPick(s, t, lv[t], rng) });
    } else if (s.phase === 'resolve') {
      s = apply(s, { type: 'continue', by: 0 });
      s = apply(s, { type: 'continue', by: 1 });
    }
  }
  return s;
}

describe('bot', () => {
  it('drafts three different runes at every level', () => {
    for (const l of BOT_LEVELS) {
      const p = botDraft(l);
      expect(new Set(p).size).toBe(3);
    }
  });

  it('finishes games at every level', () => {
    for (const l of BOT_LEVELS) expect(playOut(l, l, 7).phase).toBe('over');
  });

  it('hard beats easy most of the time', () => {
    let wins = 0;
    const n = 12;
    for (let i = 0; i < n; i++) {
      // swap seats so the coin and first player don't decide it
      const hardSeat = (i % 2) as Seat;
      const s = hardSeat === 0 ? playOut('hard', 'easy', i + 1) : playOut('easy', 'hard', i + 1);
      if (s.winner === hardSeat) wins++;
    }
    expect(wins).toBeGreaterThanOrEqual(n * 0.75);
  }, 60000);
});
