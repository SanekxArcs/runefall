import { useEffect, useMemo, useRef, useState } from 'react';
import { FaceKind, MAX_HP, POWERS, PowerId, ROLLS_PER_ROUND } from '../engine/data';
import { Action, GameState, Pick, ResolveEvent, Seat, face, other } from '../engine/engine';
import { Focus, Insets, Mark, Scene3D, SyncInfo } from '../three/Scene3D';
import { simulateRoll } from '../three/physics';
import { TokenGlyph } from './icons';
import { FavorCard } from './parts';
import { sfx } from './sound';

interface Props {
  state: GameState;
  /** The seat this screen belongs to (online), or seat 0 in hotseat. */
  bottom: Seat;
  canAct: (s: Seat) => boolean;
  dispatch: (a: Action) => void;
  local: boolean;
  netNote?: string;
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
  const names: [string, string] = [state.players[0].name, state.players[1].name];
  const hostEl = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene3D | null>(null);

  // ---------- Resolution playback ----------
  const [stepState, setStep] = useState(Infinity);
  const [landed, setLanded] = useState(true);
  /** Damage already shown mid-event, one gem per hit. */
  const [ticks, setTicks] = useState<[number, number]>([0, 0]);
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
    const step = stepState;
    if (!resolving || step === Infinity) return;
    if (step >= state.events.length) return;
    if (step < 0) {
      const t = setTimeout(() => setStep(0), 2200);
      return () => clearTimeout(t);
    }
    const e = state.events[step];
    const tm = timing(e);
    setLanded(false);
    setTicks([0, 0]);
    const l = setTimeout(() => setLanded(true), tm.land);
    scene.current?.playEvent(e, state, (seat) =>
      setTicks((t) => {
        const c: [number, number] = [t[0], t[1]];
        c[seat] += 1;
        return c;
      }),
    );
    const t = setTimeout(() => setStep((x) => x + 1), tm.total);
    return () => {
      clearTimeout(t);
      clearTimeout(l);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepState, resolving]);

  // The first render of a new battle comes before the effect above resets the step:
  // treat it as the reveal already, so the board never flashes the round's final numbers.
  const fresh = resolving && playedRound.current !== state.round;
  const step = fresh ? -1 : stepState;
  const playing = resolving && step < state.events.length;
  const curEvent = playing && step >= 0 ? state.events[step] : null;

  const shown = useMemo(() => {
    if (!playing) return null;
    if (step < 0) return state.before;
    if (landed) return state.events[step];
    return step > 0 ? state.events[step - 1] : state.before;
  }, [playing, step, landed, state]);

  const prevSnap = playing && step >= 0 ? (step > 0 ? state.events[step - 1] : state.before) : null;
  const hp = (s: Seat) => {
    if (!shown) return state.players[s].hp;
    if (!landed && prevSnap && curEvent) {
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
    const t = setTimeout(() => setBanner(null), 1700);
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
  const [pickerOpen, setPickerOpen] = useState(true);
  useEffect(() => setPickerOpen(true), [pickerSeat, state.round]);

  // ---------- Whose side of the table we look from ----------
  // Hotseat: the table turns to whoever acts. Online: always your own side.
  const [view, setView] = useState<Seat>(bottom);
  useEffect(() => {
    if (!local) return setView(bottom);
    if (state.phase === 'roll') setView(state.turn);
    else if (state.phase === 'favor' && pickerSeat !== null) setView(pickerSeat);
  }, [local, bottom, state.phase, state.turn, pickerSeat]);
  const top = other(view);

  // ---------- Roll phase ----------
  const turnP = state.players[state.turn];
  const myTurn = state.phase === 'roll' && canAct(state.turn);
  const lastRoll = turnP.rolls >= ROLLS_PER_ROUND;

  // dice are tumbling: hold off interaction until they settle
  const [rollBusy, setRollBusy] = useState(false);
  const seenAnim = useRef(state.rollAnim?.id ?? null);
  useEffect(() => {
    const a = state.rollAnim;
    if (!a || a.id === seenAnim.current) return;
    seenAnim.current = a.id;
    setRollBusy(true);
    const t = setTimeout(() => setRollBusy(false), (a.frames.length / a.fps) * 1000 + 450);
    return () => {
      clearTimeout(t);
      setRollBusy(false);
    };
  }, [state.rollAnim]);

  const doRoll = () => {
    if (rollBusy) return;
    const free = turnP.dice.map((d, i) => (d.kept ? -1 : i)).filter((i) => i >= 0);
    const out = simulateRoll(state.turn, free);
    dispatch({ type: 'roll', by: state.turn, result: { faces: out.faces, poses: out.poses }, anim: out.anim });
  };
  const doEnd = () => {
    if (rollBusy) return;
    sfx.clack();
    dispatch({ type: 'endTurn', by: state.turn });
  };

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

  // ---------- Card viewer (tap a tablet) ----------
  const [viewCard, setViewCard] = useState<{ seat: Seat; id: PowerId } | null>(null);

  // ---------- 3D scene ----------
  const revealed = resolving || state.phase === 'over';
  const info: SyncInfo = {
    hp: [hp(0), hp(1)],
    tokens: [tokens(0), tokens(1)],
    marks: markOf,
    banned: isBanned,
    chosen: (s) => {
      const p = state.players[s];
      if (revealed && p.pick) return p.pick;
      if (s === pickerSeat && sel) return sel;
      return null;
    },
  };
  const clickable = (s: Seat, i: number) => {
    const p = state.players[s];
    const d = p.dice[i];
    return state.phase === 'roll' && state.turn === s && canAct(s) && p.hasRolled && !d.kept && p.rolls < ROLLS_PER_ROUND && !rollBusy;
  };
  const latest = useRef({ clickable, dispatch, setViewCard });
  latest.current = { clickable, dispatch, setViewCard };

  const firstSync = useRef(true);
  useEffect(() => {
    const sc = new Scene3D(hostEl.current!, {
      isDieClickable: (s, i) => latest.current.clickable(s, i),
      onDieClick: (s, i) => {
        sfx.select();
        latest.current.dispatch({ type: 'toggle', by: s, die: i });
      },
      onTabletClick: (s, id) => {
        sfx.select();
        latest.current.setViewCard({ seat: s, id });
      },
    });
    sc.skipRoll(state.rollAnim?.id);
    sc.setView(view, false);
    scene.current = sc;
    firstSync.current = true;
    if (import.meta.env.DEV) (window as unknown as { __scene: Scene3D }).__scene = sc;
    return () => {
      sc.dispose();
      scene.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    scene.current?.sync(state, info, firstSync.current);
    firstSync.current = false;
  });
  useEffect(() => {
    scene.current?.setView(view);
  }, [view]);

  // Camera framing: zoom in on the bowl while someone is rolling, on the kept dice
  // while a rune is being chosen, and show the whole table otherwise.
  const pickerEl = useRef<HTMLDivElement>(null);
  const rolling = state.phase === 'roll' && (turnP.hasRolled || rollBusy);
  const framingRows = state.phase === 'favor' && pickerSeat !== null && pickerOpen;
  useEffect(() => {
    const sc = scene.current;
    if (!sc) return;
    if (rolling) return sc.setFocus({ kind: 'bowl', seat: state.turn });
    if (!framingRows) return sc.setFocus({ kind: 'all' });
    const apply = () => {
      const el = pickerEl.current;
      const host = hostEl.current;
      if (!el || !host) return;
      const r = el.getBoundingClientRect();
      const b = host.getBoundingClientRect();
      const hud: Partial<Insets> = {};
      // bottom sheet on phones, side panel on wider screens
      if (r.width > b.width * 0.8) hud.bottom = Math.max(0, b.bottom - r.top) + 6;
      else hud.left = Math.max(0, r.right - b.left) + 10;
      if (hud.left !== undefined) hud.right = 20;
      const f: Focus = { kind: 'rows' };
      sc.setFocus(f, hud);
    };
    apply();
    const obs = new ResizeObserver(apply);
    if (pickerEl.current) obs.observe(pickerEl.current);
    return () => obs.disconnect();
  }, [rolling, framingRows, state.turn]);

  // ---------- HUD ----------
  const renderPlate = (s: Seat, pos: 'top' | 'bottom') => {
    const p = state.players[s];
    const active = (state.phase === 'roll' && state.turn === s) || (state.phase === 'favor' && !p.pickDone);
    let sub = '';
    if (state.phase === 'roll') sub = state.turn === s ? 'кидає кістки' : p.rolls >= ROLLS_PER_ROUND ? 'готово' : '';
    if (state.phase === 'favor') sub = p.pickDone ? 'руну обрано' : 'обирає руну…';
    const pk = revealed ? p.pick : null;
    return (
      <div className={`plate ${pos} ${active ? 'active' : ''}`}>
        <div className="plate-name">
          {p.name}
          {state.first === s && <span className="first-mark" title="Ходить першим цього раунду">ᛟ</span>}
        </div>
        <div className="plate-stats">
          <span className="st hp" title="Здоровʼя">
            <i className="gem-ico" />
            {hp(s)}
          </span>
          <span className="st tk" title="Жетони">
            <TokenGlyph />
            {tokens(s)}
          </span>
          <span className="pips" title="Кидки цього раунду">
            {Array.from({ length: ROLLS_PER_ROUND }, (_, k) => (
              <i key={k} className={k < p.rolls ? 'used' : ''} />
            ))}
          </span>
        </div>
        {pk ? (
          <button className="plate-sub link" onClick={() => setViewCard({ seat: s, id: pk.power })}>
            {POWERS[pk.power].rune} {POWERS[pk.power].name} · рівень {pk.level + 1}
          </button>
        ) : (
          sub && <div className="plate-sub">{sub}</div>
        )}
      </div>
    );
  };

  const renderDock = () => {
    if (state.phase === 'roll') {
      const n = turnP.name;
      const selected = turnP.dice.some((d) => d.selected);
      return (
        <>
          <div className="phase-tag">
            Раунд {state.round} · кидок {Math.min(turnP.rolls + (turnP.hasRolled ? 0 : 1), 3)}/3
          </div>
          {myTurn ? (
            !turnP.hasRolled ? (
              <button className="btn primary big" onClick={doRoll} disabled={rollBusy}>
                {local ? `${n}: кинути` : 'Кинути кістки'}
              </button>
            ) : (
              <button className="btn primary big" onClick={doEnd} disabled={rollBusy}>
                {lastRoll ? 'Готово' : selected ? 'Залишити вибрані' : 'Перекинути все'}
              </button>
            )
          ) : (
            <div className="waiting">Кидає {n}…</div>
          )}
          <div className="hint">
            {myTurn && rollBusy && 'Кістки котяться…'}
            {myTurn && !rollBusy && turnP.hasRolled && !lastRoll && 'Тапни кубики в мисці, які залишаєш. Решту перекинеш.'}
            {myTurn && !rollBusy && turnP.hasRolled && lastRoll && 'Останній кидок: усі кубики залишаються.'}
            {myTurn && !turnP.hasRolled && !rollBusy && 'Пробіл: кинути / підтвердити'}
          </div>
        </>
      );
    }
    if (state.phase === 'favor') {
      return (
        <>
          <div className="phase-tag">Раунд {state.round} · руни</div>
          {pickerSeat === null ? (
            <div className="waiting">Суперник обирає руну…</div>
          ) : (
            !pickerOpen && (
              <button className="btn primary" onClick={() => setPickerOpen(true)}>
                Обрати руну
              </button>
            )
          )}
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
  const vcPick = viewCard ? state.players[viewCard.seat].pick : null;
  const vcLevel = viewCard && revealed && vcPick?.power === viewCard.id ? vcPick.level : viewCard && sel?.power === viewCard.id && viewCard.seat === pickerSeat ? sel.level : null;

  return (
    <div className="board3d">
      <div className="scene-host" ref={hostEl} />
      {renderPlate(top, 'top')}
      {renderPlate(view, 'bottom')}
      <div className={`dock ${state.phase}`}>{renderDock()}</div>
      {netNote && <div className="net-note">{netNote}</div>}
      {banner && (
        <div key={banner.key} className="turn-banner">
          {banner.text}
        </div>
      )}

      {reveal && (
        <div className="reveal">
          {[top, view].map((s) => {
            const pk = state.players[s].pick;
            return (
              <div key={s} className={`reveal-side ${s === view ? 'b' : 't'}`}>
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

      {pickerSeat !== null && pickerP && pickerOpen && (
        <div className="picker" ref={pickerEl}>
          <button className="picker-hide" title="Подивитись на стіл" onClick={() => setPickerOpen(false)}>
            ▾
          </button>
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

      {viewCard && (
        <div className="card-modal" onClick={() => setViewCard(null)}>
          <div className="card-modal-inner" onClick={(e) => e.stopPropagation()}>
            <div className="card-owner">
              Руна гравця <b>{names[viewCard.seat]}</b>
            </div>
            <FavorCard
              id={viewCard.id}
              level={vcLevel}
              onPickLevel={
                viewCard.seat === pickerSeat && pickerP?.powers.includes(viewCard.id)
                  ? (level) => {
                      sfx.select();
                      setSel({ power: viewCard.id, level, x: sel?.power === viewCard.id ? sel.x : 0 });
                      setPickerOpen(true);
                      setViewCard(null);
                    }
                  : undefined
              }
            />
            <button className="btn small" onClick={() => setViewCard(null)}>
              Закрити
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
