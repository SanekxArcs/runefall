import { describe, expect, it } from 'vitest';
import { BOT_LEVELS, BOT_PROFILES, BotLevel, BotProfile, botDraft, botKeep, botPick, scaledProfile, seeded, strongDraft } from './bot';
import { apply, newGame, GameState, Seat } from './engine';
import { DICE, FaceKind, POWER_IDS, ROLLS_PER_ROUND } from './data';

/**
 * Plays a whole game bot against bot through the real rules.
 * With `strict`, every action a bot chooses must be accepted by the engine.
 */
function playOut(a: BotLevel | BotProfile, b: BotLevel | BotProfile, seed: number, strict = false): GameState {
  const rng = seeded(seed);
  const lv = [a, b];
  const step = (s: GameState, n: GameState) => {
    if (strict) expect(n).not.toBe(s);
    return n;
  };
  let s = newGame(['A', 'B']);
  s = step(s, apply(s, { type: 'draft', by: 0, powers: botDraft(a, rng) }, rng));
  s = step(s, apply(s, { type: 'draft', by: 1, powers: botDraft(b, rng) }, rng));
  s = apply(s, { type: 'coinDone', by: 0 }, rng);
  for (let guard = 0; guard < 2000 && s.phase !== 'over'; guard++) {
    if (s.phase === 'roll') {
      const t = s.turn as Seat;
      s = apply(s, { type: 'roll', by: t }, rng);
      const keep = botKeep(s, t, lv[t], rng);
      if (strict) {
        expect(new Set(keep).size).toBe(keep.length);
        for (const i of keep) expect(s.players[t].dice[i].kept).toBe(false);
      }
      if (s.players[t].rolls < ROLLS_PER_ROUND) for (const i of keep) s = step(s, apply(s, { type: 'toggle', by: t, die: i }));
      s = apply(s, { type: 'endTurn', by: t });
    } else if (s.phase === 'favor') {
      for (const t of [0, 1] as Seat[]) s = step(s, apply(s, { type: 'pick', by: t, pick: botPick(s, t, lv[t], rng) }));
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

  it('strong drafts vary and are valid', () => {
    const rng = seeded(3);
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const d = strongDraft(rng);
      expect(new Set(d).size).toBe(3);
      for (const p of d) expect(POWER_IDS).toContain(p);
      seen.add([...d].sort().join());
    }
    expect(seen.size).toBeGreaterThan(10);
  });

  it('a fixed draft is used as given', () => {
    const p: BotProfile = { ...BOT_PROFILES.normal, draft: ['skald', 'wisdom', 'thunder'] };
    expect(botDraft(p)).toEqual(['skald', 'wisdom', 'thunder']);
  });

  it('finishes games at every level', () => {
    for (const l of BOT_LEVELS) expect(playOut(l, l, 7).phase).toBe('over');
  });

  it('every profile only takes legal actions', () => {
    const profiles: BotProfile[] = [
      ...BOT_LEVELS.map((l) => BOT_PROFILES[l]),
      { ...BOT_PROFILES.easy, keep: 'random', draft: 'random', skipChance: 0.5 },
      scaledProfile(0.5, ['offering', 'bloodpledge', 'vengeance']),
      scaledProfile(1.7),
      scaledProfile(2.5, 'strong'),
    ];
    profiles.forEach((p, i) => {
      const s = playOut(p, profiles[(i + 1) % profiles.length], 100 + i, true);
      expect(s.phase).toBe('over');
    });
  }, 60000);

  it('a greedy bot weighs its dice with the late-game extra hits', () => {
    const cases: { mine: FaceKind[]; theirs: FaceKind[]; early: number[]; late: number[] }[] = [
      { mine: ['helm', 'arrow', 'hand', 'arrow', 'hand', 'axe'], theirs: ['helm', 'helm', 'helm', 'arrow', 'arrow', 'helm'], early: [1, 3], late: [0, 1, 3] },
      { mine: ['helm', 'shield', 'axe', 'axe', 'hand', 'hand'], theirs: ['axe', 'helm', 'hand', 'hand', 'helm', 'shield'], early: [0], late: [0, 1, 2, 3] },
      { mine: ['shield', 'shield', 'hand', 'hand', 'helm', 'axe'], theirs: ['hand', 'helm', 'axe', 'hand', 'shield', 'axe'], early: [4], late: [] },
    ];
    const greedy: BotProfile = { ...BOT_PROFILES.normal, keep: 'greedy', misjudge: 0 };
    const keepIn = (round: number, hands: FaceKind[][]) => {
      const s = newGame(['A', 'B']);
      s.phase = 'roll';
      s.round = round;
      s.players[0].rolls = 1;
      hands.forEach((kinds, seat) => s.players[seat].dice.forEach((d, i) => (d.face = DICE[i].findIndex((f) => f.kind === kinds[i]))));
      return botKeep(s, 0, greedy);
    };
    for (const { mine, theirs, early, late } of cases) {
      expect(keepIn(3, [mine, theirs])).toEqual(early);
      expect(keepIn(10, [mine, theirs])).toEqual(late);
    }
  });

  it('scaled profiles move from easy to hard', () => {
    expect(scaledProfile(0).misjudge).toBe(BOT_PROFILES.easy.misjudge);
    expect(scaledProfile(1).pickNoise).toBe(BOT_PROFILES.normal.pickNoise);
    expect(scaledProfile(2).keep).toBe('search');
    expect(scaledProfile(2).lookOpponent).toBe(true);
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
  it('a bot that ignores the opponent still calls runes that answer theirs', () => {
    // seat 0 holds only runes that need the opponent's call; seat 1 is rich, at full health, with big runes to call
    const prof: BotProfile = { ...BOT_PROFILES.normal, pickNoise: 0, draft: ['thief', 'vengeance', 'doom'] };
    let calls = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const rng = seeded(seed);
      let s = newGame(['A', 'B'], { hp: [9, 15], tokens: [12, 14] });
      s = apply(s, { type: 'draft', by: 0, powers: ['thief', 'vengeance', 'doom'] }, rng);
      s = apply(s, { type: 'draft', by: 1, powers: ['thunder', 'fury', 'apple'] }, rng);
      s = apply(s, { type: 'coinDone', by: 0 }, rng);
      for (let guard = 0; guard < 20 && s.phase === 'roll'; guard++) {
        const t = s.turn as Seat;
        s = apply(s, { type: 'roll', by: t }, rng);
        s = apply(s, { type: 'endTurn', by: t });
      }
      expect(s.phase).toBe('favor');
      const pk = botPick(s, 0, prof, rng);
      if (pk && (pk.power === 'thief' || pk.power === 'vengeance')) calls++;
    }
    expect(calls).toBeGreaterThan(10);
  });
});
