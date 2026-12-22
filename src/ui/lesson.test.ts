import { describe, expect, it } from 'vitest';
import { POWERS, POWER_IDS } from '../engine/data';
import { uk } from '../i18n/uk';
import { BoardFacts, FIRST_HAND, LEARN_TOKENS, ROLE, boardStep, draftStep } from './lesson';

const base: BoardFacts = { phase: 'roll', mine: true, rolls: 0, hasRolled: false, rolling: false, keeping: 0, picking: false, chosen: false, lacking: false, battle: null };
const step = (f: Partial<BoardFacts>, ...seen: string[]) => boardStep({ ...base, ...f }, new Set(seen))?.id ?? null;

describe('training match', () => {
  it('walks through a round', () => {
    expect(step({})).toBe('hud');
    expect(step({}, 'hud')).toBe('roll0');
    expect(step({ rolls: 1, hasRolled: true, rolling: true }, 'hud')).toBe(null);
    expect(step({ rolls: 1, hasRolled: true }, 'hud')).toBe('faces');
    expect(step({ rolls: 1, hasRolled: true }, 'hud', 'faces')).toBe('keep1');
    expect(step({ rolls: 1, hasRolled: true, keeping: 2 }, 'hud', 'faces')).toBe('kept');
    expect(step({ mine: false }, 'hud', 'faces')).toBe('foe');
    expect(step({ rolls: 2, hasRolled: true }, 'hud', 'faces')).toBe('keep2');
    expect(step({ rolls: 3, hasRolled: true, keeping: 3 }, 'hud', 'faces')).toBe('last');
    expect(step({ phase: 'favor', picking: true })).toBe('runes');
    expect(step({ phase: 'favor', picking: true }, 'runes')).toBe('choose');
    expect(step({ phase: 'favor', picking: true, chosen: true, lacking: true }, 'runes')).toBe('lacking');
    expect(step({ phase: 'favor', picking: true, chosen: true }, 'runes')).toBe('cast');
    expect(step({ phase: 'favor' }, 'runes')).toBe(null);
    expect(step({ phase: 'resolve', battle: 'intro' })).toBe('battle');
    expect(step({ phase: 'resolve', battle: 'running' }, 'battle')).toBe(null);
    expect(step({ phase: 'resolve', battle: 'done' }, 'battle')).toBe('sum');
    expect(step({ phase: 'resolve', battle: 'done' }, 'battle', 'sum')).toBe(null);
  });

  it('never stops the game on a hint that was read', () => {
    for (const id of ['hud', 'faces', 'runes', 'battle', 'sum'])
      for (const f of [{}, { rolls: 1, hasRolled: true }, { phase: 'favor', picking: true }, { phase: 'resolve', battle: 'intro' as const }, { phase: 'resolve', battle: 'done' as const }])
        expect(step(f, 'hud', 'faces', 'runes', 'battle', 'sum')).not.toBe(id);
  });

  it('explains the draft and names a role for every rune', () => {
    expect(draftStep(0, new Set()).id).toBe('what');
    expect(draftStep(0, new Set(['what'])).id).toBe('card');
    expect(draftStep(2, new Set(['what', 'card'])).id).toBe('pick');
    expect(draftStep(3, new Set(['what', 'card'])).id).toBe('take');
    for (const id of POWER_IDS) expect(uk).toHaveProperty([`learn.role.${ROLE[id]}`]);
  });

  it('starts with tokens for any rune of the suggested hand', () => {
    for (const id of FIRST_HAND) expect(POWERS[id].costs[0]).toBeLessThanOrEqual(LEARN_TOKENS[0] - 5);
  });
});
