import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { FaceKind, MAX_HP, POWERS, PowerId, ROLLS_PER_ROUND } from '../engine/data';
import { BotProfile, botKeep, botPick } from '../engine/bot';
import { Action, Die, GameState, Pick, ResolveEvent, Seat, face, other } from '../engine/engine';
import { Focus, Insets, Mark, Scene3D, SyncInfo } from '../three/Scene3D';
import { simulateRoll } from '../three/physics';
import { Hint, PadBtn, usePad, usePadHandler, usePadHints } from './gamepad';
import { FaceGlyph, Icon, TokenGlyph } from './icons';
import { Modal, isModalOpen } from './Modal';
import { FavorCard } from './parts';
import { getBattleSpeed, nextSpeed, onBattleSpeed, setBattleSpeed } from './prefs';
import { duckMusic, sfx } from './sound';

interface Props {
  state: GameState;
  /** The seat this screen belongs to (online), or seat 0 in hotseat. */
  bottom: Seat;
  canAct: (s: Seat) => boolean;
  dispatch: (a: Action) => void;
  local: boolean;
  netNote?: string;
  /** Seat played by the computer, if any. */
  bot?: { seat: Seat; profile: BotProfile };
}

const STAGGER = 280;
const EXTRA_STAGGER = 110;
/** When the event's numbers should land on the board, and when the next event starts (at 1x). */
function timing(e: ResolveEvent): { land: number; total: number } {
  switch (e.t) {
    case 'gold':
      return { land: 750, total: 1200 };
    case 'steal':
      return { land: 1500, total: 2100 };
    case 'effect':
      return { land: 900, total: 1500 };
    case 'power':
      return { land: e.ok ? 1500 : 900, total: e.ok ? 2200 : 1400 };
    case 'clash': {
      const diceHits = e.hitDice.length;
      const extra = Math.min(e.extraHits, 12);
      const last = Math.max(0, diceHits - 1) * STAGGER + 400 + (extra ? diceHits * STAGGER + extra * EXTRA_STAGGER + 300 : 0);
      return { land: last + 120, total: last + 1100 };
    }
  }
}

/**
 * Playback beats: usually one event each, but the gold of both players plays as one beat
 * (UI only, the engine still records two events).
 */
interface Beat {
  events: ResolveEvent[];
  /** Index of the beat's last event in state.events. */
  last: number;
}
function toBeats(events: ResolveEvent[]): Beat[] {
  const out: Beat[] = [];
  events.forEach((e, i) => {
    const prev = out[out.length - 1];
    if (e.t === 'gold' && prev && prev.events.every((x) => x.t === 'gold')) {
      prev.events.push(e);
      prev.last = i;
    } else out.push({ events: [e], last: i });
  });
  return out;
}
function beatTiming(b: Beat, speed: number) {
  const ts = b.events.map(timing);
  return { land: Math.max(...ts.map((t) => t.land)) / speed, total: Math.max(...ts.map((t) => t.total)) / speed };
}

const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
};
const KINDS: FaceKind[] = ['axe', 'arrow', 'helm', 'shield', 'hand'];

// small inline glyphs for captions and the tally
const Fi = ({ k }: { k: FaceKind }) => (
  <span className={`ci face-${k}`}>
    <FaceGlyph kind={k} />
  </span>
);
const Ti = () => (
  <span className="ci tok">
    <TokenGlyph />
  </span>
);
const Hp = ({ n }: { n: number }) => <b className={n < 0 ? 'neg' : 'pos'}>{`${n < 0 ? '−' : '+'}${Math.abs(n)} ♥`}</b>;
const Tk = ({ n }: { n: number }) => (
  <b className="tk">
    {`${n < 0 ? '−' : '+'}${Math.abs(n)}`}
    <Ti />
  </b>
);

/**
 * Battle caption. Names always come first in the nominative (Ukrainian declension of
 * arbitrary player names is not possible), the rest is icons and arrows.
 */
