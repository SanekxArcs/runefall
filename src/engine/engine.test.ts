import { describe, expect, it } from 'vitest';
import { apply, freeDice, maxHpOf, maxSacrifice, newGame, redactFor, surgeHits, tokensShort, variantOf, variantOptions, Action, GameState, Seat } from './engine';
import { DICE, FaceKind, MAX_HP, POWERS, PowerId, SURGE_FROM_ROUND } from './data';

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

  it('cannot pick a rune the round-start purse does not cover', () => {
    let s = toFavor(seq([0.4]));
    s.players[0].tokens = POWERS.thunder.costs[2] - 1;
    const before = s;
    s = apply(s, { type: 'pick', by: 0, pick: { power: 'thunder', level: 2 } });
    expect(s).toBe(before);
    expect(s.players[0].pickDone).toBe(false);
    // the level it can pay for is fine
    s = apply(s, { type: 'pick', by: 0, pick: { power: 'thunder', level: 1 } });
    expect(s.players[0].pickDone).toBe(true);
  });

  it('in the first round nothing can be bought: gold faces count only from the battle on', () => {
    let s = toFavor(seq([0.4]));
    expect(s.players[0].tokens).toBe(0);
    for (const level of [0, 1, 2] as const) expect(apply(s, { type: 'pick', by: 0, pick: { power: 'apple', level } })).toBe(s);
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

/** Set every die of `seat` to a face of the given kind, preferring plain (non-gilded) faces. */
function setFaces(s: GameState, seat: Seat, kinds: FaceKind[]) {
  s.players[seat].dice.forEach((d, i) => {
    const faces = DICE[i];
    let fi = faces.findIndex((f) => f.kind === kinds[i] && !f.gold);
    if (fi < 0) fi = faces.findIndex((f) => f.kind === kinds[i]);
    d.face = fi;
  });
}

const pick = (s: GameState, by: Seat, power: PowerId | null, level: 0 | 1 | 2 = 0) =>
  apply(s, { type: 'pick', by, pick: power ? { power, level } : null });

describe('free dice', () => {
  it('are the ones not kept yet, by index', () => {
    const { dice } = newGame(['A', 'B']).players[0];
    expect(freeDice(dice)).toEqual([0, 1, 2, 3, 4, 5]);
    dice[1].kept = true;
    dice[4].kept = true;
    // picked but not locked in yet: still free
    dice[2].selected = true;
    expect(freeDice(dice)).toEqual([0, 2, 3, 5]);
  });
});

describe('buying a rune', () => {
  /** Seat 0 in the rune phase with these runes, tokens and health. */
  const buyer = (powers: PowerId[], tokens: number, hp = 9) => {
    const s = toFavor(seq([0.7]));
    Object.assign(s.players[0], { powers, tokens, hp });
    return s;
  };

  it('costs exactly the tokens held at most', () => {
    for (const level of [0, 1, 2] as const) {
      const cost = POWERS.thunder.costs[level];
      const exact = buyer(['thunder', 'apple', 'fury'], cost);
      expect(pick(exact, 0, 'thunder', level).players[0].pick).toEqual({ power: 'thunder', level });
      const short = buyer(['thunder', 'apple', 'fury'], cost - 1);
      expect(pick(short, 0, 'thunder', level)).toBe(short);
    }
  });

  it.each(['offering', 'bloodpledge'] as PowerId[])('%s takes a whole amount of health and leaves at least 1', (power) => {
    const s = buyer([power, 'apple', 'fury'], 0, 9);
    const sacrifice = (x?: number) => apply(s, { type: 'pick', by: 0, pick: { power, level: 0, x } });
    expect(sacrifice(8).players[0].pick?.x).toBe(8);
    expect(sacrifice(9)).toBe(s);
    expect(sacrifice(-1)).toBe(s);
    expect(sacrifice().players[0].pick?.x).toBe(0);
    expect(sacrifice(2.7).players[0].pick?.x).toBe(2);
  });

  it('tells how many tokens a rune level still needs', () => {
    const cost = POWERS.thunder.costs[1];
    expect(tokensShort(cost - 3, 'thunder', 1)).toBe(3);
    expect(tokensShort(cost, 'thunder', 1)).toBe(0);
    expect(tokensShort(cost + 5, 'thunder', 1)).toBe(0);
  });

  it('a sacrifice can take all health but 1', () => {
    expect(maxSacrifice(9)).toBe(8);
    expect(maxSacrifice(1)).toBe(0);
    expect(maxSacrifice(0)).toBe(0);
  });
});

describe('vengeance', () => {
  it('the vengeance heal comes before the rune it answers, so snapshots never dip below the real HP', () => {
    let s = toFavor(seq([0.7]));
    s.first = 1;
    s.players[1].powers = ['vengeance', 'apple', 'fury'];
    s.players[0].tokens = 10;
    s.players[1].tokens = 10;
    s.players[1].hp = 8;
    s = pick(s, 1, 'vengeance');
    s = pick(s, 0, 'fury');
    const rune = s.events.findIndex((e) => e.t === 'power' && e.power === 'fury');
    const heal = s.events.findIndex((e) => e.t === 'effect' && e.power === 'vengeance');
    expect(heal).toBeGreaterThan(-1);
    expect(rune).toBe(heal + 1);
    const healed = (s.events[heal] as { amount: number }).amount;
    expect(healed).toBeGreaterThan(0);
    expect(s.events[heal].hp[1]).toBe(8 + healed);
    expect(s.events[rune].hp[1]).toBe(8 + healed);
    // no event ever shows the defender below the HP they really had
    for (const e of s.events) expect(e.hp[1]).toBeGreaterThan(0);
  });

  it('shows the heal on its own before the rune does its damage', () => {
    let s = toFavor(seq([0.7]));
    s.first = 1;
    s.players[0].powers = ['thunder', 'might', 'fury'];
    s.players[1].powers = ['vengeance', 'apple', 'fury'];
    s.players[0].tokens = 20;
    s.players[1].tokens = 20;
    s.players[1].hp = 8;
    s = pick(s, 1, 'vengeance');
    s = pick(s, 0, 'thunder', 2);
    const i = s.events.findIndex((e) => e.t === 'effect' && e.power === 'vengeance');
    const heal = s.events[i] as { amount: number; hp: [number, number] };
    const rune = s.events[i + 1] as { t: string; amount: number; hp: [number, number] };
    expect(rune.t).toBe('power');
    expect(heal.amount).toBeGreaterThan(0);
    expect(rune.amount).toBeGreaterThan(0);
    expect(heal.hp[1]).toBe(s.events[i - 1].hp[1] + heal.amount);
    expect(rune.hp[1]).toBe(heal.hp[1] - rune.amount);
  });

  it('heals its level in health for every full pair of tokens the opponent spends', () => {
    const healFor = (level: 0 | 1 | 2, power: PowerId, theirLevel: 0 | 1 | 2) => {
      let s = toFavor(seq([0.7]));
      s.first = 1;
      s.players[0].powers = ['fury', 'might', 'thunder'];
      s.players[1].powers = ['vengeance', 'apple', 'fury'];
      s.players[0].tokens = 20;
      s.players[1].tokens = 20;
      s.players[1].hp = 2;
      s = pick(s, 1, 'vengeance', level);
      s = pick(s, 0, power, theirLevel);
      const e = s.events.find((x) => x.t === 'effect' && x.power === 'vengeance');
      return e ? (e as { amount: number }).amount : 0;
    };
    const pairs = (power: PowerId, level: 0 | 1 | 2) => Math.floor(POWERS[power].costs[level] / 2);
    for (const level of [0, 1, 2] as const) {
      expect(healFor(level, 'fury', 0)).toBe(pairs('fury', 0) * POWERS.vengeance.values[level]);
    }
    // an odd last token heals nothing
    expect(POWERS.might.costs[0] % 2).toBe(1);
    expect(healFor(2, 'might', 0)).toBe(pairs('might', 0) * POWERS.vengeance.values[2]);
  });
});

describe('round end: first to fall loses on the spot', () => {
  const lowHp = (hpA: number, hpB: number) => {
    const s = toFavor(seq([0.7])); // every die shows an axe, nobody blocks
    s.players[0].hp = hpA;
    s.players[1].hp = hpB;
    return s;
  };

  it('the first player wins when their axes kill, even if the reply would kill too', () => {
    let s = lowHp(3, 3);
    const f = s.first;
    const o: Seat = f === 0 ? 1 : 0;
    s = pick(s, 0, null);
    s = pick(s, 1, null);
    expect(s.winner).toBe(f);
    expect(s.players[o].hp).toBe(0);
    expect(s.players[f].hp).toBe(3);
    const clashes = s.events.filter((e) => e.t === 'clash');
    expect(clashes).toHaveLength(1);
    expect(clashes[0].t === 'clash' && clashes[0].dmg).toBe(3); // real damage, no overkill
    expect(s.events[s.events.length - 1].t).toBe('clash');
  });

  it('the second player still wins if they kill and the first does not', () => {
    let s = lowHp(10, 3);
    s.first = 0;
    s = pick(s, 0, null);
    s = pick(s, 1, null);
    expect(s.winner).toBe(0);
    s = lowHp(3, 10);
    s.first = 0;
    s = pick(s, 0, null);
    s = pick(s, 1, null);
    expect(s.players[1].hp).toBe(4);
    expect(s.winner).toBe(1);
  });

  it('a lethal melee stops ranged, steals, effects and late runes', () => {
    let s = toFavor(seq([0.7]));
    s.first = 0;
    s.players[0].powers = ['grip', 'apple', 'fury'];
    s.players[1].powers = ['apple', 'watch', 'thief'];
    setFaces(s, 0, ['axe', 'axe', 'axe', 'axe', 'arrow', 'hand']);
    setFaces(s, 1, ['arrow', 'arrow', 'hand', 'hand', 'helm', 'helm']);
    s.players[0].hp = 10;
    s.players[0].tokens = 6;
    s.players[1].hp = 2;
    s.players[1].tokens = 10;
    s = pick(s, 0, 'grip');
    s = pick(s, 1, 'apple');
    expect(s.winner).toBe(0);
    expect(s.players[1].hp).toBe(0);
    expect(s.players[0].hp).toBe(10); // no grip heal
    expect(s.events.some((e) => e.t === 'clash' && e.kind === 'ranged')).toBe(false);
    expect(s.events.some((e) => e.t === 'steal' || e.t === 'effect')).toBe(false);
    expect(s.events.some((e) => e.t === 'power' && e.p === 1)).toBe(false);
    const last = s.events[s.events.length - 1];
    expect(last.t === 'clash' && last.kind === 'melee' && last.p === 0).toBe(true);
    expect(s.players[1].tokens).toBe(10 + s.events.filter((e) => e.t === 'gold' && e.p === 1).reduce((n, e) => n + (e.t === 'gold' ? e.amount : 0), 0));
  });

  it('a lethal thunder ends the round before later heals', () => {
    let s = toFavor(seq([0.7]));
    s.first = 1;
    s.players[1].powers = ['apple', 'watch', 'thief'];
    setFaces(s, 0, ['shield', 'shield', 'shield', 'shield', 'shield', 'shield']);
    setFaces(s, 1, ['shield', 'shield', 'shield', 'shield', 'shield', 'shield']);
    s.players[0].tokens = 10;
    s.players[1].tokens = 10;
    s.players[1].hp = 2;
    s = pick(s, 0, 'thunder');
    s = pick(s, 1, 'apple');
    expect(s.winner).toBe(0);
    expect(s.players[1].hp).toBe(0);
    const last = s.events[s.events.length - 1];
    expect(last.t === 'power' && last.power === 'thunder' && last.amount === 2).toBe(true);
    expect(s.events.some((e) => e.t === 'power' && e.power === 'apple')).toBe(false);
  });

  it('a thunder that overkills reports only the real damage', () => {
    let s = toFavor(seq([0.7]));
    setFaces(s, 0, ['shield', 'shield', 'shield', 'shield', 'shield', 'shield']);
    setFaces(s, 1, ['shield', 'shield', 'shield', 'shield', 'shield', 'shield']);
    s.players[0].tokens = 20;
    s.players[1].hp = 3;
    s = pick(s, 0, 'thunder', 2);
    s = pick(s, 1, null);
    const e = s.events.find((x) => x.t === 'power' && x.power === 'thunder');
    expect(e && e.t === 'power' && e.amount).toBe(3);
  });

  it('never ends in a draw', () => {
    for (const seed of [0.7, 0.71, 0.72]) {
      let s = toFavor(seq([seed]));
      s.players[0].hp = 1;
      s.players[1].hp = 1;
      s = pick(s, 0, null);
      s = pick(s, 1, null);
      expect(s.winner).toBe(s.first);
    }
  });
});

describe('thief', () => {
  const powerEvent = (s: GameState, power: PowerId) => {
    const e = s.events.find((x) => x.t === 'power' && x.power === power);
    return e && e.t === 'power' ? e : undefined;
  };

  it('goes before a same-priority rune of the first player', () => {
    let s = toFavor(seq([0.7]));
    s.first = 0;
    s.players[0].powers = ['vengeance', 'apple', 'fury'];
    s.players[0].tokens = 10;
    s.players[1].tokens = 10;
    s = pick(s, 0, 'vengeance');
    s = pick(s, 1, 'thief');
    const powers = s.events.filter((e) => e.t === 'power');
    expect(powers[0].t === 'power' && powers[0].power).toBe('thief');
    expect(powers[0].t === 'power' && powers[0].amount).toBe(1);
    const v = powerEvent(s, 'vengeance');
    expect(v?.ok).toBe(false);
    expect(v?.cancelled).toBe(true);
    expect(v?.cost).toBe(0);
    expect(s.players[0].tokens).toBe(10);
  });

  it('reports nothing to steal when the opponent calls no rune', () => {
    let s = toFavor(seq([0.7]));
    s.players[1].tokens = 10;
    s = pick(s, 0, null);
    s = pick(s, 1, 'thief');
    expect(powerEvent(s, 'thief')?.amount).toBe(0);
  });

  it('a level above the round-start purse cannot be picked, thief or not', () => {
    let s = toFavor(seq([0.7]));
    s.players[0].tokens = POWERS.fury.costs[2] - 1;
    s.players[1].tokens = 10;
    const before = s;
    expect(pick(s, 0, 'fury', 2)).toBe(before);
    s = pick(s, 0, 'fury', 1);
    expect(s.players[0].pickDone).toBe(true);
  });

  describe('judges a post-combat rune when it is paid, after the steals', () => {
    // seat 0 buys thunder level 2 (cost 10) with exactly 10 tokens at the start of the round
    const gold = (s: GameState, seat: Seat) => s.players[seat].dice.filter((d, i) => DICE[i][d.face].gold).length;
    const cost = POWERS.thunder.costs[1];
    const setup = (thief: boolean) => {
      let s = toFavor(seq([0.7]));
      s.first = 0;
      setFaces(s, 0, ['helm', 'helm', 'helm', 'shield', 'shield', 'helm']);
      setFaces(s, 1, ['helm', 'helm', 'shield', 'shield', 'helm', 'helm']);
      s.players[0].tokens = cost;
      s.players[1].tokens = 10;
      s = pick(s, 0, 'thunder', 1);
      expect(s.players[0].pickDone).toBe(true);
      return pick(s, 1, thief ? 'thief' : null);
    };

    it('fires at full level when the purse still covers it', () => {
      const s = setup(false);
      expect(powerEvent(s, 'thunder')?.ok).toBe(true);
      expect(s.players[1].hp).toBe(15 - POWERS.thunder.values[1]);
    });

    it('fires one level lower with a level 1 thief instead of being cancelled', () => {
      const s = setup(true);
      const t = powerEvent(s, 'thunder');
      expect(t?.ok).toBe(true);
      expect(t?.level).toBe(0);
      expect(t?.from).toBe(1);
      expect(s.players[1].hp).toBe(15 - POWERS.thunder.values[0]);
      expect(s.players[0].tokens).toBe(cost + gold(s, 0) - POWERS.thunder.costs[0]);
    });

    it('fails without spending anything when steals leave too few tokens; the rest carries over', () => {
      let s = toFavor(seq([0.7]));
      s.first = 0;
      // plain faces only (no gold): three hands take 3 of seat 0's 10 tokens before thunder is paid
      setFaces(s, 0, ['axe', 'axe', 'axe', 'axe', 'axe', 'axe']);
      setFaces(s, 1, ['helm', 'helm', 'hand', 'shield', 'hand', 'hand']);
      expect(gold(s, 0) + gold(s, 1)).toBe(0);
      s.players[0].tokens = cost;
      s.players[1].tokens = 0;
      s = pick(s, 0, 'thunder', 1);
      s = pick(s, 1, null);
      const t = powerEvent(s, 'thunder');
      expect(t?.ok).toBe(false);
      expect(t?.cancelled).toBeUndefined();
      expect(t?.cost).toBe(cost);
      expect(s.players[0].tokens).toBe(cost - 3);
    });
  });
});

describe('hand steals', () => {
  it('both steals use the purses from before either steal', () => {
    let s = toFavor(seq([0.7]));
    s.first = 0;
    setFaces(s, 0, ['axe', 'axe', 'hand', 'axe', 'hand', 'axe']);
    setFaces(s, 1, ['axe', 'axe', 'hand', 'axe', 'hand', 'axe']);
    s.players[0].tokens = 0;
    s.players[1].tokens = 5;
    s = pick(s, 0, null);
    s = pick(s, 1, null);
    expect(s.events.some((e) => e.t === 'gold')).toBe(false);
    expect(s.players[0].tokens).toBe(2);
    expect(s.players[1].tokens).toBe(3);
    const steals = s.events.filter((e) => e.t === 'steal');
    expect(steals.map((e) => e.t === 'steal' && e.amount)).toEqual([2, 0]);
  });
});

describe('redactFor', () => {
  it('hides the opponent runes during the draft until the viewer has drafted', () => {
    let s = newGame(['A', 'B']);
    s = apply(s, { type: 'draft', by: 0, powers: ['thunder', 'apple', 'fury'] });
    expect(redactFor(s, 1).players[0].powers).toEqual([]);
    expect(redactFor(s, 0).players[0].powers).toEqual(['thunder', 'apple', 'fury']);
    expect(s.players[0].powers).toEqual(['thunder', 'apple', 'fury']); // original untouched
  });

  it('shows the same placeholder for a pick and a skip', () => {
    const base = toFavor(seq([0.7]));
    base.players[0].tokens = 10;
    expect(redactFor(base, 1).players[0].pick).toBe(null);
    const picked = pick(base, 0, 'thunder', 1);
    const skipped = pick(base, 0, null);
    const a = redactFor(picked, 1).players[0];
    const b = redactFor(skipped, 1).players[0];
    expect(a.pick).toEqual({ power: 'thunder', level: 0 });
    expect(b.pick).toEqual(a.pick);
    expect(redactFor(picked, 0).players[0].pick).toEqual({ power: 'thunder', level: 1 });
  });
});

describe('hostile actions', () => {
  const bad = (s: GameState, a: unknown) => apply(s, a as Action);

  it('rejects drafts of prototype keys', () => {
    const s = newGame(['A', 'B']);
    expect(bad(s, { type: 'draft', by: 0, powers: ['constructor', 'toString', '__proto__'] })).toBe(s);
    expect(bad(s, { type: 'draft', by: 0, powers: [1, 2, 3] })).toBe(s);
    expect(bad(s, { type: 'draft', by: 0, powers: 'thunder' })).toBe(s);
    expect(bad(s, { type: 'draft', by: 2, powers: ['thunder', 'apple', 'fury'] })).toBe(s);
  });

  it('rejects bad toggles and supports explicit selection', () => {
    let s = newGame(['A', 'B']);
    s = apply(s, { type: 'draft', by: 0, powers: ['thunder', 'apple', 'fury'] });
    s = apply(s, { type: 'draft', by: 1, powers: ['watch', 'unbroken', 'thief'] });
    s = apply(s, { type: 'coinDone', by: 0 });
    const t = s.turn;
    s = apply(s, { type: 'roll', by: t });
    expect(bad(s, { type: 'toggle', by: t, die: 'length' })).toBe(s);
    expect(bad(s, { type: 'toggle', by: t, die: 99 })).toBe(s);
    expect(bad(s, { type: 'toggle', by: t, die: 1.5 })).toBe(s);
    const on = apply(s, { type: 'toggle', by: t, die: 2, on: true });
    expect(on.players[t].dice[2].selected).toBe(true);
    expect(apply(on, { type: 'toggle', by: t, die: 2, on: true })).toBe(on);
    expect(apply(on, { type: 'toggle', by: t, die: 2 }).players[t].dice[2].selected).toBe(false);
  });

  it('rejects bad renames and does not bump seq for the same name', () => {
    const s = newGame(['A', 'B']);
    expect(bad(s, { type: 'rename', by: 0, name: 123 })).toBe(s);
    expect(apply(s, { type: 'rename', by: 0, name: '  A ' })).toBe(s);
    const r = apply(s, { type: 'rename', by: 0, name: '  Bjorn the very long name ' });
    expect(r.players[0].name).toBe('Bjorn the very lon');
    expect(r.seq).toBe(s.seq + 1);
  });

  it('only the host finishes the coin', () => {
    let s = newGame(['A', 'B']);
    s = apply(s, { type: 'draft', by: 0, powers: ['thunder', 'apple', 'fury'] });
    s = apply(s, { type: 'draft', by: 1, powers: ['watch', 'unbroken', 'thief'] });
    expect(apply(s, { type: 'coinDone', by: 1 })).toBe(s);
    expect(apply(s, { type: 'coinDone', by: 0 }).phase).toBe('roll');
  });

  it('rejects malformed picks', () => {
    const s = toFavor(seq([0.7]));
    expect(bad(s, { type: 'pick', by: 0, pick: { power: 'thunder', level: 1.5 } })).toBe(s);
    expect(bad(s, { type: 'pick', by: 0, pick: { power: 'thunder', level: '1' } })).toBe(s);
    expect(bad(s, { type: 'pick', by: 0, pick: { power: 'thunder', level: 0, x: NaN } })).toBe(s);
    expect(bad(s, { type: 'pick', by: 0, pick: { power: 'constructor', level: 0 } })).toBe(s);
    expect(bad(s, { type: 'pick', by: 0, pick: 'thunder' })).toBe(s);
    expect(bad(s, null)).toBe(s);
  });

  it('drops a bad roll animation but still rolls', () => {
    let s = newGame(['A', 'B']);
    s = apply(s, { type: 'draft', by: 0, powers: ['thunder', 'apple', 'fury'] });
    s = apply(s, { type: 'draft', by: 1, powers: ['watch', 'unbroken', 'thief'] });
    s = apply(s, { type: 'coinDone', by: 0 });
    const t = s.turn;
    const result = { faces: [0, 1, 2, 3, 4, 5], poses: Array.from({ length: 6 }, () => [0, 0, 0, 0, 0, 0, 1]) };
    const good = { id: 'r1', seat: t, dice: [0, 1, 2, 3, 4, 5], fps: 60, frames: [Array(42).fill(0)] };
    const ok = apply(s, { type: 'roll', by: t, result, anim: good });
    expect(ok.rollAnim?.id).toBe('r1');
    const hostile = [
      { ...good, id: 5 },
      { ...good, dice: [0, 0, 1, 2, 3, 4] },
      { ...good, dice: [0, 1, 2, 3, 4, 9] },
      { ...good, fps: 1e9 },
      { ...good, frames: [Array(41).fill(0)] },
      { ...good, frames: [[...Array(41).fill(0), 'x']] },
      { ...good, frames: Array(901).fill(Array(42).fill(0)) },
      { ...good, frames: 'nope' },
    ];
    for (const anim of hostile) {
      const r = bad(s, { type: 'roll', by: t, result, anim });
      expect(r).not.toBe(s);
      expect(r.rollAnim).toBe(null);
      expect(r.players[t].dice[0].face).toBe(0);
      expect(r.players[t].rolls).toBe(1);
    }
  });
});

describe('long games escalate', () => {
  it('adds hits from round 10, one more every 5 rounds', () => {
    expect(surgeHits(1)).toBe(0);
    expect(surgeHits(SURGE_FROM_ROUND - 1)).toBe(0);
    expect(surgeHits(SURGE_FROM_ROUND)).toBe(1);
    expect(surgeHits(14)).toBe(1);
    expect(surgeHits(15)).toBe(2);
    expect(surgeHits(20)).toBe(3);
  });

  it('turns a full block into damage on both melee and ranged', () => {
    const shieldWall = (round: number) => {
      let s = toFavor(seq([0.7]));
      s.round = round;
      // seat 0: 3 axes + 3 arrows, seat 1: 3 helms + 3 shields, so every hit is blocked
      setFaces(s, 0, ['axe', 'axe', 'axe', 'arrow', 'arrow', 'arrow']);
      setFaces(s, 1, ['helm', 'helm', 'helm', 'shield', 'shield', 'shield']);
      s = pick(s, 0, null);
      return pick(s, 1, null);
    };
    const calm = shieldWall(SURGE_FROM_ROUND - 1);
    expect(calm.players[1].hp).toBe(15);
    const late = shieldWall(SURGE_FROM_ROUND);
    expect(late.players[1].hp).toBe(15 - 2);
    // the defender has no axes or arrows, but still strikes back with the surge hits
    expect(late.players[0].hp).toBe(15 - 2);
  });
});

describe('match variants', () => {
  it('normal adds no options; short and long set full health', () => {
    expect(variantOptions('normal')).toEqual({});
    const short = newGame(['A', 'B'], variantOptions('short'));
    const long = newGame(['A', 'B'], variantOptions('long'));
    expect(short.players.map((p) => p.hp)).toEqual([10, 10]);
    expect(long.players.map((p) => p.hp)).toEqual([20, 20]);
    expect(newGame(['A', 'B']).players.map((p) => p.hp)).toEqual([MAX_HP, MAX_HP]);
    expect([variantOf(short), variantOf(long), variantOf(newGame(['A', 'B']))]).toEqual(['short', 'long', 'normal']);
  });

  it('ignores a bad maxHp and keeps start health within it', () => {
    for (const bad of [0, -3, 21, 2.5, NaN, '20' as unknown as number]) expect(maxHpOf(newGame(['A', 'B'], { maxHp: bad }))).toBe(MAX_HP);
    const g = newGame(['A', 'B'], { maxHp: 10, hp: [12, 7] });
    expect(g.players.map((p) => p.hp)).toEqual([10, 7]);
  });

  it('a rematch keeps the variant', () => {
    let s = newGame(['A', 'B'], variantOptions('long'));
    s = { ...s, phase: 'over', winner: 0 };
    const r = apply(s, { type: 'rematch', by: 0 });
    expect(r.opts).toEqual({ maxHp: 20 });
    expect(r.players[1].hp).toBe(20);
  });

  it('healing caps at the full health of the game', () => {
    const heal = (opts: GameState['opts']) => {
      let s = toFavor(seq([0.5])); // all shields: nobody takes damage
      s.opts = opts;
      s.players[0].hp = 14;
      s.players[0].tokens = 30;
      s = pick(s, 0, 'apple', 2);
      s = pick(s, 1, null);
      return s.players[0].hp;
    };
    const v = POWERS.apple.values[2];
    expect(heal(undefined)).toBe(Math.min(14 + v, MAX_HP));
    expect(heal({ maxHp: 20 })).toBe(Math.min(14 + v, 20));
  });
});
