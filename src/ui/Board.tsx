import { useEffect, useMemo, useRef, useState } from 'react';
import { FaceKind, MAX_HP, POWERS, PowerId, ROLLS_PER_ROUND } from '../engine/data';
import { BotLevel, botKeep, botPick } from '../engine/bot';
import { Action, GameState, Pick, ResolveEvent, Seat, face, other } from '../engine/engine';
import { Focus, Insets, Mark, Scene3D, SyncInfo } from '../three/Scene3D';
import { simulateRoll } from '../three/physics';
import { Hint, PadBtn, usePad, usePadHandler, usePadHints } from './gamepad';
import { Icon, TokenGlyph } from './icons';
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
  /** Seat played by the computer, if any. */
  bot?: { seat: Seat; level: BotLevel };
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
      if (e.dmg && e.hp[other(e.p)] === 0) parts.push(`${o} падає, але раунд дограється`);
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

export function Board({ state, bottom, canAct, dispatch, local, netNote, bot }: Props) {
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
    if (cur !== null && s === state.turn && i === cur) return 'cursor';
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

  // ---------- Computer opponent ----------
  // Plays its seat through the same actions a person would, with pauses so you can follow it.
  const botPlan = useRef<{ key: string; keep: number[] } | null>(null);
  const botSeat = bot?.seat;
  const botLevel = bot?.level;
  useEffect(() => {
    if (botSeat === undefined || !botLevel) return;
    const b = botSeat;
    const me = state.players[b];
    let t: ReturnType<typeof setTimeout> | undefined;
    const later = (ms: number, f: () => void) => {
      t = setTimeout(f, ms);
    };
    if (state.phase === 'roll' && state.turn === b && !rollBusy) {
      if (!me.hasRolled) later(800, doRoll);
      else {
        const lastRoll = me.rolls >= ROLLS_PER_ROUND;
        const key = `${state.round}-${me.rolls}`;
        if (botPlan.current?.key !== key) botPlan.current = { key, keep: lastRoll ? [] : botKeep(state, b, botLevel) };
        const keep = botPlan.current.keep;
        const wrong = lastRoll ? -1 : me.dice.findIndex((d, i) => !d.kept && d.selected !== keep.includes(i));
        if (wrong >= 0)
          later(450, () => {
            sfx.select();
            dispatch({ type: 'toggle', by: b, die: wrong });
          });
        else later(700, doEnd);
      }
    } else if (state.phase === 'favor' && !me.pickDone) {
      later(1100, () => dispatch({ type: 'pick', by: b, pick: botPick(state, b, botLevel) }));
    } else if (state.phase === 'resolve' && !me.continueReady) {
      later(300, () => dispatch({ type: 'continue', by: b }));
    }
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, rollBusy, botSeat, botLevel]);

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
        sfx.page();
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
  const footEl = useRef<HTMLDivElement>(null);
  const rolling = state.phase === 'roll' && (turnP.hasRolled || rollBusy);
  const framingRows = state.phase === 'favor' && pickerSeat !== null && pickerOpen;
  useEffect(() => {
    const sc = scene.current;
    if (!sc) return;
    // on phones the footer (your plate + action panel) covers the bottom of the screen
    const footInset = (): Partial<Insets> => {
      const f = footEl.current?.getBoundingClientRect();
      const b = hostEl.current?.getBoundingClientRect();
      return f && b && f.height > 0 ? { bottom: Math.max(0, b.bottom - f.top) + 6 } : {};
    };
    if (rolling || !framingRows) {
      const apply = () => sc.setFocus(rolling ? { kind: 'bowl', seat: state.turn } : { kind: 'all' }, footInset());
      apply();
      const obs = new ResizeObserver(apply);
      if (footEl.current) obs.observe(footEl.current);
      return () => obs.disconnect();
    }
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

  const doContinue = () => {
    sfx.ui();
    if (local) {
      dispatch({ type: 'continue', by: 0 });
      dispatch({ type: 'continue', by: 1 });
    } else dispatch({ type: 'continue', by: bottom });
  };

  // ---------- Gamepad ----------
  const pad = usePad();
  const [cursor, setCursor] = useState<number | null>(null);
  useEffect(() => setCursor(null), [state.turn, turnP.rolls, state.phase]);
  const canPick = state.phase === 'roll' && myTurn && turnP.hasRolled && !lastRoll && !rollBusy;
  const freeDice = canPick ? turnP.dice.map((d, i) => (d.kept ? -1 : i)).filter((i) => i >= 0) : [];
  /** Free dice from left to right as they lie on screen. */
  const byScreen = () =>
    [...freeDice].sort((a, b) => (scene.current?.dieScreen(state.turn, a).x ?? a) - (scene.current?.dieScreen(state.turn, b).x ?? b));
  const cur = !pad || !canPick ? null : cursor !== null && freeDice.includes(cursor) ? cursor : (byScreen()[0] ?? null);

  const padRef = useRef<(b: PadBtn) => boolean>(() => false);
  padRef.current = (b) => {
    if (b === 'start' || b === 'select') return false;
    if (viewCard) {
      if (b === 'a' || b === 'b') setViewCard(null);
      return true;
    }
    if (state.phase === 'roll') {
      if (!myTurn || rollBusy) return true;
      if (!turnP.hasRolled) {
        if (b === 'a' || b === 'y') doRoll();
      } else if (lastRoll) {
        if (b === 'a' || b === 'y') doEnd();
      } else if (b === 'left' || b === 'right' || b === 'up' || b === 'down') {
        const ord = byScreen();
        if (!ord.length) return true;
        const i = cur === null ? -1 : ord.indexOf(cur);
        const step = b === 'left' || b === 'up' ? -1 : 1;
        setCursor(ord[(i + step + ord.length) % ord.length]);
        sfx.ui();
      } else if (b === 'a' && cur !== null) {
        sfx.select();
        dispatch({ type: 'toggle', by: state.turn, die: cur });
      } else if (b === 'y') doEnd();
      return true;
    }
    if (state.phase === 'favor') {
      if (pickerSeat === null || !pickerP) return true;
      if (!pickerOpen) {
        if (b === 'a' || b === 'b') setPickerOpen(true);
        return true;
      }
      const ids = pickerP.powers;
      if (b === 'left' || b === 'right') {
        const i = sel ? ids.indexOf(sel.power) : -1;
        const next = ids[(i + (b === 'right' ? 1 : -1) + ids.length + (i < 0 && b === 'left' ? 1 : 0)) % ids.length];
        sfx.card();
        setSel({ power: next, level: 0, x: 0 });
      } else if ((b === 'up' || b === 'down') && sel) {
        const level = Math.max(0, Math.min(2, sel.level + (b === 'down' ? 1 : -1))) as 0 | 1 | 2;
        if (level !== sel.level) sfx.select();
        setSel({ ...sel, level });
      } else if ((b === 'a' || b === 'y') && sel) {
        sfx.power();
        dispatch({ type: 'pick', by: pickerSeat, pick: sel });
      } else if (b === 'a' && !sel) {
        sfx.card();
        setSel({ power: ids[0], level: 0, x: 0 });
      } else if (b === 'x') dispatch({ type: 'pick', by: pickerSeat, pick: null });
      else if (b === 'b') setPickerOpen(false);
      return true;
    }
    if (resolving) {
      if (b === 'a') {
        if (playing) setStep(state.events.length);
        else if (local || !state.players[bottom].continueReady) doContinue();
      }
      return true;
    }
    return true;
  };
  usePadHandler((b) => padRef.current(b), []);
  useEffect(() => {
    if (pad && state.phase === 'favor' && pickerOpen && pickerSeat !== null && !sel) {
      setSel({ power: state.players[pickerSeat].powers[0], level: 0, x: 0 });
    }
  }, [pad, state.phase, pickerOpen, pickerSeat, sel, state.players]);

  let hints: Hint[] = [];
  if (viewCard) hints = [['b', 'Закрити картку']];
  else if (state.phase === 'roll' && myTurn && !rollBusy) {
    if (!turnP.hasRolled) hints = [['a', 'Кинути кістки']];
    else if (lastRoll) hints = [['a', 'Готово']];
    else
      hints = [
        [['left', 'right'], 'Кубик'],
        ['a', turnP.dice[cur ?? -1]?.selected ? 'Повернути в миску' : 'Залишити кубик'],
        ['y', turnP.dice.some((d) => !d.kept && d.selected) ? 'Залишити й перекинути' : 'Перекинути все'],
      ];
  } else if (state.phase === 'favor' && pickerSeat !== null) {
    hints = pickerOpen
      ? [
          [['left', 'right'], 'Руна'],
          [['up', 'down'], 'Рівень'],
          ['a', 'Закликати'],
          ['x', 'Без руни'],
          ['b', 'Сховати'],
        ]
      : [['a', 'Обрати руну']];
  } else if (resolving) hints = [['a', playing ? 'Пропустити' : state.winner === null ? 'Наступний раунд' : 'Далі']];
  usePadHints(hints);

  // ---------- HUD ----------
  const renderPlate = (s: Seat, pos: 'top' | 'bottom') => {
    const p = state.players[s];
    const active = (state.phase === 'roll' && state.turn === s) || (state.phase === 'favor' && !p.pickDone);
    let sub = '';
    if (state.phase === 'roll') sub = state.turn === s ? 'кидає кістки' : p.rolls >= ROLLS_PER_ROUND ? 'готово' : 'чекає';
    if (state.phase === 'favor') sub = p.pickDone ? 'руну обрано' : 'обирає руну…';
    const pk = revealed ? p.pick : null;
    const h = hp(s);
    const mine = !local && s === bottom;
    return (
      <div className={`plate ${pos} ${active ? 'active' : ''} ${h <= 5 ? 'low' : ''}`}>
        <div className="plate-sigil" aria-hidden>
          {/* default names all start with the same letter, so those show the seat number */}
          {/\d$/.test(p.name.trim()) || !p.name.trim() ? s + 1 : p.name.trim().charAt(0).toUpperCase()}
        </div>
        <div className="plate-body">
          <div className="plate-name">
            <span className="plate-title">{p.name}</span>
            {mine && <span className="plate-you">ти</span>}
            {state.first === s && (
              <span className="first-mark" title="Ходить першим цього раунду">
                ᛟ
              </span>
            )}
          </div>
          <div className="plate-hp" title={`Здоровʼя: ${h} з ${MAX_HP}`}>
            <i style={{ width: `${(Math.max(0, h) / MAX_HP) * 100}%` }} />
          </div>
          <div className="plate-stats">
            <span className="st hp" title="Здоровʼя">
              <i className="gem-ico" />
              {h}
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
      </div>
    );
  };

  const keyHint = (text: string) =>
    !pad && (
      <span className="key-hint">
        <kbd>Пробіл</kbd> {text}
      </span>
    );

  const renderDock = () => {
    if (state.phase === 'roll') {
      const n = turnP.name;
      const keep = turnP.dice.filter((d) => !d.kept && d.selected).length;
      const free = turnP.dice.filter((d) => !d.kept).length;
      const roll = Math.min(turnP.rolls + (turnP.hasRolled ? 0 : 1), ROLLS_PER_ROUND);
      return (
        <>
          <div className="phase-tag">
            Раунд {state.round}
            <span className="roll-steps" aria-label={`Кидок ${roll} з ${ROLLS_PER_ROUND}`}>
              {Array.from({ length: ROLLS_PER_ROUND }, (_, k) => (
                <i key={k} className={k < roll - 1 ? 'done' : k === roll - 1 ? 'now' : ''} />
              ))}
            </span>
            кидок {roll}/{ROLLS_PER_ROUND}
          </div>
          {myTurn ? (
            !turnP.hasRolled ? (
              <>
                <div className="dock-title">{local ? `Хід: ${n}` : 'Твій хід'}</div>
                <button className="btn primary big go" onClick={doRoll} disabled={rollBusy}>
                  <Icon name="dice" className="btn-ico" /> Кинути кістки
                </button>
                {keyHint('кинути')}
              </>
            ) : (
              <>
                <div className="dock-title">
                  {rollBusy
                    ? 'Кістки котяться…'
                    : lastRoll
                      ? 'Останній кидок: усі кубики залишаються'
                      : keep
                        ? `Залишаєш ${keep}, перекинеш ${free - keep}`
                        : 'Обери кубики, які залишаєш'}
                </div>
                <button className="btn primary big go" onClick={doEnd} disabled={rollBusy}>
                  {!lastRoll && <Icon name="dice" className="btn-ico" />}
                  {lastRoll ? 'Готово' : keep === free ? 'Залишити всі' : keep ? 'Залишити й перекинути' : 'Перекинути все'}
                </button>
                {!rollBusy && !lastRoll && <div className="hint">{pad ? 'Обери кубики курсором' : 'Тапни кубики в мисці, які залишаєш'}</div>}
                {!rollBusy && keyHint('підтвердити')}
              </>
            )
          ) : (
            <div className="waiting">Кидає {n}…</div>
          )}
        </>
      );
    }
    if (state.phase === 'favor') {
      // the open rune picker is the panel now
      if (pickerSeat !== null && pickerOpen) return null;
      return (
        <>
          <div className="phase-tag">Раунд {state.round} · руни</div>
          {pickerSeat === null ? (
            <div className="waiting">Суперник обирає руну…</div>
          ) : (
            !pickerOpen && (
              <button className="btn primary" onClick={() => setPickerOpen(true)}>
                <Icon name="rune" className="btn-ico" /> Обрати руну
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
              <button className="btn primary go" onClick={doContinue}>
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

  const dock = renderDock();
  const reveal = resolving && step < 0;
  const pickerP = pickerSeat !== null ? state.players[pickerSeat] : null;
  const projected = pickerP ? pickerP.tokens + pickerP.dice.reduce((n, d, i) => n + (face(i, d)?.gold ? 1 : 0), 0) : 0;
  const selDef = sel ? POWERS[sel.power] : null;
  const vcPick = viewCard ? state.players[viewCard.seat].pick : null;
  const vcLevel = viewCard && revealed && vcPick?.power === viewCard.id ? vcPick.level : viewCard && sel?.power === viewCard.id && viewCard.seat === pickerSeat ? sel.level : null;

  return (
    <div className={`board3d ${pad ? 'has-pad' : ''}`}>
      <div className="scene-host" ref={hostEl} />
      {renderPlate(top, 'top')}
      <div className="hud-foot" ref={footEl}>
        {renderPlate(view, 'bottom')}
        {dock && <div className={`dock ${state.phase}`}>{dock}</div>}
      </div>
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
                    sfx.card();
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