function caption(beat: Beat, names: [string, string], prev: { hp: [number, number] }): ReactNode {
  const e = beat.events[beat.events.length - 1];
  const n = names[e.p];
  const o = names[other(e.p)];
  const fallen = ([0, 1] as Seat[]).filter((s) => prev.hp[s] > 0 && e.hp[s] <= 0);
  const fall = fallen.length ? <span className="fall"> · {fallen.map((s) => names[s]).join(' і ')} падає!</span> : null;
  const head = (name: string, title?: string) => (
    <>
      <span className="who">{name}</span>
      {title && <span className="rn"> · {title}</span>}
      {': '}
    </>
  );
  let body: ReactNode = null;
  switch (e.t) {
    case 'gold':
      body = (
        <>
          <span className="rn">Золоті грані</span>
          {': '}
          {beat.events.map((g, i) => (
            <span key={i}>
              {i > 0 && ' · '}
              <span className="who">{names[g.p]}</span> <Tk n={g.t === 'gold' ? g.amount : 0} />
            </span>
          ))}
        </>
      );
      break;
    case 'steal':
      body = e.amount ? (
        <>
          {head(n)}
          <Fi k="hand" /> краде <Tk n={e.amount} /> → {o} <Tk n={-e.amount} />
        </>
      ) : (
        <>
          {head(n)}
          <Fi k="hand" /> красти нічого, у суперника порожньо
        </>
      );
      break;
    case 'clash': {
      const hits = e.hitDice.length + e.extraHits;
      body = (
        <>
          {head(n)}
          <Fi k={e.kind === 'melee' ? 'axe' : 'arrow'} /> {e.kind === 'melee' ? 'сокири' : 'стріли'} {hits}
          {e.blocked > 0 && (
            <>
              {' → '}
              <Fi k={e.kind === 'melee' ? 'helm' : 'shield'} /> {e.blocked} заблоковано
            </>
          )}
          {e.pierced > 0 && <> · {e.pierced} крізь щити</>}
          {' → '}
          {e.dmg ? (
            <>
              {o} <Hp n={-e.dmg} />
            </>
          ) : (
            'без шкоди'
          )}
        </>
      );
      break;
    }
    case 'effect': {
      const def = POWERS[e.power];
      body = (
        <>
          {head(n, def.name)}
          {e.kind === 'heal' ? <Hp n={e.amount} /> : <Tk n={e.amount} />}
        </>
      );
      break;
    }
    case 'power': {
      const def = POWERS[e.power];
      const h = head(n, def.name);
      if (!e.ok) {
        body = (
          <>
            {h}не спрацювала, треба {e.cost}
            <Ti />
          </>
        );
        break;
      }
      const v = def.values[e.level];
      const a = e.amount ?? 0;
      const x = e.sacrificed ?? 0;
      const lines: Record<PowerId, ReactNode> = {
        thief: a < 0 ? 'руну суперника скасовано!' : a === 0 ? 'суперник без руни, красти нічого' : <>руна суперника → рівень {a}</>,
        vengeance: <>кожен жетон, витрачений суперником, лікує {v} ♥</>,
        trick: (
          <>
            {o}: {a} {plural(a, 'кубик', 'кубики', 'кубиків')} заблоковано
          </>
        ),
        doom: (
          <>
            {o} <Tk n={-a} />
          </>
        ),
        bloodpledge: (
          <>
            <Hp n={-x} /> → {o} <Tk n={-a} />
          </>
        ),
        plenty: (
          <>
            +{a} <Fi k={e.face ?? 'axe'} />
          </>
        ),
        skald: <Tk n={a} />,
        watch: <>кожен блок лікує {v} ♥</>,
        wisdom: (
          <>
            кожна рана дасть +{v}
            <Ti />
          </>
        ),
        might: (
          <>
            {o} −{v} <Fi k="helm" />
          </>
        ),
        fury: (
          <>
            <Fi k="axe" /> ×{String(v).replace('.', ',')}
          </>
        ),
        grip: (
          <>
            удари <Fi k="axe" /> лікують
          </>
        ),
        hunt: (
          <>
            кожна <Fi k="arrow" /> ×{v + 1}
          </>
        ),
        unbroken: (
          <>
            кожен <Fi k="helm" /> і <Fi k="shield" /> блокує {v + 1}
          </>
        ),
        aim: (
          <>
            {v} <Fi k="arrow" /> летять крізь щити
          </>
        ),
        thunder: (
          <>
            → {o} <Hp n={-a} />
          </>
        ),
        apple: <Hp n={a} />,
        offering: (
          <>
            <Hp n={-x} /> → <Tk n={a} />
          </>
        ),
      };
      body = (
        <>
          {h}
          {lines[e.power]}
        </>
      );
      break;
    }
  }
  return (
    <>
      {body}
      {fall}
    </>
  );
}

