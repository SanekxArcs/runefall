import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DICE, FaceKind, MAX_HP, POWERS, PowerId, ROLLS_PER_ROUND } from '../engine/data';
import { Action, GameState, Pick, ResolveEvent, Seat, face, other } from '../engine/engine';
import { Die3D, Mark } from './Die3D';
import { castRune, hop, lunge, stageMapper } from './choreo';
import { burst, floatText, fly, shake } from './fx';
import { FavorCard, HealthStones, Tablet, TokenPile } from './parts';
import { sfx } from './sound';

interface Props {
  state: GameState;
  bottom: Seat;
  canAct: (s: Seat) => boolean;
  dispatch: (a: Action) => void;
  local: boolean;
  netNote?: string;
}

// ---------- Layout (stage is 1180 x 880) ----------
const DIE = 62;
const BOWL = { x: 262, r: 160 };
const bowlY = (atBottom: boolean) => (atBottom ? 604 : 276);
const ROW = { x0: 622, step: 88 };
const rowY = (atBottom: boolean) => (atBottom ? 690 : 190);

const hash = (n: number) => {
  let x = (n ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
};

function placement(seat: Seat, i: number, rollId: number, kept: boolean, atBottom: boolean) {
  if (kept) {
    return { x: ROW.x0 + i * ROW.step - DIE / 2, y: rowY(atBottom) - DIE / 2, rot: (hash(seat * 31 + i) % 7) - 3 };
  }
  const h = hash(seat * 100003 + rollId * 7919);
  const a0 = ((h % 360) * Math.PI) / 180;
  const hi = hash(seat * 131 + i * 977 + rollId * 31);
  const ang = a0 + (i * Math.PI) / 3 + (((hi % 100) / 100 - 0.5) * 0.2);
  const rad = 74 + ((hi >>> 8) % 4);
  const cx = BOWL.x + Math.cos(ang) * rad;
  const cy = bowlY(atBottom) + Math.sin(ang) * rad;
  return { x: cx - DIE / 2, y: cy - DIE / 2, rot: ((hi >>> 4) % 70) - 35 };
}

const STAGGER = 280;
const EXTRA_STAGGER = 110;
/** When the event's numbers should land on the board, and when the next event starts. */
function timing(e: ResolveEvent): { land: number; total: number } {
  switch (e.t) {
    case 'gold':
      return { land: 900, total: 1500 };
    case 'steal':
      return { land: 1500, total: 2100 };
    case 'effect':
      return { land: 900, total: 1500 };
    case 'power':
      return { land: e.ok ? 1700 : 1000, total: e.ok ? 2500 : 1600 };
    case 'clash': {
      const diceHits = e.hitDice.length;
      const extra = Math.min(e.extraHits, 12);
      const last = Math.max(0, diceHits - 1) * STAGGER + 400 + (extra ? diceHits * STAGGER + extra * EXTRA_STAGGER + 300 : 0);
      return { land: last + 120, total: last + 1100 };
    }
  }
}

const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
};
const tok = (n: number) => `${n} ${plural(n, 'жетон', 'жетони', 'жетонів')}`;
const FACE_UA: Record<FaceKind, string> = { axe: 'сокир', arrow: 'стріл', helm: 'шоломів', shield: 'щитів', hand: 'рук' };

