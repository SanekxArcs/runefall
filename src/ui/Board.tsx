import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DICE, FaceKind, MAX_HP, POWERS, PowerId, ROLLS_PER_ROUND } from '../engine/data';
import { Action, GameState, Pick, ResolveEvent, Seat, face, other } from '../engine/engine';
import { Die3D, Mark } from './Die3D';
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

const EVENT_MS: Record<ResolveEvent['t'], number> = { gold: 1300, power: 1700, clash: 1900, steal: 1400, effect: 1300 };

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
    const ms = step < 0 ? 2000 : EVENT_MS[state.events[step].t];
    if (step >= 0) {
      setLanded(false);
      const l = setTimeout(() => setLanded(true), 700);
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

  const shown = useMemo(() => {
    if (!playing) return null;
    if (step < 0) return state.before;
    if (landed) return state.events[step];
    return step > 0 ? state.events[step - 1] : state.before;
  }, [playing, step, landed, state]);

  const hp = (s: Seat) => (shown ? shown.hp[s] : state.players[s].hp);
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
      const o = other(e.p);
      const hpO = hpEls.current[o];
      const hpP = hpEls.current[e.p];
      const tokP = tokEls.current[e.p];
      const tokO = tokEls.current[o];
      const coins = (from: Element | null, to: Element | null, n: number, delay = 0) => {
        for (let k = 0; k < Math.min(n, 8); k++) fly(from, to, 'coin', { delay: delay + k * 110, size: 32, arc: -70, onLand: () => sfx.coin() });
      };
      switch (e.t) {
        case 'gold':
          e.dice.forEach((d, k) => fly(dieEl(e.p, d), tokP, 'coin', { delay: k * 120, size: 34, arc: -40, onLand: () => sfx.coin() }));
          floatText(tokP, `+${e.amount}`, 'gain', 700);
          break;
        case 'steal':
          sfx.steal();
          if (!e.amount) floatText(tokO, 'порожньо', 'muted', 200);
          coins(tokO, tokP, e.amount);
          if (e.amount) {
            floatText(tokO, `-${e.amount}`, 'loss', 300);
            floatText(tokP, `+${e.amount}`, 'gain', 800);
          }
          break;
        case 'clash': {
          const pickTab = tabEl(e.p, state.players[e.p].pick?.power);
          const hits: (HTMLElement | null)[] = [
            ...e.hitDice.map((d) => dieEl(e.p, d)),
            ...Array.from({ length: e.extraHits }, (_, k) => (e.hitDice.length ? dieEl(e.p, e.hitDice[k % e.hitDice.length]) : pickTab ?? hpP)),
          ];
          const byDice = Math.min(e.blockDice.length, e.blocked);
          hits.forEach((src, k) => {
            const blocked = k < e.blocked;
            const target = blocked
              ? k < byDice
                ? dieEl(o, e.blockDice[k])
                : e.blockDice.length
                  ? dieEl(o, e.blockDice[k % e.blockDice.length])
                  : hpO
              : hpO;
            fly(src, target, e.kind === 'melee' ? 'axe' : 'arrow', {
              delay: k * 120,
              duration: 620,
              arc: e.kind === 'melee' ? -40 : -110,
              onLand: () => {
                if (blocked) {
                  sfx.block();
                  burst(target, 'spark');
                } else {
                  sfx.hit();
                  burst(target, 'blood');
                  shake(hpO);
                }
              },
            });
          });
          const after = 650 + hits.length * 120;
          floatText(hpO, e.dmg ? `-${e.dmg}` : 'заблоковано', e.dmg ? 'loss' : 'muted', after);
          break;
        }
        case 'effect': {
          const t = tabEl(e.p, e.power) ?? hpP;
          burst(t, 'rune');
          if (e.kind === 'heal') {
            fly(t, hpP, 'heal', { delay: 200, size: 40, onLand: () => burst(hpP, 'heal') });
            floatText(hpP, `+${e.amount}`, 'heal', 800);
          } else {
            coins(t, tokP, e.amount, 200);
            floatText(tokP, `+${e.amount}`, 'gain', 800);
          }
          break;
        }
        case 'power': {
          const t = tabEl(e.p, e.power);
          if (!e.ok) {
            sfx.fail();
            floatText(t, 'бракує жетонів', 'muted', 100);
            break;
          }
          sfx.power();
          burst(t, 'rune');
          floatText(t, `-${e.cost}`, 'loss', 100);
          const amt = e.amount ?? 0;
          switch (e.power) {
            case 'thunder':
              if (amt) {
                fly(t, hpO, 'bolt', { delay: 300, size: 64, arc: -20, onLand: () => (sfx.hit(), shake(hpO), burst(hpO, 'blood')) });
                floatText(hpO, `-${amt}`, 'loss', 900);
              }
              break;
            case 'apple':
              fly(t, hpP, 'heal', { delay: 300, size: 44, onLand: () => burst(hpP, 'heal') });
              floatText(hpP, `+${amt}`, 'heal', 900);
              break;
            case 'skald':
            case 'offering':
              if (e.sacrificed) floatText(hpP, `-${e.sacrificed}`, 'loss', 200);
              coins(t, tokP, amt, 300);
              if (amt) floatText(tokP, `+${amt}`, 'gain', 900);
              break;
            case 'doom':
            case 'bloodpledge':
              if (e.sacrificed) floatText(hpP, `-${e.sacrificed}`, 'loss', 200);
              coins(tokO, t, amt, 300);
              if (amt) floatText(tokO, `-${amt}`, 'loss', 500);
              break;
            case 'trick':
              (e.targets ?? []).forEach((d, k) =>
                fly(t, dieEl(o, d), 'bolt', { delay: 300 + k * 150, size: 46, onLand: () => (sfx.hit(), burst(dieEl(o, d), 'spark')) }),
              );
              break;
            case 'thief': {
              const ot = tabEl(o, state.players[o].pick?.power);
              fly(t, ot, 'bolt', { delay: 300, size: 50, onLand: () => (sfx.hit(), burst(ot, 'spark')) });
              break;
            }
          }
          break;
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state],
  );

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
    <div className="board">
      <div className="table" />
      {renderBar(top)}
      {renderBar(bottom)}
      {renderBowl(top)}
      {renderBowl(bottom)}
      {renderRow(top)}
      {renderRow(bottom)}
      <div className="center">{renderCenter()}</div>
      {netNote && <div className="net-note">{netNote}</div>}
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
