import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DICE, POWERS, PowerId, ROLLS_PER_ROUND } from '../engine/data';
import { Action, GameState, Pick, ResolveEvent, Seat, face, other } from '../engine/engine';
import { Die3D, Mark } from './Die3D';
import { burst, floatText, fly, shake } from './fx';
import { HealthStones, Tablet, TokenPile } from './parts';
import { sfx } from './sound';

interface Props {
  state: GameState;
  bottom: Seat;
  canAct: (s: Seat) => boolean;
  dispatch: (a: Action) => void;
  local: boolean;
  netNote?: string;
}

const hash = (n: number) => {
  let x = (n ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
};

const SLOT = (i: number) => 9.5 + i * 16.2;

function diePlacement(seat: Seat, i: number, rollId: number, kept: boolean, atBottom: boolean) {
  if (kept) return { x: `calc(${SLOT(i)}% - 31px)`, y: atBottom ? 158 : 16, rot: ((hash(seat * 31 + i) % 9) - 4) };
  const h = hash(seat * 100003 + i * 9973 + rollId * 7919);
  const jitter = ((h % 1000) / 1000 - 0.5) * 7;
  const yr = (h >>> 10) % 70;
  const rot = ((h >>> 4) % 50) - 25;
  return { x: `calc(${SLOT(i) + jitter}% - 31px)`, y: atBottom ? 10 + yr : 98 + yr, rot };
}

const EVENT_MS: Record<ResolveEvent['t'], number> = { gold: 1300, power: 1700, clash: 1900, steal: 1400 };

const kindWord = (k: 'melee' | 'ranged') => (k === 'melee' ? 'Сокири' : 'Стріли');

function caption(e: ResolveEvent, names: [string, string]): string {
  const n = names[e.p];
  const o = names[other(e.p)];
  switch (e.t) {
    case 'gold':
      return `${n}: золоті грані дають +${e.amount} жетон${e.amount > 1 ? (e.amount < 5 ? 'и' : 'ів') : ''}`;
    case 'steal':
      return e.amount ? `${n} краде ${e.amount} жетон${e.amount > 1 ? (e.amount < 5 ? 'и' : 'ів') : ''} у ${o}` : `${n} тягнеться по жетони, але в ${o} порожньо`;
    case 'clash': {
      const hits = e.hitDice.length + e.extraHits;
      const parts = [`${kindWord(e.kind)} ${n}: ${hits}`];
      if (e.blocked) parts.push(`${e.blocked} заблоковано`);
      if (e.pierced) parts.push(`${e.pierced} крізь щити`);
      if (e.absorbed) parts.push(`${e.absorbed} поглинув лід`);
      parts.push(e.dmg ? `${o} втрачає ${e.dmg}` : 'без шкоди');
      return parts.join(' · ');
    }
    case 'power': {
      const def = POWERS[e.power];
      if (!e.ok) return `${n}: ${def.name} не спрацювала, бракує жетонів (треба ${e.cost})`;
      const v = def.values[e.level];
      switch (e.power) {
        case 'shatter':
          return `${n}: ${def.name} розколює ${e.targets?.length ?? 0} кубик(и) ${o}`;
        case 'serpent':
          return `${n}: ${def.name} краде ${e.amount} жетон(и)`;
        case 'ironoath':
          return `${n}: ${def.name}, +${v} шолом і +${v} щит`;
        case 'berserk':
          return `${n}: ${def.name}, +${v} сокир`;
        case 'volley':
          return `${n}: ${def.name}, ${v} стріл летять крізь щити`;
        case 'frostward':
          return `${n}: ${def.name} поглине до ${v} шкоди`;
        case 'thunder':
          return `${n}: ${def.name} б'є ${o} на ${e.amount}`;
        case 'mead':
          return `${n}: ${def.name} лікує ${e.amount}`;
        case 'laststand':
          return e.amount ? `${n}: ${def.name} повертає ${e.amount} шкоди` : `${n}: ${def.name}, ран не було`;
        case 'tithe':
          return `${n}: ${def.name}, +${e.amount} жетонів`;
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
  const centerEl = useRef<HTMLDivElement>(null);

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
    const ms = step < 0 ? 1900 : EVENT_MS[state.events[step].t];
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

  const shatterAt = state.events.findIndex((e) => e.t === 'power' && e.power === 'shatter' && e.ok);
  const isShattered = (s: Seat, i: number) => {
    if (!state.shattered[s].includes(i)) return false;
    if (!resolving) return true;
    return !playing || (step >= 0 && shatterAt >= 0 && step >= shatterAt && landed) || step > shatterAt;
  };

  const markOf = (s: Seat, i: number): Mark => {
    const e = curEvent;
    if (!e) return null;
    if (e.t === 'gold' && e.p === s && e.dice.includes(i)) return 'gold';
    if (e.t === 'steal' && e.p === s && e.dice.includes(i)) return 'steal';
    if (e.t === 'power' && e.power === 'shatter' && e.p !== s && e.targets?.includes(i)) return 'target';
    if (e.t === 'clash') {
      if (e.p === s && e.hitDice.includes(i)) return 'attack';
      if (e.p !== s) {
        const used = e.blockDice.slice(0, Math.min(e.blockDice.length, e.blocked));
        if (used.includes(i)) return 'block';
      }
    }
    return null;
  };

  const dieEl = (s: Seat, i: number) => dieEls.current.get(`${s}:${i}`) ?? null;
  const tabEl = (s: Seat, id?: PowerId) => (id ? tabEls.current.get(`${s}:${id}`) ?? null : null);

  const runFx = useCallback(
    (e: ResolveEvent) => {
      const o = other(e.p);
      const hpO = hpEls.current[o];
      const hpP = hpEls.current[e.p];
      const tokP = tokEls.current[e.p];
      const tokO = tokEls.current[o];
      switch (e.t) {
        case 'gold':
          e.dice.forEach((d, k) => fly(dieEl(e.p, d), tokP, 'coin', { delay: k * 120, size: 34, arc: -40, onLand: () => sfx.coin() }));
          floatText(tokP, `+${e.amount}`, 'gain', 700);
          break;
        case 'steal':
          sfx.steal();
          if (!e.amount) floatText(tokO, 'порожньо', 'muted', 200);
          for (let k = 0; k < e.amount; k++) fly(tokO, tokP, 'coin', { delay: k * 140, size: 34, arc: -90, onLand: () => sfx.coin() });
          if (e.amount) {
            floatText(tokO, `-${e.amount}`, 'loss', 300);
            floatText(tokP, `+${e.amount}`, 'gain', 800);
          }
          break;
        case 'clash': {
          const hits: (HTMLElement | null)[] = [
            ...e.hitDice.map((d) => dieEl(e.p, d)),
            ...Array.from({ length: e.extraHits }, () => tabEl(e.p, state.players[e.p].pick?.power) ?? hpP),
          ];
          const byDice = Math.min(e.blockDice.length, e.blocked);
          hits.forEach((src, k) => {
            const blocked = k < e.blocked;
            const target = blocked ? (k < byDice ? dieEl(o, e.blockDice[k]) : tabEl(o, state.players[o].pick?.power) ?? hpO) : hpO;
            fly(src, target, e.kind === 'melee' ? 'axe' : 'arrow', {
              delay: k * 130,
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
          if (e.dmg) floatText(hpO, `-${e.dmg}`, 'loss', 650 + hits.length * 130);
          else floatText(hpO, 'заблоковано', 'muted', 650 + hits.length * 130);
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
          if (e.power === 'thunder' || e.power === 'laststand') {
            if (amt) {
              fly(t, hpO, 'bolt', { delay: 300, size: 60, arc: -20, onLand: () => (sfx.hit(), shake(hpO), burst(hpO, 'blood')) });
              floatText(hpO, `-${amt}`, 'loss', 900);
            }
          } else if (e.power === 'mead') {
            fly(t, hpP, 'heal', { delay: 300, size: 44, onLand: () => burst(hpP, 'heal') });
            floatText(hpP, `+${amt}`, 'heal', 900);
          } else if (e.power === 'serpent' || e.power === 'tithe') {
            const from = e.power === 'serpent' ? tokO : t;
            for (let k = 0; k < Math.min(amt, 8); k++) fly(from, tokP, 'coin', { delay: 250 + k * 110, size: 32, onLand: () => sfx.coin() });
            if (amt) floatText(tokP, `+${amt}`, 'gain', 900);
          } else if (e.power === 'shatter') {
            (e.targets ?? []).forEach((d, k) => fly(t, dieEl(o, d), 'bolt', { delay: 300 + k * 150, size: 46, onLand: () => (sfx.hit(), burst(dieEl(o, d), 'spark')) }));
          }
          break;
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state],
  );

  // ---------- Favor (rune) picking ----------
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

  // Rolls made by the other side (online) still need the clatter.
  const lastSeen = useRef('');
  useEffect(() => {
    const key = state.players.map((p) => p.dice.map((d) => d.rollId).join(',')).join('|');
    if (lastSeen.current && key !== lastSeen.current && !myTurnRef.current) sfx.roll(6);
    lastSeen.current = key;
  });
  const myTurnRef = useRef(myTurn);
  myTurnRef.current = myTurn;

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
  const renderHalf = (s: Seat) => {
    const atBottom = s === bottom;
    const p = state.players[s];
    const active = state.phase === 'roll' && state.turn === s;
    return (
      <div className={`half ${atBottom ? 'bottom' : 'top'} ${active ? 'active' : ''}`}>
        <div className="field" />
        <div className="keep-row">
          {DICE.map((_, i) => (
            <span key={i} className="slot" style={{ left: `calc(${SLOT(i)}% - 33px)` }} />
          ))}
        </div>
        {p.dice.map((d, i) => {
          const pl = diePlacement(s, i, d.rollId, d.kept, atBottom);
          const clickable = state.phase === 'roll' && state.turn === s && canAct(s) && p.hasRolled && !d.kept && p.rolls < ROLLS_PER_ROUND;
          return (
            <Die3D
              key={i}
              index={i}
              die={d}
              x={pl.x}
              y={pl.y}
              rot={pl.rot}
              fromTop={!atBottom}
              selected={d.selected}
              kept={d.kept}
              clickable={clickable}
              shattered={isShattered(s, i)}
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
        })}
        {state.phase === 'roll' && p.dice.every((d) => d.face < 0) && (
          <div className="field-hint">{active ? (canAct(s) ? 'Кидай кістки' : `${p.name} готується кинути…`) : ''}</div>
        )}
        <div className="roll-pips" title="Кидки цього раунду">
          {Array.from({ length: ROLLS_PER_ROUND }, (_, k) => (
            <span key={k} className={k < p.rolls ? 'used' : ''} />
          ))}
        </div>
      </div>
    );
  };

  const renderBar = (s: Seat) => {
    const p = state.players[s];
    const atBottom = s === bottom;
    const hidePick = state.phase === 'favor' && !(local ? false : canAct(s));
    const revealed = resolving || state.phase === 'over';
    const projected = p.tokens + p.dice.reduce((n, d, i) => n + (face(i, d)?.gold ? 1 : 0), 0);
    return (
      <div className={`bar ${atBottom ? 'bottom' : 'top'} ${state.phase === 'roll' && state.turn === s ? 'active' : ''}`}>
        <div className="who">
          <div className="name">{p.name}</div>
          <div className="sub">
            {state.phase === 'roll' && state.turn === s && 'кидає кістки'}
            {state.phase === 'favor' && (p.pickDone ? 'руну обрано' : 'обирає руну…')}
            {state.phase === 'favor' && !hidePick && !p.pickDone && canAct(s) && ` · жетони до бою: ${projected}`}
          </div>
        </div>
        <HealthStones ref={(el) => (hpEls.current[s] = el)} hp={hp(s)} flip={!atBottom} />
        <TokenPile ref={(el) => (tokEls.current[s] = el)} n={tokens(s)} />
        <div className="bar-tablets">
          {p.powers.map((id) => {
            const chosen = p.pick?.power === id && (revealed || (canAct(s) && !local) || (local && false));
            return (
              <Tablet
                key={id}
                id={id}
                chosen={chosen}
                glow={!!curEvent && curEvent.t === 'power' && curEvent.p === s && curEvent.power === id}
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
        <div className="center-row">
          <div className="phase-tag">Раунд {state.round} · кидок {Math.min(turnP.rolls + (turnP.hasRolled ? 0 : 1), 3)}/3</div>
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
            <div className="waiting">Хід: {n}…</div>
          )}
          <div className="hint">
            {myTurn && turnP.hasRolled && !lastRoll && 'Клікни кубики, які хочеш залишити. Решту кинеш наступного разу.'}
            {myTurn && turnP.hasRolled && lastRoll && 'Останній кидок: усі кубики залишаються.'}
            {myTurn && !turnP.hasRolled && 'Пробіл = кинути / підтвердити'}
          </div>
        </div>
      );
    }
    if (state.phase === 'favor') {
      return (
        <div className="center-row">
          <div className="phase-tag">Раунд {state.round} · руни богів</div>
          <div className="waiting">
            {pickerSeat === null ? 'Суперник обирає руну…' : local ? `${names[pickerSeat]} обирає руну (інший, не дивись!)` : 'Обери руну'}
          </div>
        </div>
      );
    }
    if (resolving) {
      const done = !playing;
      const me = state.players[bottom];
      const waitingOther = !local && me.continueReady;
      return (
        <div className="center-row">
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
        </div>
      );
    }
    return null;
  };

  const reveal = resolving && step < 0;

  return (
    <div className="board">
      {renderBar(top)}
      {renderHalf(top)}
      <div className="center" ref={centerEl}>
        <div className="center-band" />
        {renderCenter()}
        {netNote && <div className="net-note">{netNote}</div>}
      </div>
      {renderHalf(bottom)}
      {renderBar(bottom)}

      {reveal && (
        <div className="reveal">
          {[top, bottom].map((s) => {
            const pk = state.players[s].pick;
            return (
              <div key={s} className={`reveal-side ${s === bottom ? 'b' : 't'}`}>
                <div className="reveal-name">{names[s]}</div>
                {pk ? (
                  <Tablet id={pk.power} size="lg" selectedLevel={pk.level} />
                ) : (
                  <div className="tablet lg back none">
                    <div className="rune">—</div>
                    <div className="t-name">без руни</div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {pickerSeat !== null && (
        <div className="picker">
          <div className="picker-card">
            <h2>
              {local ? `${names[pickerSeat]}, ` : ''}обери руну на цей раунд
            </h2>
            <p className="muted">
              Ціну платиш у фазі бою. Жетони за золоті грані прийдуть до того, тож зараз у тебе буде{' '}
              <b>
                {state.players[pickerSeat].tokens +
                  state.players[pickerSeat].dice.reduce((n, d, i) => n + (face(i, d)?.gold ? 1 : 0), 0)}
              </b>{' '}
              (якщо суперник не вкраде).
            </p>
            <div className="picker-tablets">
              {state.players[pickerSeat].powers.map((id) => (
                <Tablet
                  key={id}
                  id={id}
                  size="lg"
                  chosen={sel?.power === id}
                  selectedLevel={sel?.power === id ? sel.level : null}
                  affordable={
                    state.players[pickerSeat].tokens +
                    state.players[pickerSeat].dice.reduce((n, d, i) => n + (face(i, d)?.gold ? 1 : 0), 0)
                  }
                  onPickLevel={(level) => {
                    sfx.select();
                    setSel({ power: id, level });
                  }}
                />
              ))}
            </div>
            <div className="picker-actions">
              <button
                className="btn ghost"
                onClick={() => {
                  dispatch({ type: 'pick', by: pickerSeat, pick: null });
                }}
              >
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
                Закликати руну
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