function caption(e: ResolveEvent, names: [string, string]): string {
  const n = names[e.p];
  const o = names[other(e.p)];
  switch (e.t) {
    case 'gold':
      return `${n}: золоті грані дають +${tok(e.amount)}`;
    case 'steal':
      return e.amount ? `${n} краде ${tok(e.amount)} у ${o}` : `${n} тягнеться по жетони, але в ${o} порожньо`;
    case 'clash': {
      const hits = e.hitDice.length + e.extraHits;
      const parts = [`${e.kind === 'melee' ? 'Сокири' : 'Стріли'} ${n}: ${hits}`];
      if (e.blocked) parts.push(`${e.blocked} заблоковано`);
      if (e.pierced) parts.push(`${e.pierced} крізь щити`);
      parts.push(e.dmg ? `${o} втрачає ${e.dmg}` : 'без шкоди');
      return parts.join(' · ');
    }
    case 'effect': {
      const def = POWERS[e.power];
      return e.kind === 'heal' ? `${n}: ${def.name} лікує ${e.amount}` : `${n}: ${def.name} дає +${tok(e.amount)}`;
    }
    case 'power': {
      const def = POWERS[e.power];
      if (!e.ok) return `${n}: ${def.name} не спрацювала, бракує жетонів (треба ${e.cost})`;
      const v = def.values[e.level];
      const a = e.amount ?? 0;
      switch (e.power) {
        case 'thief':
          return a < 0 ? `${n}: ${def.name} скасовує руну ${o}!` : a === 0 ? `${n}: ${def.name}, але ${o} не закликав руну` : `${n}: ${def.name} знижує руну ${o} до рівня ${a}`;
        case 'vengeance':
          return `${n}: ${def.name}. Кожен витрачений жетон ${o} лікує на ${v}`;
        case 'trick':
          return `${n}: ${def.name} блокує ${a} ${plural(a, 'кубик', 'кубики', 'кубиків')} ${o}`;
        case 'doom':
          return `${n}: ${def.name} знищує ${tok(a)} ${o}`;
        case 'bloodpledge':
          return `${n} жертвує ${e.sacrificed ?? 0} ♥, ${def.name} знищує ${tok(a)} ${o}`;
        case 'plenty':
          return `${n}: ${def.name}, +${a} ${FACE_UA[e.face ?? 'axe']}`;
        case 'skald':
          return `${n}: ${def.name} дає +${tok(a)}`;
        case 'watch':
          return `${n}: ${def.name}. Кожен блок вилікує ${v}`;
        case 'wisdom':
          return `${n}: ${def.name}. Кожна шкода дасть ${tok(v)}`;
        case 'might':
          return `${n}: ${def.name} знімає ${v} шоломи ${o}`;
        case 'fury':
          return `${n}: ${def.name}, сокири ×${String(v).replace('.', ',')}`;
        case 'grip':
          return `${n}: ${def.name}. Удари сокирами лікуватимуть`;
        case 'hunt':
          return `${n}: ${def.name}, кожна стріла ×${v + 1}`;
        case 'unbroken':
          return `${n}: ${def.name}, кожен шолом і щит блокує ${v + 1}`;
        case 'aim':
          return `${n}: ${def.name}, ${v} стріли летять крізь щити`;
        case 'thunder':
          return `${n}: ${def.name} бʼє ${o} на ${a}`;
        case 'apple':
          return `${n}: ${def.name} лікує ${a}`;
        case 'offering':
          return `${n} жертвує ${e.sacrificed ?? 0} ♥ і отримує ${tok(a)}`;
      }
    }
  }
  return '';
}