/** Faces showing on a player's dice (unknown faces are skipped, banned dice too). */
function countFaces(dice: Die[], skip: number[] = []) {
  const c: Record<FaceKind, number> & { gold: number } = { axe: 0, arrow: 0, helm: 0, shield: 0, hand: 0, gold: 0 };
  dice.forEach((d, i) => {
    const f = face(i, d);
    if (!f) return;
    if (f.gold) c.gold++;
    if (skip.includes(i)) return;
    c[f.kind]++;
  });
  return c;
}

/** Face counts per side plus what the faces alone would do in the battle (no runes). */
function Tally({ state, seats, names }: { state: GameState; seats: Seat[]; names: [string, string] }) {
  const counts = [0, 1].map((s) => countFaces(state.players[s].dice)) as [ReturnType<typeof countFaces>, ReturnType<typeof countFaces>];
  if (!state.players.some((p) => p.dice.some((d) => d.face >= 0))) return null;
  return (
    <div className="tally" aria-label="Кубики і прогноз битви">
      {seats.map((s) => {
        const c = counts[s];
        const oc = counts[other(s)];
        const melee = Math.max(0, c.axe - oc.helm);
        const ranged = Math.max(0, c.arrow - oc.shield);
        return (
          <div key={s} className="tally-side">
            <div className="tally-row">
              <span className="who">{names[s]}</span>
              {KINDS.map((k) => (
                <span key={k} className={`tc ${c[k] ? '' : 'zero'}`} title={k}>
                  <Fi k={k} />
                  {c[k]}
                </span>
              ))}
              <span className={`tc ${c.gold ? '' : 'zero'}`} title="золоті грані">
                <Ti />
                {c.gold}
              </span>
            </div>
            <div className="forecast">
              <span>
                <Fi k="axe" />
                {c.axe} проти <Fi k="helm" />
                {oc.helm} → <b className={melee ? 'neg' : ''}>{melee ? `−${melee}` : 0} ♥</b>
              </span>
              <span>
                <Fi k="arrow" />
                {c.arrow} проти <Fi k="shield" />
                {oc.shield} → <b className={ranged ? 'neg' : ''}>{ranged ? `−${ranged}` : 0} ♥</b>
              </span>
              {(c.gold > 0 || c.hand > 0) && (
                <span>
                  {c.gold > 0 && <Tk n={c.gold} />}
                  {c.gold > 0 && c.hand > 0 && ' '}
                  {c.hand > 0 && (
                    <>
                      <Fi k="hand" />
                      краде до {c.hand}
                    </>
                  )}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Board({ state, bottom, canAct, dispatch, local, netNote, bot }: Props) {
  const names: [string, string] = [state.players[0].name, state.players[1].name];
  const hostEl = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene3D | null>(null);

  // ---------- Battle speed ----------
  // Against the computer everything speeds up; between two people only the animations, capped at 2x.
  const [battleSpeed, setBS] = useState(getBattleSpeed());
  useEffect(() => onBattleSpeed(setBS), []);
  const speed = bot ? battleSpeed : Math.min(battleSpeed, 2);
  useEffect(() => {
    scene.current?.setSpeed(speed);
  }, [speed]);

  // ---------- Resolution playback ----------
  const beats = useMemo(() => toBeats(state.events), [state.events]);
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
    duckMusic(resolving);
    return () => duckMusic(false);
  }, [resolving]);

  useEffect(() => {
    const step = stepState;
    if (!resolving || step === Infinity) return;
    if (step >= beats.length) return;
    if (step < 0) {
      const t = setTimeout(() => setStep(0), 2200 / speed);
      return () => clearTimeout(t);
    }
    const b = beats[step];
    const tm = beatTiming(b, speed);
    setLanded(false);
    setTicks([0, 0]);
    const l = setTimeout(() => setLanded(true), tm.land);
    for (const e of b.events)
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
  const playing = resolving && step < beats.length;
  const curBeat = playing && step >= 0 ? beats[step] : null;
  const curEvents = curBeat?.events ?? [];
  const lastOf = (b: Beat | undefined) => (b ? state.events[b.last] : null);

  const prevSnap = playing && step >= 0 ? (step > 0 ? lastOf(beats[step - 1]) : state.before) : null;
  const shown = useMemo(() => {
    if (!playing) return null;
    if (step < 0) return state.before;
    if (landed) return lastOf(beats[step]);
    return step > 0 ? lastOf(beats[step - 1]) : state.before;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, step, landed, state, beats]);

  const hp = (s: Seat) => {
    if (!shown) return state.players[s].hp;
    if (!landed && prevSnap && curBeat) {
      const target = lastOf(curBeat)!.hp[s];
      return Math.max(Math.min(target, prevSnap.hp[s]), prevSnap.hp[s] - ticks[s]);
    }
    return shown.hp[s];
  };
  const tokens = (s: Seat) => (shown ? shown.tokens[s] : state.players[s].tokens);

  const banEvent = state.events.findIndex((e) => e.t === 'power' && e.power === 'trick' && e.ok);
  const banAt = banEvent < 0 ? -1 : beats.findIndex((b) => b.last >= banEvent);
  const isBanned = (s: Seat, i: number) => {
    if (!state.shattered[s].includes(i)) return false;
    if (!resolving || !playing) return true;
    return step > banAt || (step === banAt && landed);
  };

  const markOf = (s: Seat, i: number): Mark => {
    if (cur !== null && s === state.turn && i === cur) return 'cursor';
    for (const e of curEvents) {
      if (e.t === 'gold' && e.p === s && e.dice.includes(i)) return 'gold';
      if (e.t === 'steal' && e.p === s && e.dice.includes(i)) return 'steal';
      if (e.t === 'power' && e.power === 'trick' && e.p !== s && e.targets?.includes(i)) return 'target';
      if (e.t === 'clash') {
        if (e.p === s && e.hitDice.includes(i)) return 'attack';
        if (e.p !== s && e.blockDice.slice(0, Math.min(e.blockDice.length, e.blocked)).includes(i)) return 'block';
      }
    }
    return null;
  };

  // ---------- Who the sounds are for ----------
  // The person at this screen: the bottom seat online and against the bot; nobody in particular in hotseat.
  const human: Seat | null = bot ? other(bot.seat) : local ? null : bottom;
  const decided = resolving && !playing && state.winner !== null;
  const stingRound = useRef(-1);
  useEffect(() => {
    if (!decided || stingRound.current === state.round) return;
    stingRound.current = state.round;
    if (human === null || state.winner === human) sfx.win();
    else sfx.lose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decided, state.round]);

  // ---------- Turn / phase banner ----------
  const [banner, setBanner] = useState<{ key: string; text: string } | null>(null);
  useEffect(() => {
    let text = '';
    if (state.phase === 'roll') {
      const fresh = state.players.every((p) => p.rolls === 0) && !state.players[state.turn].hasRolled;
      text = fresh ? `Раунд ${state.round} · ${state.players[state.turn].name}` : `Хід: ${state.players[state.turn].name}`;
      if (human !== null && state.turn === human) sfx.turn();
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
    // the scene replays the throw `speed` times faster
    const t = setTimeout(() => setRollBusy(false), ((a.frames.length / a.fps) * 1000 + 450) / speed);
    return () => {
      clearTimeout(t);
      setRollBusy(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
  /** Keep or return one die (always with an explicit `on`, so repeats are harmless). */
  const toggleDie = (s: Seat, i: number, on?: boolean) => {
    sfx.select();
    dispatch({ type: 'toggle', by: s, die: i, on: on ?? !state.players[s].dice[i].selected });
  };

  // ---------- Computer opponent ----------
  // Plays its seat through the same actions a person would, with pauses so you can follow it.
  const botPlan = useRef<{ key: string; keep: number[] } | null>(null);
  const botSeat = bot?.seat;
  const botProfile = bot?.profile;
  useEffect(() => {
    if (botSeat === undefined || !botProfile) return;
    const b = botSeat;
    const me = state.players[b];
    let t: ReturnType<typeof setTimeout> | undefined;
    const later = (ms: number, f: () => void) => {
      t = setTimeout(f, ms / speed);
    };
    if (state.phase === 'roll' && state.turn === b && !rollBusy) {
      if (!me.hasRolled) later(800, doRoll);
      else {
        const lastRoll = me.rolls >= ROLLS_PER_ROUND;
        const key = `${state.round}-${me.rolls}`;
        if (botPlan.current?.key !== key) botPlan.current = { key, keep: lastRoll ? [] : botKeep(state, b, botProfile) };
        const keep = botPlan.current.keep;
        const wrong = lastRoll ? -1 : me.dice.findIndex((d, i) => !d.kept && d.selected !== keep.includes(i));
        if (wrong >= 0) later(450, () => toggleDie(b, wrong, keep.includes(wrong)));
        else later(700, doEnd);
      }
    } else if (state.phase === 'favor' && !me.pickDone) {
      later(1100, () => dispatch({ type: 'pick', by: b, pick: botPick(state, b, botProfile) }));
    } else if (state.phase === 'resolve' && !me.continueReady) {
      later(300, () => dispatch({ type: 'continue', by: b }));
    }
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, rollBusy, botSeat, botProfile, speed]);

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
  const latest = useRef({ clickable, toggleDie, setViewCard });
  latest.current = { clickable, toggleDie, setViewCard };

  const firstSync = useRef(true);
  useEffect(() => {
    const sc = new Scene3D(hostEl.current!, {
      isDieClickable: (s, i) => latest.current.clickable(s, i),
      onDieClick: (s, i) => latest.current.toggleDie(s, i),
      onTabletClick: (s, id) => {
        sfx.page();
        latest.current.setViewCard({ seat: s, id });
      },
    });
    sc.skipRoll(state.rollAnim?.id);
    sc.setView(view, false);
    sc.setSpeed(speed);
    const rm = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onRm = () => sc.setReducedMotion(!!rm?.matches);
    onRm();
    rm?.addEventListener?.('change', onRm);
    scene.current = sc;
    firstSync.current = true;
    if (import.meta.env.DEV) (window as unknown as { __scene: Scene3D }).__scene = sc;
    return () => {
      rm?.removeEventListener?.('change', onRm);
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

  // Camera framing: zoom in on the bowl while someone is rolling, on the kept dice while a rune
  // is being chosen and during the battle, and show the whole table otherwise. The HUD panels
  // that sit over the table (footer on phones, action panel or picker on wider screens) are
  // passed as insets so the framed part stays visible.
  const pickerEl = useRef<HTMLDivElement>(null);
  const footEl = useRef<HTMLDivElement>(null);
  const dockEl = useRef<HTMLDivElement>(null);
  const rolling = state.phase === 'roll' && (turnP.hasRolled || rollBusy);
  const framingPicker = state.phase === 'favor' && pickerSeat !== null && pickerOpen;
  const focusKind: Focus['kind'] = framingPicker || resolving ? 'rows' : rolling ? 'bowl' : 'all';
  const hasDock = !(state.phase === 'favor' && pickerSeat !== null && pickerOpen) && ['roll', 'favor', 'resolve'].includes(state.phase);
  useEffect(() => {
    const sc = scene.current;
    if (!sc) return;
    const apply = () => {
      const host = hostEl.current?.getBoundingClientRect();
      if (!host) return;
      const hud: Partial<Insets> = {};
      // phones: the footer (your plate + action panel) covers the bottom of the screen
      const f = footEl.current?.getBoundingClientRect();
      if (f && f.height > 0) hud.bottom = Math.max(0, host.bottom - f.top) + 6;
      else {
        // wider screens: the floating action panel covers one side
        const d = dockEl.current?.getBoundingClientRect();
        if (d && d.width > 0) {
          if (d.left + d.width / 2 > host.left + host.width / 2) hud.right = Math.max(0, host.right - d.left) + 10;
          else hud.left = Math.max(0, d.right - host.left) + 10;
        }
      }
      const pk = framingPicker ? pickerEl.current?.getBoundingClientRect() : undefined;
      if (pk) {
        // bottom sheet on phones, side panel on wider screens
        if (pk.width > host.width * 0.8) hud.bottom = Math.max(0, host.bottom - pk.top) + 6;
        else {
          hud.left = Math.max(0, pk.right - host.left) + 10;
          hud.right = Math.max(hud.right ?? 0, 20);
        }
      }
      const focus: Focus = focusKind === 'bowl' ? { kind: 'bowl', seat: state.turn } : { kind: focusKind };
      sc.setFocus(focus, hud);
    };
    apply();
    const obs = new ResizeObserver(apply);
    for (const el of [footEl.current, dockEl.current, pickerEl.current, hostEl.current]) if (el) obs.observe(el);
    return () => obs.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKind, framingPicker, state.turn, state.phase, hasDock]);

  const doContinue = () => {
    sfx.ui();
    if (local) {
      dispatch({ type: 'continue', by: 0 });
      dispatch({ type: 'continue', by: 1 });
    } else dispatch({ type: 'continue', by: bottom });
  };

  // ---------- Dice cursor (gamepad and keyboard) ----------
  const pad = usePad();
  const [kbCursor, setKbCursor] = useState(false);
  const [cursor, setCursor] = useState<number | null>(null);
  useEffect(() => setCursor(null), [state.turn, turnP.rolls, state.phase]);
  const canPick = state.phase === 'roll' && myTurn && turnP.hasRolled && !lastRoll && !rollBusy;
  const freeDice = canPick ? turnP.dice.map((d, i) => (d.kept ? -1 : i)).filter((i) => i >= 0) : [];
  /** Free dice from left to right as they lie on screen. */
  const byScreen = () =>
    [...freeDice].sort((a, b) => (scene.current?.dieScreen(state.turn, a).x ?? a) - (scene.current?.dieScreen(state.turn, b).x ?? b));
  const cur = (!pad && !kbCursor) || !canPick ? null : cursor !== null && freeDice.includes(cursor) ? cursor : (byScreen()[0] ?? null);
  const moveCursor = (dir: -1 | 1) => {
    const ord = byScreen();
    if (!ord.length) return;
    const i = cur === null ? -1 : ord.indexOf(cur);
    setCursor(ord[(i + dir + ord.length) % ord.length]);
    sfx.ui();
  };
  useEffect(() => {
    // mouse or touch hides the keyboard cursor again
    const off = () => setKbCursor(false);
    window.addEventListener('pointerdown', off, { passive: true });
    return () => window.removeEventListener('pointerdown', off);
  }, []);

  // ---------- Keyboard ----------
  // Space / Enter: roll or confirm. Left / Right: pick a die, Up: keep it, Down: return it,
  // 1-6: toggle the n-th free die from the left. One listener for the board's lifetime.
  const keyRef = useRef<(ev: KeyboardEvent) => void>(() => {});
  keyRef.current = (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (isModalOpen()) return;
    const t = ev.target as HTMLElement | null;
    if (t && (/^(INPUT|BUTTON|SELECT|TEXTAREA|A)$/.test(t.tagName) || t.isContentEditable)) return;
    if (!myTurn) return;
    if (ev.code === 'Space' || ev.code === 'Enter') {
      ev.preventDefault();
      if (!turnP.hasRolled) doRoll();
      else doEnd();
      return;
    }
    if (!canPick) return;
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
      ev.preventDefault();
      if (!kbCursor && !pad) {
        setKbCursor(true);
        return;
      }
      moveCursor(ev.key === 'ArrowLeft' ? -1 : 1);
    } else if ((ev.key === 'ArrowUp' || ev.key === 'ArrowDown') && cur !== null) {
      ev.preventDefault();
      toggleDie(state.turn, cur, ev.key === 'ArrowUp');
    } else if (/^[1-6]$/.test(ev.key)) {
      const d = byScreen()[Number(ev.key) - 1];
      if (d === undefined) return;
      ev.preventDefault();
      setKbCursor(true);
      setCursor(d);
      toggleDie(state.turn, d);
    }
  };
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => keyRef.current(ev);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---------- Gamepad ----------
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
        moveCursor(b === 'left' || b === 'up' ? -1 : 1);
      } else if (b === 'a' && cur !== null) {
        toggleDie(state.turn, cur);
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
        if (playing) setStep(beats.length);
        else if (local || !state.players[bottom].continueReady) doContinue();
      } else if (b === 'x') cycleSpeed();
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

  const cycleSpeed = () => {
    sfx.ui();
    setBattleSpeed(nextSpeed(battleSpeed));
  };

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
  } else if (resolving)
    hints = [
      ['a', playing ? 'Пропустити' : state.winner === null ? 'Наступний раунд' : 'Далі'],
      ['x', `Швидкість ${speed}x`],
    ];
  usePadHints(hints);

  // ---------- HUD ----------
  const renderPlate = (s: Seat, pos: 'top' | 'bottom') => {
    const p = state.players[s];
    const active = (state.phase === 'roll' && state.turn === s) || (state.phase === 'favor' && !p.pickDone);
    let sub = '';
    if (state.phase === 'roll') sub = state.turn === s ? 'кидає кістки' : p.rolls >= ROLLS_PER_ROUND ? 'готово' : 'чекає';
    if (state.phase === 'favor') sub = p.pickDone ? 'руну обрано' : 'обирає руну…';
    if (resolving) sub = 'без руни';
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
            {state.phase === 'roll' && (
              <span className="pips" title={`Кидки: ${p.rolls} з ${ROLLS_PER_ROUND}`}>
                {Array.from({ length: ROLLS_PER_ROUND }, (_, k) => (
                  <i key={k} className={k < p.rolls ? 'used' : ''} />
                ))}
              </span>
            )}
          </div>
          {pk ? (
            <button className="plate-sub link" onClick={() => setViewCard({ seat: s, id: pk.power })}>
              {POWERS[pk.power].rune} {POWERS[pk.power].name} · рівень {pk.level + 1}
            </button>
          ) : (
            // always present, so the plate keeps its height between phases
            <div className="plate-sub">{sub || ' '}</div>
          )}
          {p.powers.length > 0 && (
            <div className="plate-runes" aria-label={s === bottom && !local ? 'Твої руни' : `Руни: ${p.name}`}>
              {p.powers.map((id) => (
                <button
                  key={id}
                  className={`rune-chip ${revealed && p.pick?.power === id ? 'on' : ''}`}
                  title={POWERS[id].name}
                  aria-label={POWERS[id].name}
                  style={{ ['--hue' as string]: POWERS[id].hue }}
                  onClick={() => {
                    sfx.page();
                    setViewCard({ seat: s, id });
                  }}
                >
                  {POWERS[id].rune}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  const keyHint = (keys: string, text: string) =>
    !pad && (
      <span className="key-hint">
        <kbd>{keys}</kbd> {text}
      </span>
    );

  /** HP and token change of the whole round, per player. */
  const summary = () => {
    const b = state.before;
    if (!b) return null;
    const parts = [view, top].map((s) => {
      const dh = state.players[s].hp - b.hp[s];
      const dt = state.players[s].tokens - b.tokens[s];
      const who = human === s ? 'Ти' : names[s];
      return (
        <span key={s} className="sum-side">
          <span className="who">{who}</span> {dh ? <Hp n={dh} /> : <b>0 ♥</b>}
          {dt !== 0 && (
            <>
              {' · '}
              <Tk n={dt} />
            </>
          )}
        </span>
      );
    });
    return (
      <div className="round-sum">
        {parts[0]}
        <span className="sep" aria-hidden>
          |
        </span>
        {parts[1]}
      </div>
    );
  };

  const speedChip = (
    <button className="speed-chip" onClick={cycleSpeed} aria-label={`Швидкість битви: ${speed}x. Змінити`} title={bot ? 'Швидкість гри' : 'Швидкість анімацій (між гравцями до 2x)'}>
      {speed}x
    </button>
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
                <i key={k} className={`${k < turnP.rolls ? 'done' : ''} ${k === roll - 1 ? 'now' : ''}`} />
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
                {keyHint('Пробіл', 'кинути')}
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
                {!rollBusy && !lastRoll && !pad && (
                  <span className="key-hint">
                    <kbd>←</kbd>
                    <kbd>→</kbd> кубик · <kbd>↑</kbd> залишити · <kbd>↓</kbd> повернути · <kbd>1-6</kbd>
                  </span>
                )}
                {!rollBusy && keyHint('Пробіл', 'підтвердити')}
              </>
            )
          ) : (
            <div className="waiting">Кидає {n}…</div>
          )}
          {!rollBusy && <Tally state={state} seats={[top, view]} names={names} />}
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
      const w = state.winner;
      return (
        <>
          <div className="phase-tag">
            Раунд {state.round} · битва {speedChip}
          </div>
          <div className="caption-live" aria-live="polite" aria-atomic="true">
            <div className="caption" key={step}>
              {step < 0 && 'Руни розкрито!'}
              {curBeat && caption(curBeat, names, prevSnap ?? state.before ?? { hp: [MAX_HP, MAX_HP] })}
              {done && (w === null ? 'Раунд завершено' : w === 'draw' ? 'Обидва впали. Нічия!' : `${names[w]} перемагає!`)}
            </div>
          </div>
          {done && summary()}
          {done &&
            (waitingOther ? (
              <div className="waiting">Чекаємо суперника…</div>
            ) : (
              <button className="btn primary go" onClick={doContinue}>
                {w === null ? 'Наступний раунд' : 'Далі'}
              </button>
            ))}
          {playing && (
            <button className="btn ghost small" onClick={() => setStep(beats.length)}>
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
  const pickerShown = pickerSeat !== null && !!pickerP && pickerOpen;

  return (
    <div className={`board3d ${pad ? 'has-pad' : ''} ${pickerShown ? 'picker-open' : ''}`}>
      <div className="scene-host" ref={hostEl} />
      {renderPlate(top, 'top')}
      <div className="hud-foot" ref={footEl}>
        {renderPlate(view, 'bottom')}
        {dock && (
          <div className={`dock ${state.phase}`} ref={dockEl}>
            {dock}
          </div>
        )}
      </div>
      {netNote && <div className="net-note">{netNote}</div>}
      <div className="sr-only" aria-live="polite">
        {banner?.text}
      </div>
      {banner && (
        <div key={banner.key} className="turn-banner" aria-hidden>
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

      {pickerShown && pickerP && pickerSeat !== null && (
        <div className="picker" ref={pickerEl}>
          <button className="picker-hide" title="Подивитись на стіл" aria-label="Сховати і подивитись на стіл" onClick={() => setPickerOpen(false)}>
            ▾
          </button>
          <h2>{local ? `${names[pickerSeat]}, обери` : 'Обери'} руну на раунд</h2>
          <p className="muted">
            Жетони на момент бою: <b>{projected}</b> (з золотими гранями, якщо суперник не вкраде).
          </p>
          <Tally state={state} seats={[other(pickerSeat), pickerSeat]} names={names} />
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
        <Modal onClose={() => setViewCard(null)} className="card-modal" cardClassName="card-modal-inner" label={`Руна: ${POWERS[viewCard.id].name}`}>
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
        </Modal>
      )}
    </div>
  );
}