export function Board({ state, bottom, canAct, dispatch, local, netNote }: Props) {
  const top = other(bottom);
  const names: [string, string] = [state.players[0].name, state.players[1].name];
  const dieEls = useRef(new Map<string, HTMLDivElement>());
  const hpEls = useRef<(HTMLDivElement | null)[]>([null, null]);
  const tokEls = useRef<(HTMLDivElement | null)[]>([null, null]);
  const tabEls = useRef(new Map<string, HTMLDivElement>());

  // ---------- Resolution playback ----------
  const [step, setStep] = useState(Infinity);
  const [landed, setLanded] = useState(true);
  /** Damage already shown mid-event, one gem per hit. */
  const [ticks, setTicks] = useState<[number, number]>([0, 0]);
  const boardEl = useRef<HTMLDivElement>(null);
  const playedRound = useRef<number>(-1);
  const resolving = state.phase === 'resolve';

  useEffect(() => {
    if (!resolving) {
      setStep(Infinity);
      return;
    }
    if (playedRound.current === state.round) return;
    playedRound.current = state.round;
    setStep(-1);
    setLanded(true);
    sfx.horn();
  }, [resolving, state.round]);

  useEffect(() => {
    if (!resolving || step === Infinity) return;
    if (step >= state.events.length) return;
    const tm = step < 0 ? { land: 0, total: 2000 } : timing(state.events[step]);
    const ms = tm.total;
    if (step >= 0) {
      setLanded(false);
      setTicks([0, 0]);
      const l = setTimeout(() => setLanded(true), tm.land);
      runFx(state.events[step]);
      const t = setTimeout(() => setStep((x) => x + 1), ms);
      return () => {
        clearTimeout(t);
        clearTimeout(l);
      };
    }
    const t = setTimeout(() => setStep(0), ms);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, resolving]);

  const playing = resolving && step < state.events.length;
  const curEvent = playing && step >= 0 ? state.events[step] : null;
  const curEventRef = useRef(curEvent);
  curEventRef.current = curEvent;

  const shown = useMemo(() => {
    if (!playing) return null;
    if (step < 0) return state.before;
    if (landed) return state.events[step];
    return step > 0 ? state.events[step - 1] : state.before;
  }, [playing, step, landed, state]);

  const prevSnap = playing && step >= 0 ? (step > 0 ? state.events[step - 1] : state.before) : null;
  const hp = (s: Seat) => {
    if (!shown) return state.players[s].hp;
    if (!landed && prevSnap && curEventRef.current) {
      const target = state.events[step].hp[s];
      return Math.max(Math.min(target, prevSnap.hp[s]), prevSnap.hp[s] - ticks[s]);
    }
    return shown.hp[s];
  };
  const tokens = (s: Seat) => (shown ? shown.tokens[s] : state.players[s].tokens);

  const banAt = state.events.findIndex((e) => e.t === 'power' && e.power === 'trick' && e.ok);
  const isBanned = (s: Seat, i: number) => {
    if (!state.shattered[s].includes(i)) return false;
    if (!resolving || !playing) return true;
    return step > banAt || (step === banAt && landed);
  };

  const markOf = (s: Seat, i: number): Mark => {
    const e = curEvent;
    if (!e) return null;
    if (e.t === 'gold' && e.p === s && e.dice.includes(i)) return 'gold';
    if (e.t === 'steal' && e.p === s && e.dice.includes(i)) return 'steal';
    if (e.t === 'power' && e.power === 'trick' && e.p !== s && e.targets?.includes(i)) return 'target';
    if (e.t === 'clash') {
      if (e.p === s && e.hitDice.includes(i)) return 'attack';
      if (e.p !== s && e.blockDice.slice(0, Math.min(e.blockDice.length, e.blocked)).includes(i)) return 'block';
    }
    return null;
  };

  const dieEl = (s: Seat, i: number) => dieEls.current.get(`${s}:${i}`) ?? null;
  const tabEl = (s: Seat, id?: PowerId | null) => (id ? tabEls.current.get(`${s}:${id}`) ?? null : null);

  const runFx = useCallback(
    (e: ResolveEvent) => {
      const map = stageMapper(boardEl.current);
      const o = other(e.p);
      const hpO = hpEls.current[o];
      const hpP = hpEls.current[e.p];
      const tokP = tokEls.current[e.p];
      const tokO = tokEls.current[o];
      const CENTER = { x: 790, y: 440 };
      const centerScreen = map.toScreen(CENTER);
      const tick = (seat: Seat, n = 1) =>
        setTicks((t) => {
          const c: [number, number] = [t[0], t[1]];
          c[seat] += n;
          return c;
        });
      const coins = (from: Element | null, to: Element | null, n: number, delay = 0, arc = -70) => {
        for (let k = 0; k < Math.min(n, 8); k++) fly(from, to, 'coin', { delay: delay + k * 110, size: 32, arc, onLand: () => sfx.coin() });
      };
      const anchor = (p: { x: number; y: number }) => {
        // invisible element at a stage point, so screen-space effects can target it
        const el = document.createElement('div');
        const sc = map.toScreen(p);
        el.style.cssText = `position:fixed;left:${sc.x}px;top:${sc.y}px;width:1px;height:1px;pointer-events:none`;
        document.body.appendChild(el);
        setTimeout(() => el.remove(), 4000);
        return el;
      };

      switch (e.t) {
        case 'gold':
          e.dice.forEach((d, k) => {
            hop(dieEl(e.p, d), k * 150, 22);
            fly(dieEl(e.p, d), tokP, 'coin', { delay: 150 + k * 150, size: 38, arc: -60, onLand: () => sfx.coin() });
          });
          floatText(tokP, `+${e.amount}`, 'gain', 800);
          break;

        case 'steal': {
          sfx.steal();
          const tokOPt = map.pt(tokO);
          const n = e.amount;
          e.dice.forEach((d, k) => {
            const el = dieEl(e.p, d);
            const home = map.pt(el);
            if (!tokOPt || !home) return;
            lunge(el, home, tokOPt, {
              delay: k * 160,
              duration: 1200,
              contactAt: 0.4,
              stopShort: 40,
              scale: 1.25,
              onContact: () => {
                burst(tokO, 'steal');
                if (k < n) {
                  // the grabbed coin rides back with the hand, then drops into the thief's pile
                  const homeAnchor = anchor(home);
                  fly(tokO, homeAnchor, 'coin', { duration: 520, size: 34, arc: -20 });
                  fly(homeAnchor, tokP, 'coin', { delay: 560, size: 34, arc: -80, onLand: () => sfx.coin() });
                }
              },
            });
          });
          if (!n) floatText(tokO, 'порожньо', 'muted', 600);
          else {
            floatText(tokO, `-${n}`, 'loss', 600);
            floatText(tokP, `+${n}`, 'gain', 1300);
          }
          break;
        }

        case 'clash': {
          const melee = e.kind === 'melee';
          const gemPt = map.pt(hpO);
          const byDice = e.blockDice.length;
          const allHits = e.hitDice.length + Math.min(e.extraHits, 12);
          // blocked hits come first, the rest land on the defender
          const isBlocked = (k: number) => k < e.blocked && k < allHits;
          e.hitDice.forEach((d, k) => {
            const el = dieEl(e.p, d);
            const from = map.pt(el);
            if (!from || !gemPt) return;
            const delay = k * STAGGER;
            const blocked = isBlocked(k);
            const defEl = blocked && byDice ? dieEl(o, e.blockDice[k % byDice]) : null;
            const defPt = map.pt(defEl);
            if (melee) {
              if (blocked) {
                const meet = defPt ? { x: (from.x + defPt.x) / 2, y: (from.y + defPt.y) / 2 } : { x: from.x, y: CENTER.y };
                lunge(el, from, meet, { delay, duration: 900, stopShort: 34, onContact: () => {
                  sfx.block();
                  burst(anchor(meet), 'spark');
                } });
                if (defEl && defPt) lunge(defEl, defPt, meet, { delay, duration: 900, stopShort: 34, scale: 1.12 });
              } else {
                lunge(el, from, gemPt, { delay, duration: 900, stopShort: 46, scale: 1.3, onContact: () => {
                  sfx.hit();
                  burst(hpO, 'blood');
                  shake(hpO);
                  tick(o);
                } });
              }
            } else {
              // archers: the die recoils, an arrow flies; a shield die steps up to catch it
              hop(el, delay, 10);
              if (blocked) {
                const catchPt = defPt ? { x: defPt.x + (from.x - defPt.x) * 0.35, y: defPt.y + (from.y - defPt.y) * 0.35 } : { x: from.x, y: CENTER.y };
                if (defEl && defPt) lunge(defEl, defPt, catchPt, { delay: delay + 60, duration: 900, contactAt: 0.4, scale: 1.15 });
                fly(el, anchor(catchPt), 'arrow', { delay: delay + 80, duration: 360, arc: -30, size: 48, onLand: () => {
                  sfx.block();
                  burst(anchor(catchPt), 'spark');
                } });
              } else {
                fly(el, hpO, 'arrow', { delay: delay + 80, duration: 420, arc: -60, size: 52, onLand: () => {
                  sfx.hit();
                  burst(hpO, 'blood');
                  shake(hpO);
                  tick(o);
                } });
              }
            }
          });
          // bonus hits from runes: a volley from the rune tablet
          const extra = Math.min(e.extraHits, 12);
          const start = e.hitDice.length * STAGGER + 300;
          const src = tabEl(e.p, state.players[e.p].pick?.power) ?? (e.hitDice.length ? dieEl(e.p, e.hitDice[0]) : hpP);
          if (extra) burst(src, 'rune', start - 200);
          for (let x = 0; x < extra; x++) {
            const k = e.hitDice.length + x;
            const blocked = isBlocked(k);
            const tgt = blocked ? (byDice ? dieEl(o, e.blockDice[k % byDice]) : hpO) : hpO;
            fly(src, tgt, melee ? 'axe' : 'arrow', {
              delay: start + x * EXTRA_STAGGER,
              duration: 520,
              arc: melee ? -50 : -100,
              size: 44,
              onLand: () => {
                if (blocked) {
                  sfx.block();
                  burst(tgt, 'spark');
                } else {
                  sfx.hit();
                  burst(hpO, 'blood');
                  shake(hpO);
                  tick(o);
                }
              },
            });
          }
          const t = timing(e);
          floatText(hpO, e.dmg ? `-${e.dmg}` : 'заблоковано', e.dmg ? 'loss' : 'muted', t.land);
          break;
        }

        case 'effect': {
          const def = POWERS[e.power];
          const t = tabEl(e.p, e.power) ?? hpP;
          castRune(t, centerScreen, def.rune, def.hue, true);
          if (e.kind === 'heal') {
            fly(anchor(CENTER), hpP, 'heal', { delay: 750, size: 48, onLand: () => burst(hpP, 'heal') });
            floatText(hpP, `+${e.amount}`, 'heal', 1000);
          } else {
            coins(anchor(CENTER), tokP, e.amount, 750);
            floatText(tokP, `+${e.amount}`, 'gain', 1000);
          }
          break;
        }

        case 'power': {
          const def = POWERS[e.power];
          const t = tabEl(e.p, e.power);
          castRune(t, centerScreen, def.rune, def.hue, e.ok);
          if (!e.ok) {
            setTimeout(() => sfx.fail(), 700);
            floatText(anchor(CENTER), 'бракує жетонів', 'muted', 800);
            break;
          }
          sfx.power();
          floatText(tokP, `-${e.cost}`, 'loss', 200);
          const c = anchor(CENTER);
          const amt = e.amount ?? 0;
          const go = 900;
          switch (e.power) {
            case 'thunder':
              if (amt) {
                for (let k = 0; k < amt; k++)
                  fly(c, hpO, 'bolt', { delay: go + k * 90, size: 56, arc: -10, duration: 380, onLand: () => (sfx.hit(), shake(hpO), burst(hpO, 'blood'), tick(o)) });
                floatText(hpO, `-${amt}`, 'loss', go + 600);
              }
              break;
            case 'apple':
              fly(c, hpP, 'heal', { delay: go, size: 52, onLand: () => burst(hpP, 'heal') });
              floatText(hpP, `+${amt}`, 'heal', go + 500);
              break;
            case 'skald':
            case 'offering':
              if (e.sacrificed) {
                floatText(hpP, `-${e.sacrificed}`, 'loss', 300);
                fly(hpP, c, 'heal', { size: 30, duration: 500 });
              }
              coins(c, tokP, amt, go);
              if (amt) floatText(tokP, `+${amt}`, 'gain', go + 500);
              break;
            case 'doom':
            case 'bloodpledge':
              if (e.sacrificed) floatText(hpP, `-${e.sacrificed}`, 'loss', 300);
              coins(tokO, c, amt, go, -40);
              if (amt) floatText(tokO, `-${amt}`, 'loss', go + 200);
              setTimeout(() => burst(c, 'blood'), go + 500);
              break;
            case 'trick':
              (e.targets ?? []).forEach((d, k) =>
                fly(c, dieEl(o, d), 'bolt', { delay: go + k * 160, size: 46, onLand: () => (sfx.hit(), burst(dieEl(o, d), 'spark'), shake(dieEl(o, d))) }),
              );
              break;
            case 'thief': {
              const ot = tabEl(o, state.players[o].pick?.power);
              fly(c, ot, 'bolt', { delay: go, size: 54, onLand: () => (sfx.hit(), burst(ot, 'spark'), shake(ot)) });
              break;
            }
            case 'might':
              state.players[o].dice.forEach((d, i) => {
                if (face(i, d)?.kind === 'helm') fly(c, dieEl(o, i), 'bolt', { delay: go, size: 40, onLand: () => shake(dieEl(o, i)) });
              });
              break;
            default:
              // passive boosts: the player's matching dice flare up
              state.players[e.p].dice.forEach((d, i) => {
                const k = face(i, d)?.kind;
                const hit =
                  (e.power === 'fury' && k === 'axe') ||
                  (e.power === 'hunt' && k === 'arrow') ||
                  (e.power === 'aim' && k === 'arrow') ||
                  (e.power === 'unbroken' && (k === 'helm' || k === 'shield')) ||
                  (e.power === 'plenty' && k === e.face) ||
                  (e.power === 'watch' && (k === 'helm' || k === 'shield')) ||
                  (e.power === 'grip' && k === 'axe');
                if (hit) {
                  hop(dieEl(e.p, i), go + i * 60, 14);
                  burst(dieEl(e.p, i), 'rune', go + i * 60);
                }
              });
          }
          break;
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state],
  );

  // ---------- Turn / phase banner ----------
  const [banner, setBanner] = useState<{ key: string; text: string } | null>(null);
  useEffect(() => {
    let text = '';
    if (state.phase === 'roll') {
      const fresh = state.players.every((p) => p.rolls === 0) && !state.players[state.turn].hasRolled;
      text = fresh ? `Раунд ${state.round} · ${state.players[state.turn].name}` : `Хід: ${state.players[state.turn].name}`;
    } else if (state.phase === 'favor') text = 'Час рун';
    else if (state.phase === 'resolve') text = 'Битва!';
    else return;
    setBanner({ key: `${state.phase}-${state.round}-${state.turn}-${Date.now()}`, text });
    const t = setTimeout(() => setBanner(null), 1600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.phase, state.round, state.turn]);

  // ---------- Rune picking ----------
  const pickerSeat: Seat | null = useMemo(() => {
    if (state.phase !== 'favor') return null;
    const order: Seat[] = [state.first, other(state.first)];
    for (const s of order) if (!state.players[s].pickDone && canAct(s)) return s;
    return null;
  }, [state, canAct]);
  const [sel, setSel] = useState<Pick | null>(null);
  useEffect(() => setSel(null), [pickerSeat, state.round]);

  // ---------- Roll phase ----------
  const turnP = state.players[state.turn];
  const myTurn = state.phase === 'roll' && canAct(state.turn);
  const lastRoll = turnP.rolls >= ROLLS_PER_ROUND;

  const doRoll = () => {
    sfx.roll(turnP.dice.filter((d) => !d.kept).length);
    dispatch({ type: 'roll', by: state.turn });
  };
  const doEnd = () => {
    sfx.clack();
    dispatch({ type: 'endTurn', by: state.turn });
  };

  const myTurnRef = useRef(myTurn);
  myTurnRef.current = myTurn;
  const lastSeen = useRef('');
  useEffect(() => {
    const key = state.players.map((p) => p.dice.map((d) => d.rollId).join(',')).join('|');
    if (lastSeen.current && key !== lastSeen.current && !myTurnRef.current) sfx.roll(6);
    lastSeen.current = key;
  });

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.code !== 'Space' && ev.code !== 'Enter') return;
      if ((ev.target as HTMLElement)?.tagName === 'INPUT') return;
      if (myTurn) {
        ev.preventDefault();
        if (!turnP.hasRolled) doRoll();
        else doEnd();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------- Rendering ----------
  const renderBowl = (s: Seat) => {
    const atBottom = s === bottom;
    const p = state.players[s];
    const active = state.phase === 'roll' && state.turn === s;
    const rollKey = p.dice.reduce((n, d) => n + d.rollId, 0);
    return (
      <div
        key={`bowl-${s}-${rollKey}`}
        className={`bowl ${active ? 'active' : ''} ${rollKey ? 'wobble' : ''}`}
        style={{ left: BOWL.x - BOWL.r, top: bowlY(atBottom) - BOWL.r, width: BOWL.r * 2, height: BOWL.r * 2 }}
      >
        <div className="bowl-inner" />
        {state.phase === 'roll' && p.dice.every((d) => d.face < 0) && (
          <div className="bowl-hint">{active ? (canAct(s) ? 'Кидай кістки' : `${p.name} кидає…`) : ''}</div>
        )}
        <div className={`roll-pips ${atBottom ? 'b' : 't'}`} title="Кидки цього раунду">
          {Array.from({ length: ROLLS_PER_ROUND }, (_, k) => (
            <span key={k} className={k < p.rolls ? 'used' : ''} />
          ))}
        </div>
      </div>
    );
  };

  const renderRow = (s: Seat) => {
    const atBottom = s === bottom;
    return (
      <div className={`keep-row ${state.phase === 'roll' && state.turn === s ? 'active' : ''}`} style={{ top: rowY(atBottom) - 46, left: ROW.x0 - 60, width: ROW.step * 6 + 22 }}>
        {DICE.map((_, i) => (
          <span key={i} className="slot" style={{ left: ROW.x0 + i * ROW.step - 36 - (ROW.x0 - 60) }} />
        ))}
      </div>
    );
  };

  const renderDice = (s: Seat) => {
    const atBottom = s === bottom;
    const p = state.players[s];
    return p.dice.map((d, i) => {
      const pl = placement(s, i, d.rollId, d.kept, atBottom);
      const clickable = state.phase === 'roll' && state.turn === s && canAct(s) && p.hasRolled && !d.kept && p.rolls < ROLLS_PER_ROUND;
      return (
        <Die3D
          key={`${s}-${i}`}
          index={i}
          die={d}
          x={pl.x}
          y={pl.y}
          rot={pl.rot}
          bowl={{ x: BOWL.x - DIE / 2, y: bowlY(atBottom) - DIE / 2 }}
          selected={d.selected}
          kept={d.kept}
          clickable={clickable}
          shattered={isBanned(s, i)}
          mark={markOf(s, i)}
          onClick={() => {
            sfx.select();
            dispatch({ type: 'toggle', by: s, die: i });
          }}
          onLanded={() => sfx.clack()}
          innerRef={(el) => {
            if (el) dieEls.current.set(`${s}:${i}`, el);
            else dieEls.current.delete(`${s}:${i}`);
          }}
        />
      );
    });
  };

  const renderBar = (s: Seat) => {
    const p = state.players[s];
    const atBottom = s === bottom;
    const revealed = resolving || state.phase === 'over';
    return (
      <div className={`bar ${atBottom ? 'bottom' : 'top'} ${state.phase === 'roll' && state.turn === s ? 'active' : ''}`}>
        <div className="who">
          <div className="name">{p.name}</div>
          <div className="sub">
            {state.phase === 'roll' && state.turn === s && 'кидає кістки'}
            {state.phase === 'favor' && (p.pickDone ? 'руну обрано' : 'обирає руну…')}
          </div>
        </div>
        <HealthStones ref={(el) => (hpEls.current[s] = el)} hp={hp(s)} />
        <TokenPile ref={(el) => (tokEls.current[s] = el)} n={tokens(s)} />
        <div className="bar-tablets">
          {p.powers.map((id) => {
            const chosen = revealed && p.pick?.power === id;
            return (
              <Tablet
                key={id}
                id={id}
                chosen={chosen}
                level={chosen ? p.pick!.level : null}
                glow={!!curEvent && (curEvent.t === 'power' || curEvent.t === 'effect') && curEvent.p === s && curEvent.power === id}
                dim={revealed && !!p.pick && p.pick.power !== id}
                ref={(el) => {
                  if (el) tabEls.current.set(`${s}:${id}`, el);
                }}
              />
            );
          })}
        </div>
      </div>
    );
  };

  const renderCenter = () => {
    if (state.phase === 'roll') {
      const n = turnP.name;
      return (
        <>
          <div className="phase-tag">
            Раунд {state.round} · кидок {Math.min(turnP.rolls + (turnP.hasRolled ? 0 : 1), 3)}/3
          </div>
          {myTurn ? (
            !turnP.hasRolled ? (
              <button className="btn primary big" onClick={doRoll}>
                {local ? `${n}: кинути` : 'Кинути кістки'}
              </button>
            ) : (
              <button className="btn primary big" onClick={doEnd}>
                {lastRoll ? 'Готово' : turnP.dice.some((d) => d.selected) ? 'Залишити вибрані' : 'Перекинути все'}
              </button>
            )
          ) : (
            <div className="waiting">Кидає {n}…</div>
          )}
          <div className="hint">
            {myTurn && turnP.hasRolled && !lastRoll && 'Клікни кубики в мисці, які хочеш залишити. Решту перекинеш.'}
            {myTurn && turnP.hasRolled && lastRoll && 'Останній кидок: усі кубики залишаються.'}
            {myTurn && !turnP.hasRolled && 'Пробіл: кинути / підтвердити'}
          </div>
        </>
      );
    }
    if (state.phase === 'favor') {
      return (
        <>
          <div className="phase-tag">Раунд {state.round} · руни</div>
          <div className="waiting">
            {pickerSeat === null ? 'Суперник обирає руну…' : local ? `${names[pickerSeat]} обирає руну. Інший, не дивись!` : 'Обери руну'}
          </div>
        </>
      );
    }
    if (resolving) {
      const done = !playing;
      const waitingOther = !local && state.players[bottom].continueReady;
      return (
        <>
          <div className="phase-tag">Раунд {state.round} · битва</div>
          <div className="caption" key={step}>
            {step < 0 && 'Руни розкрито!'}
            {curEvent && caption(curEvent, names)}
            {done && (state.winner === null ? 'Раунд завершено' : state.winner === 'draw' ? 'Обидва впали. Нічия!' : `${names[state.winner]} перемагає!`)}
          </div>
          {done &&
            (waitingOther ? (
              <div className="waiting">Чекаємо суперника…</div>
            ) : (
              <button
                className="btn primary"
                onClick={() => {
                  if (local) {
                    dispatch({ type: 'continue', by: 0 });
                    dispatch({ type: 'continue', by: 1 });
                  } else dispatch({ type: 'continue', by: bottom });
                }}
              >
                {state.winner === null ? 'Наступний раунд' : 'Далі'}
              </button>
            ))}
          {playing && (
            <button className="btn ghost small" onClick={() => setStep(state.events.length)}>
              Пропустити
            </button>
          )}
        </>
      );
    }
    return null;
  };

  const reveal = resolving && step < 0;
  const pickerP = pickerSeat !== null ? state.players[pickerSeat] : null;
  const projected = pickerP ? pickerP.tokens + pickerP.dice.reduce((n, d, i) => n + (face(i, d)?.gold ? 1 : 0), 0) : 0;
  const selDef = sel ? POWERS[sel.power] : null;

  return (
    <div className="board" ref={boardEl}>
      <div className="table" />
      {renderBar(top)}
      {renderBar(bottom)}
      {renderBowl(top)}
      {renderBowl(bottom)}
      {renderRow(top)}
      {renderRow(bottom)}
      <div className="center">{renderCenter()}</div>
      {netNote && <div className="net-note">{netNote}</div>}
      {banner && (
        <div key={banner.key} className="turn-banner">
          {banner.text}
        </div>
      )}
      {renderDice(top)}
      {renderDice(bottom)}

      {reveal && (
        <div className="reveal">
          {[top, bottom].map((s) => {
            const pk = state.players[s].pick;
            return (
              <div key={s} className={`reveal-side ${s === bottom ? 'b' : 't'}`}>
                <div className="reveal-name">{names[s]}</div>
                {pk ? (
                  <FavorCard id={pk.power} level={pk.level} compact />
                ) : (
                  <div className="card compact none">
                    <h4>без руни</h4>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {pickerSeat !== null && pickerP && (
        <div className="picker">
          <h2>{local ? `${names[pickerSeat]}, обери` : 'Обери'} руну на раунд</h2>
          <p className="muted">
            Жетони на момент бою: <b>{projected}</b> (з золотими гранями, якщо суперник не вкраде).
          </p>
          <div className="picker-cards">
            {pickerP.powers.map((id) => (
              <FavorCard
                key={id}
                id={id}
                compact
                selected={sel?.power === id}
                level={sel?.power === id ? sel.level : null}
                affordable={projected}
                onClick={() => {
                  if (sel?.power !== id) {
                    sfx.select();
                    setSel({ power: id, level: 0, x: 0 });
                  }
                }}
                onPickLevel={(level) => {
                  sfx.select();
                  setSel((s) => ({ power: id, level, x: s?.power === id ? s.x : 0 }));
                }}
              />
            ))}
          </div>
          {selDef?.sacrifice && sel && (
            <label className="sacrifice">
              Пожертвувати здоровʼя: <b>{sel.x ?? 0}</b> ♥
              <input
                type="range"
                min={0}
                max={Math.max(0, Math.min(MAX_HP, pickerP.hp - 1))}
                value={sel.x ?? 0}
                onChange={(e) => setSel({ ...sel, x: Number(e.target.value) })}
              />
            </label>
          )}
          <div className="picker-actions">
            <button className="btn ghost" onClick={() => dispatch({ type: 'pick', by: pickerSeat, pick: null })}>
              Без руни
            </button>
            <button
              className="btn primary"
              disabled={!sel}
              onClick={() => {
                sfx.power();
                dispatch({ type: 'pick', by: pickerSeat, pick: sel });
              }}
            >
              Закликати
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
