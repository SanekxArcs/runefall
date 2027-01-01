import { ReactNode, RefObject, useEffect, useMemo, useRef, useState } from 'react';
import { FaceKind, POWERS, PowerId, ROLLS_PER_ROUND } from '../engine/data';
import { BotProfile, botKeep, botPick } from '../engine/bot';
import { Action, Die, GameState, Pick, ResolveEvent, Seat, face, freeDice, maxHpOf, maxSacrifice, other, tokensShort } from '../engine/engine';
import { forecast } from '../engine/forecast';
import { Focus, Insets, Mark, Scene3D, SyncInfo, sceneEndMs, sceneLandMs } from '../three/Scene3D';
import { simulateRoll } from '../three/physics';
import { handOverMs } from '../three/tossCoin';
import { Hint, PadBtn, usePad, usePadHandler, usePadHints } from './gamepad';
import { FaceGlyph, Icon, SpeechIcon, TokenGlyph } from './icons';
import { Modal, isModalOpen } from './Modal';
import { FavorCard } from './parts';
import { useBack } from './back';
import { Coach } from './Coach';
import { boardStep } from './lesson';
import { type Beat, type Playback, eventMark, isBanned, shownHp, shownTokens, snapBefore, toBeats } from './playback';
import { type Looks, getBattleSpeed, getShowTally, getShowTray, nextSpeed, onBattleSpeed, onShowTally, onShowTray, setBattleSpeed } from './prefs';
import { duckMusic, sfx } from './sound';
import { haptic } from './haptics';
import { DiceTray } from './DiceTray';
import { Coin, type CoinSide, PLAIN_TOSS_MS } from './Screens';
import { Delta, Morph, useExit, useFlip, useSheetDrag } from './transitions';
import { EMOTES, EMOTE_GAP, EMOTE_SHOW, emoteText } from './emotes';
import { fmtDec, tn } from '../i18n';
import { t, tx } from '../i18n/react';
import { faceName, powerName } from '../i18n/game';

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
  /** The online opponent's table, dice and bowl; without them both sides wear this device's looks. */
  foeLooks?: Looks | null;
  /** Online quick reactions: send one, and the opponent's latest (a new `id` shows it again). */
  emotes?: { send: (e: number) => void; incoming: { e: number; id: number } | null };
  /** The training match: hints on, until the first round is over or the learner turns them off. */
  coach?: { onDone: () => void; onSkip: () => void };
  /** The coin toss that opens the game. */
  coin: {
    /** The player calls a side first. */
    pickSide: boolean;
    /** The face that came up, once tossed (null: nobody called a side, or not tossed yet). */
    up: CoinSide | null;
    onToss: (up: CoinSide) => void;
    /** The coin goes to its side and the first round may start; not for the online guest. */
    onDone?: () => void;
    note?: string;
  };
}

const STAGGER = 280;
const EXTRA_STAGGER = 110;
/** When the event's numbers should land on the board, and when the next event starts (at 1x). */
function timing(e: ResolveEvent): { land: number; total: number } {
  const base = baseTiming(e);
  // long volleys (gold/steal with many dice) must finish before the next beat starts
  const end = sceneEndMs(e);
  return end === null ? base : { land: base.land, total: Math.max(base.total, end + 300) };
}

function baseTiming(e: ResolveEvent): { land: number; total: number } {
  // numbers land together with the scene's projectile when it has one
  const scene = sceneLandMs(e);
  if (scene !== null && e.t !== 'gold') return { land: scene, total: scene + 650 };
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

/** An online quick reaction on show over a plate. */
interface Bubble {
  e: number;
  id: number;
}
/** However fast the battle plays, each caption stays up at least this long (ms). */
const MIN_BEAT = 650;
function beatTiming(b: Beat, speed: number) {
  const ts = b.events.map(timing);
  const land = Math.max(...ts.map((t) => t.land)) / speed;
  return { land, total: Math.max(MIN_BEAT, land + 150, Math.max(...ts.map((t) => t.total)) / speed) };
}

const KINDS: FaceKind[] = ['axe', 'arrow', 'helm', 'shield', 'hand'];

// small inline glyphs for captions and the tally
const Fi = ({ k }: { k: FaceKind }) => (
  <span className={`ci face-${k}`} role="img" aria-label={faceName(k)}>
    <FaceGlyph kind={k} />
  </span>
);
const Ti = () => (
  <span className="ci tok" role="img" aria-label={t('face.token')}>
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
 * arbitrary player names is not possible), the rest is icons and arrows. The words come from
 * the i18n dictionaries; icons are passed in as placeholders.
 */
function caption(beat: Beat, names: [string, string], prev: { hp: [number, number] }): ReactNode {
  const e = beat.events[beat.events.length - 1];
  const n = names[e.p];
  const o = names[other(e.p)];
  const fallen = ([0, 1] as Seat[]).filter((s) => prev.hp[s] > 0 && e.hp[s] <= 0);
  const fall = fallen.length ? (
    <span className="fall">
      {' · '}
      {t(fallen.length > 1 ? 'cap.fallBoth' : 'cap.falls', { names: fallen.map((s) => names[s]).join(t('cap.and')) })}
    </span>
  ) : null;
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
          <span className="rn">{t('cap.gold')}</span>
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
          {tx('cap.steals', { hand: <Fi k="hand" />, gain: <Tk n={e.amount} />, o, loss: <Tk n={-e.amount} /> })}
        </>
      ) : (
        <>
          {head(n)}
          {tx('cap.nothingToSteal', { hand: <Fi k="hand" /> })}
        </>
      );
      break;
    case 'clash': {
      const hits = e.hitDice.length + e.extraHits;
      body = (
        <>
          {head(n)}
          {tx(e.kind === 'melee' ? 'cap.axes' : 'cap.arrows', { icon: <Fi k={e.kind === 'melee' ? 'axe' : 'arrow'} />, n: hits })}
          {e.blocked > 0 && (
            <>
              {' → '}
              {tx('cap.blocked', { icon: <Fi k={e.kind === 'melee' ? 'helm' : 'shield'} />, n: e.blocked })}
            </>
          )}
          {e.pierced > 0 && t('cap.pierced', { n: e.pierced })}
          {' → '}
          {e.dmg ? (
            <>
              {o} <Hp n={-e.dmg} />
            </>
          ) : (
            t('cap.noDamage')
          )}
        </>
      );
      break;
    }
    case 'effect': {
      body = (
        <>
          {head(n, powerName(e.power))}
          {e.kind === 'heal' ? <Hp n={e.amount} /> : <Tk n={e.amount} />}
        </>
      );
      break;
    }
    case 'power': {
      const def = POWERS[e.power];
      const h = head(n, powerName(e.power));
      if (!e.ok) {
        body = e.cancelled ? (
          <>
            {h}
            {t('cap.cancelled')}
          </>
        ) : (
          <>
            {h}
            {t('cap.failed', { n: e.cost })}
            <Ti />
          </>
        );
        break;
      }
      const v = def.values[e.level];
      const a = e.amount ?? 0;
      const x = e.sacrificed ?? 0;
      const lines: Record<PowerId, ReactNode> = {
        thief: a <= 0 ? t('cap.thiefNone') : tn('cap.thief', a),
        vengeance: t('cap.vengeance', { v }),
        trick: tn('cap.trick', a, { o }),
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
        watch: t('cap.watch', { v }),
        wisdom: tx('cap.wisdom', { v, tok: <Ti /> }),
        might: (
          <>
            {o} −{v} <Fi k="helm" />
          </>
        ),
        fury: (
          <>
            <Fi k="axe" /> ×{fmtDec(v)}
          </>
        ),
        grip: tx('cap.grip', { axe: <Fi k="axe" /> }),
        hunt: tx('cap.hunt', { arrow: <Fi k="arrow" />, n: v + 1 }),
        unbroken: tx('cap.unbroken', { helm: <Fi k="helm" />, shield: <Fi k="shield" />, n: v + 1 }),
        aim: tx('cap.aim', { n: v, arrow: <Fi k="arrow" /> }),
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

/** Faces showing on a player's dice (unknown faces are skipped). */
function countFaces(dice: Die[]) {
  const c: Record<FaceKind, number> & { gold: number } = { axe: 0, arrow: 0, helm: 0, shield: 0, hand: 0, gold: 0 };
  dice.forEach((d, i) => {
    const f = face(i, d);
    if (!f) return;
    if (f.gold) c.gold++;
    c[f.kind]++;
  });
  return c;
}

/** Face counts per side plus what the faces and the late-game extra hits would do in the battle (no runes). */
function Tally({ state, seats, names }: { state: GameState; seats: Seat[]; names: [string, string] }) {
  const counts = [0, 1].map((s) => countFaces(state.players[s].dice)) as [ReturnType<typeof countFaces>, ReturnType<typeof countFaces>];
  if (!state.players.some((p) => p.dice.some((d) => d.face >= 0))) return null;
  return (
    <div className="tally" aria-label={t('tally.aria')}>
      {seats.map((s) => {
        const c = counts[s];
        const oc = counts[other(s)];
        const { surge, melee, ranged } = forecast(c, oc, state.round);
        const bonus = surge ? `+${surge}` : '';
        return (
          <div key={s} className="tally-side">
            <div className="tally-row">
              <span className="who">{names[s]}</span>
              {KINDS.map((k) => (
                <span key={k} className={`tc ${c[k] ? '' : 'zero'}`} title={faceName(k)}>
                  <Fi k={k} />
                  {c[k]}
                </span>
              ))}
              <span className={`tc ${c.gold ? '' : 'zero'}`} title={t('tally.gold')}>
                <Ti />
                {c.gold}
              </span>
            </div>
            <div className="forecast">
              <span>
                <Fi k="axe" />
                {c.axe}
                {bonus} {t('common.vs')} <Fi k="helm" />
                {oc.helm} → <b className={melee ? 'neg' : ''}>{melee ? `−${melee}` : 0} ♥</b>
              </span>
              <span>
                <Fi k="arrow" />
                {c.arrow}
                {bonus} {t('common.vs')} <Fi k="shield" />
                {oc.shield} → <b className={ranged ? 'neg' : ''}>{ranged ? `−${ranged}` : 0} ♥</b>
              </span>
              {(c.gold > 0 || c.hand > 0) && (
                <span>
                  {c.gold > 0 && <Tk n={c.gold} />}
                  {c.gold > 0 && c.hand > 0 && ' '}
                  {c.hand > 0 && (
                    <>
                      <Fi k="hand" />
                      {t('tally.steals', { n: c.hand })}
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

/** The rune picker's box: a bottom sheet on phones that can be pulled down to see the table. */
function PickerSheet({ boxRef, onHide, children }: { boxRef: RefObject<HTMLDivElement>; onHide: () => void; children: ReactNode }) {
  useExit(boxRef);
  useSheetDrag(boxRef, onHide);
  return (
    <div className="picker" ref={boxRef}>
      {children}
    </div>
  );
}

export function Board({ state, bottom, canAct, dispatch, local, netNote, bot, foeLooks = null, emotes, coach, coin }: Props) {
  const names: [string, string] = [state.players[0].name, state.players[1].name];
  const maxHp = maxHpOf(state);
  const hostEl = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene3D | null>(null);
  /** No WebGL: the game goes on with the panels alone. */
  const [flat, setFlat] = useState(false);

  // ---------- The coin toss ----------
  // The game opens with a close-up of the table: the coin is tossed there, then laid on the side of
  // whoever won while the camera pulls back, and it stays for the whole game. The phase alone does
  // not tell where that is: online the host may start the round a little earlier or later than the
  // coin comes down here.
  const [toss, setToss] = useState<'toss' | 'carry' | null>(state.phase === 'coin' ? 'toss' : null);
  const [tossUp, setTossUp] = useState<CoinSide | null>(null);
  const [coinDown, setCoinDown] = useState(false);
  /** The plates and the action panel are on screen. */
  const hud = toss !== 'toss' && state.phase !== 'coin';
  /** The first round waits for the table to be in view. */
  const opening = toss !== null || state.phase === 'coin';

  // phones: the settings button sits under the opponent's plate, whose height changes (rune row,
  // status line); publish it as --plate-top-h for the toolbar
  useEffect(() => {
    const el = hostEl.current?.closest('.board3d')?.querySelector<HTMLElement>('.plate.top');
    const root = document.documentElement;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => root.style.setProperty('--plate-top-h', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => {
      ro.disconnect();
      root.style.removeProperty('--plate-top-h');
    };
  }, [hud]);

  // ---------- Battle speed ----------
  // Against the computer everything speeds up; between two people only the animations, capped at 2x.
  const [battleSpeed, setBS] = useState(getBattleSpeed());
  useEffect(() => onBattleSpeed(setBS), []);
  const speed = bot ? battleSpeed : Math.min(battleSpeed, 2);
  // the dice tally / forecast panel is opt-in (Settings)
  const [showTally, setShowTallyState] = useState(getShowTally());
  useEffect(() => onShowTally(setShowTallyState), []);
  // the row of dice in the action panel can be turned off too: the bowl alone is enough
  const [showTray, setShowTrayState] = useState(getShowTray());
  useEffect(() => onShowTray(setShowTrayState), []);
  /** A training hint is being read: the computer and the battle wait. */
  const [hold, setHold] = useState(false);
  useEffect(() => {
    scene.current?.setSpeed(speed);
  }, [speed]);

  // ---------- Resolution playback ----------
  const beats = useMemo(() => toBeats(state.events), [state.events]);
  const [stepState, setStep] = useState(Infinity);
  // Both belong to one beat: keyed by its step, so the first frame of the next beat never shows
  // the numbers it has yet to reach (or the last beat's hits).
  const [landedAt, setLandedAt] = useState(-1);
  /** Damage already shown mid-event, one gem per hit. */
  const [tick, setTick] = useState<{ at: number; n: [number, number] }>({ at: -1, n: [0, 0] });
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
    setLandedAt(-1);
    setTick({ at: -1, n: [0, 0] });
    sfx.horn();
  }, [resolving, state.round]);

  useEffect(() => {
    const step = stepState;
    if (!resolving || step === Infinity) return;
    if (step >= beats.length) return;
    if (step < 0) {
      if (hold) return;
      const timer = setTimeout(() => setStep(0), 2200 / speed);
      return () => clearTimeout(timer);
    }
    const b = beats[step];
    const tm = beatTiming(b, speed);
    const l = setTimeout(() => setLandedAt(step), tm.land);
    for (const e of b.events)
      scene.current?.playEvent(e, state, (seat) =>
        setTick((t) => {
          const c: [number, number] = t.at === step ? [t.n[0], t.n[1]] : [0, 0];
          c[seat] += 1;
          return { at: step, n: c };
        }),
      );
    const timer = setTimeout(() => setStep((x) => x + 1), tm.total);
    return () => {
      clearTimeout(timer);
      clearTimeout(l);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepState, resolving, hold && stepState < 0]);

  // The first render of a new battle comes before the effect above resets the step:
  // treat it as the reveal already, so the board never flashes the round's final numbers.
  const fresh = resolving && playedRound.current !== state.round;
  const step = fresh ? -1 : stepState;
  const playing = resolving && step < beats.length;
  const landed = step < 0 || landedAt === step;
  const ticks: [number, number] = tick.at === step ? tick.n : [0, 0];
  const curBeat = playing && step >= 0 ? beats[step] : null;
  const curEvents = curBeat?.events ?? [];
  const pb: Playback | null = playing ? { beats, step, landed, ticks } : null;

  // music steps back while the battle plays, and comes back on the results screen
  useEffect(() => {
    duckMusic(playing);
  }, [playing]);
  useEffect(() => () => duckMusic(false), []);

  /** Jump to the end of the battle: no more beats, and the scene drops its pending effects. */
  const skipBattle = () => {
    scene.current?.flushEffects();
    setStep(beats.length);
  };
  // a hidden tab cannot watch the battle: skip it so the timers do not pile up in the background
  const skipRef = useRef(skipBattle);
  skipRef.current = playing ? skipBattle : () => {};
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'hidden') skipRef.current();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const prevSnap = pb && snapBefore(state, pb);
  const hp = (s: Seat) => shownHp(state, pb, s);
  const tokens = (s: Seat) => shownTokens(state, pb, s);

  // a short buzz each time the player at this screen loses health during the battle (both in hotseat)
  const hp0 = hp(0);
  const hp1 = hp(1);
  const lastHp = useRef<[number, number]>([hp0, hp1]);
  useEffect(() => {
    const prev = lastHp.current;
    lastHp.current = [hp0, hp1];
    if (!playing) return;
    const me: Seat | null = bot ? other(bot.seat) : local ? null : bottom;
    const seats: Seat[] = me === null ? [0, 1] : [me];
    if (seats.some((x) => [hp0, hp1][x] < prev[x])) haptic.hit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hp0, hp1]);

  const markOf = (s: Seat, i: number): Mark => {
    if (cur !== null && s === state.turn && i === cur) return 'cursor';
    return eventMark(curEvents, s, i);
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
    if (human === null || state.winner === 'draw') haptic.ko();
    else if (state.winner === human) haptic.win();
    else haptic.lose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [decided, state.round]);

  // ---------- Turn / phase banner ----------
  const [banner, setBanner] = useState<{ key: string; text: string; show: boolean } | null>(null);
  const tossTold = useRef(opening);
  useEffect(() => {
    if (opening) return;
    let text = '';
    // the round pill and the action panel already say whose turn and what phase it is
    let show = false;
    if (state.phase === 'roll') {
      const fresh = state.players.every((p) => p.rolls === 0) && !state.players[state.turn].hasRolled;
      const name = state.players[state.turn].name;
      text = fresh ? t('banner.roundStart', { r: state.round, name }) : t('banner.turn', { name });
      // the toss has just told who throws first
      show = (fresh || local) && !tossTold.current;
      tossTold.current = false;
      if (human !== null && state.turn === human) sfx.turn();
    } else if (state.phase === 'favor') text = t('banner.runes');
    else if (state.phase === 'resolve') {
      text = t('banner.battle');
      // with runes on both or one side the reveal opens the battle, without them this does
      show = state.players.every((p) => !p.pick);
    } else return;
    setBanner({ key: `${state.phase}-${state.round}-${state.turn}-${Date.now()}`, text, show });
    const timer = setTimeout(() => setBanner(null), 1700);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.phase, state.round, state.turn, opening]);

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
  // It opens on the side of whoever won the toss, so the table need not turn as the camera pulls back.
  const [view, setView] = useState<Seat>(local && state.phase === 'coin' ? state.first : bottom);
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
  /** The throw being replayed: its length at 1x, how much of it has played, since when and how fast. */
  const rollClock = useRef<{ dur: number; done: number; at: number; speed: number } | null>(null);
  const rollId = state.rollAnim?.id;
  // keyed on the id only: the same state delivered again (online echo) must not end the roll early
  useEffect(() => {
    const a = state.rollAnim;
    if (!a || a.id === seenAnim.current) return;
    seenAnim.current = a.id;
    rollClock.current = { dur: (a.frames.length / a.fps) * 1000 + 450, done: 0, at: performance.now(), speed };
    setRollBusy(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rollId]);
  // the scene replays the throw `speed` times faster; a speed change mid-roll rescales what is left
  useEffect(() => {
    const c = rollClock.current;
    if (!rollBusy || !c) return;
    const now = performance.now();
    c.done += (now - c.at) * c.speed;
    c.at = now;
    c.speed = speed;
    const timer = setTimeout(() => {
      rollClock.current = null;
      setRollBusy(false);
    }, Math.max(0, (c.dur - c.done) / speed));
    return () => clearTimeout(timer);
  }, [rollBusy, speed, rollId]);

  const doRoll = () => {
    if (rollBusy || toss === 'toss') return;
    if (human === null || state.turn === human) haptic.roll();
    const free = freeDice(turnP.dice);
    const out = simulateRoll(state.turn, free);
    dispatch({ type: 'roll', by: state.turn, result: { faces: out.faces, poses: out.poses }, anim: out.anim });
  };
  /**
   * What the end-of-throw button does, in words. It never rolls on the spot: the picked dice stay
   * for the round and the rest go back in the bowl for your next throw (after the opponent's).
   */
  const endLabel = (dice: Die[]): { main: string; sub?: string } => {
    if (lastRoll) return { main: t('dock.endTurn') };
    const free = dice.filter((d) => !d.kept).length;
    const keep = dice.filter((d) => !d.kept && d.selected).length;
    if (!keep) return { main: t('hint.rerollAll') };
    if (keep === free) return { main: tn('dock.keepAllN', keep) };
    return { main: tn('dock.keepN', keep), sub: t('dock.rerollRest') };
  };
  const endText = (dice: Die[]) => {
    const l = endLabel(dice);
    return l.sub ? `${l.main} · ${l.sub}` : l.main;
  };
  const doEnd = () => {
    if (rollBusy) return;
    sfx.clack();
    if (human === null || state.turn === human) haptic.tap();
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
    if (botSeat === undefined || !botProfile || hold || opening) return;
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
  }, [state, rollBusy, botSeat, botProfile, speed, hold, opening]);

  // ---------- Card viewer (tap a tablet) ----------
  const [viewCard, setViewCard] = useState<{ seat: Seat; id: PowerId } | null>(null);

  // ---------- 3D scene ----------
  const revealed = resolving || state.phase === 'over';
  const info: SyncInfo = {
    hp: [hp(0), hp(1)],
    tokens: [tokens(0), tokens(1)],
    marks: markOf,
    banned: (s, i) => isBanned(state, pb, s, i),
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
  /** Before a throw a tap on your own bowl throws too, like the roll button. */
  const canThrow = myTurn && !turnP.hasRolled && !rollBusy;
  const latest = useRef({ clickable, toggleDie, setViewCard, canThrow, doRoll });
  latest.current = { clickable, toggleDie, setViewCard, canThrow, doRoll };

  const firstSync = useRef(true);
  useEffect(() => {
    let sc: Scene3D;
    try {
      sc = new Scene3D(hostEl.current!, {
        isDieClickable: (s, i) => latest.current.clickable(s, i),
        onDieClick: (s, i) => {
          haptic.tap();
          latest.current.toggleDie(s, i);
        },
        onTabletClick: (s, id) => {
          sfx.page();
          latest.current.setViewCard({ seat: s, id });
        },
        onBowlTap: () => {
          if (!latest.current.canThrow) return false;
          latest.current.doRoll();
          return true;
        },
      }, foeLooks && { seat: other(bottom), looks: foeLooks });
    } catch (e) {
      console.error('No 3D table', e);
      setFlat(true);
      return;
    }
    sc.skipRoll(state.rollAnim?.id);
    sc.setView(view, false);
    sc.setSpeed(speed);
    const rm = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onRm = () => sc.setReducedMotion(!!rm?.matches);
    onRm();
    if (state.phase === 'coin') sc.aimCoin();
    else if (state.coinResult !== null) sc.restCoin(state.coinResult, coin.up ?? state.coinResult);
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
  useEffect(() => {
    scene.current?.setFoeLooks(foeLooks && { seat: other(bottom), looks: foeLooks });
  }, [foeLooks, bottom]);

  const coinDone = useRef(coin.onDone);
  coinDone.current = coin.onDone;
  useEffect(() => {
    if (tossUp === null) return;
    const sc = scene.current;
    if (!sc) {
      // nothing to toss it on: just tell the result
      setCoinDown(true);
      const id = setTimeout(() => {
        setToss(null);
        coinDone.current?.();
      }, PLAIN_TOSS_MS);
      return () => clearTimeout(id);
    }
    sc.tossCoin((state.coinResult ?? state.first) as Seat, tossUp, {
      onLand: () => setCoinDown(true),
      onCarry: () => {
        setToss('carry');
        coinDone.current?.();
      },
      onRest: () => setToss(null),
    });
    // the scene stands still in a hidden tab, but an online opponent must not wait for it
    const id = setTimeout(() => coinDone.current?.(), handOverMs(sc.reducedMotion) + 400);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tossUp]);
  // the game went on without waiting for the toss here (this tab was hidden, or it loaded late)
  const movedOn = toss === 'toss' && state.phase !== 'coin' && (state.phase !== 'roll' || state.players.some((p) => p.hasRolled));
  useEffect(() => {
    if (movedOn) scene.current?.hurryCoin();
  }, [movedOn, tossUp]);

  // Player camera: drag to look around on your own turn (rolling or picking a rune), tap
  // close-ups whenever the battle isn't playing. Any change of turn, phase or round eases back.
  const lookOn = !playing && !opening && ((state.phase === 'roll' && myTurn) || (state.phase === 'favor' && pickerSeat !== null));
  const closeOn = !playing && !opening && state.phase !== 'over';
  useEffect(() => {
    scene.current?.setLookEnabled(lookOn);
    scene.current?.setCloseupEnabled(closeOn);
  }, [lookOn, closeOn]);
  const camKey = `${state.phase}|${state.turn}|${state.round}|${playing}|${pickerSeat}|${state.winner}`;
  useEffect(() => {
    scene.current?.resetCamera();
  }, [camKey]);
  /** Tap a plate: your own shows your stones (or tokens, on the counter), the opponent's their side. */
  const plateTap = (e: { target: EventTarget }, pos: 'top' | 'bottom') => {
    const el = e.target as HTMLElement;
    if (el.closest('button')) return;
    if (pos === 'top') scene.current?.toggleCloseup('foe');
    else scene.current?.toggleCloseup(el.closest('.st.tk') ? 'tokens' : 'hp');
  };

  // Camera framing: zoom in on the bowl while someone is rolling, on the kept dice while a rune
  // is being chosen and during the battle, and show the whole table otherwise. The HUD panels
  // that sit over the table (footer on phones, action panel or picker on wider screens) are
  // passed as insets so the framed part stays visible.
  const pickerEl = useRef<HTMLDivElement>(null);
  const revealEl = useRef<HTMLDivElement>(null);
  const footEl = useRef<HTMLDivElement>(null);
  const dockEl = useRef<HTMLDivElement>(null);
  const rolling = state.phase === 'roll' && (turnP.hasRolled || rollBusy);
  const framingPicker = state.phase === 'favor' && pickerSeat !== null && pickerOpen;
  const focusKind: Focus['kind'] = framingPicker ? 'dice' : resolving ? 'rows' : rolling ? 'bowl' : 'all';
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
      if (f && f.height > 0) {
        hud.bottom = Math.max(0, host.bottom - f.top) + 14;
        // the rune reveal ends above the footer, so the battle tools stay live
        hostEl.current?.parentElement?.style.setProperty('--foot-h', `${Math.max(0, host.bottom - f.top)}px`);
        // and the top row plus the foe's plate cover the top
        const tp = hostEl.current?.parentElement?.querySelector('.plate.top')?.getBoundingClientRect();
        if (tp && tp.height > 0) hud.top = Math.max(0, tp.bottom - host.top) + 6;
      }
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
        if (pk.width > host.width * 0.8) {
          hud.bottom = Math.max(0, host.bottom - pk.top) + 8;
          // the footer is hidden under the sheet, so measure the foe's plate here too
          const tp = hostEl.current?.parentElement?.querySelector('.plate.top')?.getBoundingClientRect();
          if (tp && tp.height > 0) hud.top = Math.max(0, tp.bottom - host.top) + 10;
        } else {
          hud.left = Math.max(0, pk.right - host.left) + 10;
          hud.right = Math.max(hud.right ?? 0, 20);
        }
      }
      const focus: Focus = focusKind === 'bowl' ? { kind: 'bowl', seat: state.turn } : { kind: focusKind };
      sc.setFocus(focus, hud);
    };
    apply();
    const obs = new ResizeObserver(apply);
    const topPlate = hostEl.current?.parentElement?.querySelector<HTMLElement>('.plate.top');
    for (const el of [footEl.current, dockEl.current, pickerEl.current, hostEl.current, topPlate]) if (el) obs.observe(el);
    // and the plates slide in when the match opens
    topPlate?.addEventListener('animationend', apply);
    // the rune sheet slides in: measure it again once it has settled
    const pk = pickerEl.current;
    pk?.addEventListener('animationend', apply);
    pk?.addEventListener('transitionend', apply);
    return () => {
      obs.disconnect();
      topPlate?.removeEventListener('animationend', apply);
      pk?.removeEventListener('animationend', apply);
      pk?.removeEventListener('transitionend', apply);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKind, framingPicker, state.turn, state.phase, hasDock, hud]);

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
  const loose = canPick ? freeDice(turnP.dice) : [];
  /** Free dice from left to right as they lie on screen. */
  const byScreen = () =>
    [...loose].sort((a, b) => (scene.current?.dieScreen(state.turn, a).x ?? a) - (scene.current?.dieScreen(state.turn, b).x ?? b));
  const cur = (!pad && !kbCursor) || !canPick ? null : cursor !== null && loose.includes(cursor) ? cursor : (byScreen()[0] ?? null);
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

  // a pad cannot scroll the picker: the level it picks comes into view by itself
  useEffect(() => {
    if (pad && sel) pickerEl.current?.querySelector('.card-lvl.on')?.scrollIntoView({ block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pad, sel?.power, sel?.level]);

  // ---------- Gamepad ----------
  const padRef = useRef<(b: PadBtn) => boolean>(() => false);
  padRef.current = (b) => {
    if (b === 'start' || b === 'select') return false;
    if (viewCard) {
      if (b === 'a' || b === 'b') setViewCard(null);
      return true;
    }
    // an open window (settings, rules, leaving) gets the presses, never the table behind it
    if (isModalOpen()) return false;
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
      } else if ((b === 'lb' || b === 'rb') && sel && selDef?.sacrifice) {
        const was = sel.x ?? 0;
        const x = Math.max(0, Math.min(sacrificeMax, was + (b === 'rb' ? 1 : -1)));
        if (x !== was) sfx.select();
        setSel({ ...sel, x });
      } else if ((b === 'a' || b === 'y') && sel) {
        if (lacking > 0) {
          sfx.ui();
          return true;
        }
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
        if (playing) skipBattle();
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
  if (viewCard) hints = [['b', t('hint.closeCard')]];
  else if (opening) hints = [];
  else if (state.phase === 'roll' && myTurn && !rollBusy) {
    if (!turnP.hasRolled) hints = [['a', t('hint.roll')]];
    else if (lastRoll) hints = [['a', t('common.done')]];
    else
      hints = [
        [['left', 'right'], t('hint.die')],
        ['a', turnP.dice[cur ?? -1]?.selected ? t('hint.return') : t('hint.keep')],
        ['y', endText(turnP.dice)],
      ];
  } else if (state.phase === 'favor' && pickerSeat !== null) {
    hints = pickerOpen
      ? [
          [['left', 'right'], t('draft.padRune')],
          [['up', 'down'], t('hint.level')],
          ...(sel && POWERS[sel.power].sacrifice ? [[['lb', 'rb'], t('hint.sacrifice')] as Hint] : []),
          ['a', t('hint.cast')],
          ['x', t('hint.noRune')],
          ['b', t('hint.hide')],
        ]
      : [['a', t('hint.pickRune')]];
  } else if (resolving)
    hints = [
      ['a', playing ? t('hint.skip') : state.winner === null ? t('hint.nextRound') : t('hint.next')],
      ['x', t('hint.speed', { s: speed })],
    ];
  usePadHints(hints);

  // ---------- Online quick reactions ----------
  // A speech bubble over the sender's plate for a moment; sending is allowed once per EMOTE_GAP.
  const [bubbles, setBubbles] = useState<[Bubble | null, Bubble | null]>([null, null]);
  const bubbleId = useRef(0);
  const showBubble = (seat: Seat, e: number) => {
    const b = { e, id: ++bubbleId.current };
    setBubbles((cur) => (seat === 0 ? [b, cur[1]] : [cur[0], b]));
    sfx.emote();
    setTimeout(() => setBubbles((cur) => (cur[seat]?.id === b.id ? (seat === 0 ? [null, cur[1]] : [cur[0], null]) : cur)), EMOTE_SHOW);
  };
  const incomingId = emotes?.incoming?.id;
  // one that came in before this board mounted (e.g. during the draft) is not shown late
  const seenEmote = useRef(incomingId);
  useEffect(() => {
    const m = emotes?.incoming;
    if (!m || m.id === seenEmote.current) return;
    seenEmote.current = m.id;
    showBubble(other(bottom), m.e);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingId]);
  const [emoteMenu, setEmoteMenu] = useState(false);
  useBack(emoteMenu ? () => setEmoteMenu(false) : null);
  const [emoteCool, setEmoteCool] = useState(false);
  const sendEmote = (e: number) => {
    if (!emotes || emoteCool) return;
    setEmoteMenu(false);
    setEmoteCool(true);
    setTimeout(() => setEmoteCool(false), EMOTE_GAP);
    showBubble(bottom, e);
    emotes.send(e);
  };

  // ---------- HUD ----------
  const renderPlate = (s: Seat, pos: 'top' | 'bottom') => {
    const p = state.players[s];
    const active = (state.phase === 'roll' && state.turn === s) || (state.phase === 'favor' && !p.pickDone);
    let sub = '';
    if (state.phase === 'roll') sub = state.turn === s ? t('plate.rolling') : p.rolls >= ROLLS_PER_ROUND ? t('plate.ready') : '';
    if (state.phase === 'favor') sub = t(p.pickDone ? 'plate.picked' : 'plate.picking');
    if (resolving) sub = '';
    const pk = revealed ? p.pick : null;
    const h = hp(s);
    const mine = !local && s === bottom;
    const bubble = emotes ? bubbles[s] : null;
    return (
      <div className={`plate ${pos} ${mine ? 'own' : ''} ${active ? 'active' : ''} ${h <= 5 ? 'low' : ''}`} onClick={(e) => plateTap(e, pos)}>
        {bubble && (
          <div key={bubble.id} className={`emote-bubble ${pos}`} role="status">
            <span className="sr-only">{t('emote.from', { name: p.name, text: '' })}</span>
            {emoteText(bubble.e)}
          </div>
        )}
        <div className="pl-body">
          <div className="pl-head">
            <span className="plate-title">{p.name}</span>
            {mine && <span className="plate-you">{t('plate.you')}</span>}
            {state.first === s && (
              <span className="first-mark" title={t('plate.first')}>
                ᛟ
              </span>
            )}
            {pk ? (
              <button className="pl-status link" onClick={() => setViewCard({ seat: s, id: pk.power })}>
                {t('plate.pick', { rune: POWERS[pk.power].rune, name: powerName(pk.power), lvl: pk.level + 1 })}
              </button>
            ) : (
              <span className="pl-status">{sub}</span>
            )}
          </div>
          <div className="pl-stats">
            <span className="st hp" title={t('plate.hp')}>
              <i className="gem-ico" />
              {h}
              <Delta value={h} knock />
            </span>
            <div className="pl-track" title={t('plate.hpTitle', { h, max: maxHp })}>
              {/* what was just lost stays lit for a moment behind the bar */}
              <b style={{ width: `${(Math.max(0, Math.min(h, maxHp)) / maxHp) * 100}%` }} />
              <i style={{ width: `${(Math.max(0, Math.min(h, maxHp)) / maxHp) * 100}%` }} />
            </div>
            <span className="st tk" title={t('plate.tokens')}>
              <TokenGlyph />
              {tokens(s)}
              <Delta value={tokens(s)} />
            </span>
          </div>
          {p.powers.length > 0 && (
            <div className="plate-runes" aria-label={s === bottom && !local ? t('plate.yourRunes') : t('plate.runesOf', { name: p.name })}>
              {p.powers.map((id) => (
                <button
                  key={id}
                  className={`rune-chip ${revealed && p.pick?.power === id ? 'on' : ''}`}
                  title={powerName(id)}
                  aria-label={powerName(id)}
                  style={{ ['--hue' as string]: POWERS[id].hue }}
                  onClick={() => {
                    sfx.page();
                    setViewCard({ seat: s, id });
                  }}
                >
                  <b className="rc-glyph">{POWERS[id].rune}</b>
                  <span className="rc-name">{powerName(id)}</span>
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
      const who = human === s ? t('sum.you') : names[s];
      return (
        <span key={s} className="sum-side">
          <span className="who">{who}</span>{' '}
          {dh !== 0 && <Hp n={dh} />}
          {dh !== 0 && dt !== 0 && ' · '}
          {dt !== 0 && <Tk n={dt} />}
          {dh === 0 && dt === 0 && <span className="same">{t('sum.same')}</span>}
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

  // dock items glide to their new spot when the panel changes shape (a hint comes or goes, the title wraps)
  useFlip(dockEl, toss === null);

  const noRunes = !state.players[0].pick && !state.players[1].pick;

  /** Round and phase in one place, at the top of the screen. */
  const roundPill = () => {
    let text = '';
    if (state.phase === 'roll') {
      const roll = Math.min(turnP.rolls + (turnP.hasRolled ? 0 : 1), ROLLS_PER_ROUND);
      text = t('hud.roll', { r: state.round, n: roll, max: ROLLS_PER_ROUND });
    } else if (state.phase === 'favor') text = t('hud.runes', { r: state.round });
    else if (resolving) text = t('hud.battle', { r: state.round });
    if (!text) return null;
    return (
      <div className="round-pill" role="status">
        <Morph k={text}>{text}</Morph>
      </div>
    );
  };

  const renderDock = () => {
    if (state.phase === 'roll') {
      const n = turnP.name;
      const keep = turnP.dice.filter((d) => !d.kept && d.selected).length;
      const free = turnP.dice.filter((d) => !d.kept).length;
      const roll = Math.min(turnP.rolls + (turnP.hasRolled ? 0 : 1), ROLLS_PER_ROUND);
      return (
        <>
          {myTurn ? (
            !turnP.hasRolled ? (
              <>
                {(() => {
                  const title = local ? t('banner.turn', { name: n }) : t('dock.yourTurn');
                  return (
                    <div className="dock-title">
                      <Morph k={title}>{title}</Morph>
                    </div>
                  );
                })()}
                <button className="btn primary big go" onClick={doRoll} disabled={rollBusy}>
                  <Icon name="dice" className="btn-ico" />
                  <Morph k={t('hint.roll')}>{t('hint.roll')}</Morph>
                </button>
                {keyHint(t('key.space'), t('key.roll'))}
              </>
            ) : (
              <>
                {(() => {
                  const title = rollBusy
                    ? t('dock.rolling')
                    : lastRoll
                      ? t('dock.lastRoll')
                      : keep
                        ? t('dock.keeping', { k: keep, r: free - keep })
                        : t('dock.choose');
                  return (
                    <div className="dock-title">
                      <Morph k={title}>{title}</Morph>
                    </div>
                  );
                })()}
                {(showTray || flat) && (
                  <DiceTray
                    dice={turnP.dice}
                    busy={rollBusy}
                    open={canPick}
                    cursor={cur}
                    onSet={(i, on) => {
                      haptic.tap();
                      toggleDie(state.turn, i, on);
                    }}
                  />
                )}
                {(() => {
                  const l = endLabel(turnP.dice);
                  return (
                    <button className={`btn primary big go ${l.sub ? 'two-line' : ''}`} onClick={doEnd} disabled={rollBusy} aria-label={endText(turnP.dice)}>
                      {!lastRoll && <Icon name="dice" className="btn-ico" />}
                      <Morph k={endText(turnP.dice)}>
                        {l.sub ? (
                          <span className="go-text">
                            {l.main}
                            <small>{l.sub}</small>
                          </span>
                        ) : (
                          l.main
                        )}
                      </Morph>
                    </button>
                  );
                })()}
                {!rollBusy && !lastRoll && pad && <div className="hint">{t('dock.padHint')}</div>}
                {!rollBusy && !lastRoll && !pad && (
                  <span className="key-hint">
                    {tx('dock.keys', { left: <kbd>←</kbd>, right: <kbd>→</kbd>, up: <kbd>↑</kbd>, down: <kbd>↓</kbd>, nums: <kbd>1-6</kbd> })}
                  </span>
                )}
                {!rollBusy && keyHint(t('key.space'), t('key.confirm'))}
              </>
            )
          ) : (
            <div className="waiting">{t('dock.otherRolling', { name: n })}</div>
          )}
          {showTally && !rollBusy && <Tally state={state} seats={[top, view]} names={names} />}
        </>
      );
    }
    if (state.phase === 'favor') {
      // the open rune picker is the panel now
      if (pickerSeat !== null && pickerOpen) return null;
      return (
        <>
          {pickerSeat === null ? (
            <div className="waiting">{t('dock.oppPicking')}</div>
          ) : (
            !pickerOpen && (
              <button className="btn primary" onClick={() => setPickerOpen(true)}>
                <Icon name="rune" className="btn-ico" /> {t('hint.pickRune')}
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
          <div className="caption-live" aria-live="polite" aria-atomic="true">
            <div className="caption" key={step}>
              {step < 0 && (noRunes ? t('cap.noRunes') : t('cap.revealed'))}
              {curBeat && caption(curBeat, names, prevSnap ?? state.before ?? { hp: [maxHp, maxHp] })}
              {done && (w === null ? t('cap.roundDone') : w === 'draw' ? t('cap.bothFall') : t('over.wins', { name: names[w] }))}
            </div>
          </div>
          {done && summary()}
          {done &&
            (waitingOther ? (
              <div className="waiting">{t('dock.waitOpp')}</div>
            ) : (
              <button className="btn primary go" onClick={doContinue}>
                {w === null ? t('hint.nextRound') : t('hint.next')}
              </button>
            ))}
          {playing && (
            <div className="dock-tools">
              <button className="btn ghost small skip" onClick={skipBattle}>
                {t('hint.skip')}
              </button>
            </div>
          )}
        </>
      );
    }
    return null;
  };

  const dock = renderDock();
  const reveal = resolving && step < 0 && !noRunes;
  const pickerP = pickerSeat !== null ? state.players[pickerSeat] : null;
  // runes are bought with the tokens held at the start of the round
  const purse = pickerP ? pickerP.tokens : 0;
  const selDef = sel ? POWERS[sel.power] : null;
  const sacrificeMax = pickerP ? maxSacrifice(pickerP.hp) : 0;
  /** Tokens still missing for the chosen level: the engine would refuse it, so the button says so. */
  const lacking = sel ? tokensShort(purse, sel.power, sel.level) : 0;
  /** No rune of the picker's is affordable: skipping is the only real choice. */
  const broke = !!pickerP && pickerP.powers.every((id) => tokensShort(purse, id, 0) > 0);
  const vcPick = viewCard ? state.players[viewCard.seat].pick : null;
  const vcLevel = viewCard && revealed && vcPick?.power === viewCard.id ? vcPick.level : viewCard && sel?.power === viewCard.id && viewCard.seat === pickerSeat ? sel.level : null;
  const pickerShown = pickerSeat !== null && !!pickerP && pickerOpen;

  // ---------- Training ----------
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const hint = coach && !opening
    ? boardStep(
        {
          phase: state.phase,
          mine: myTurn,
          rolls: turnP.rolls,
          hasRolled: turnP.hasRolled,
          // the throw has arrived but its animation starts only after this render
          rolling: rollBusy || (!!state.rollAnim && state.rollAnim.id !== seenAnim.current),
          keeping: turnP.dice.filter((d) => !d.kept && d.selected).length,
          picking: pickerShown,
          chosen: !!sel,
          lacking: lacking > 0,
          battle: !resolving ? null : step < 0 ? 'intro' : playing ? 'running' : 'done',
        },
        seen,
      )
    : null;
  const reading = !!hint?.ok;
  useEffect(() => setHold(reading), [reading]);

  return (
    <div className={`board3d ${pad ? 'has-pad' : ''} ${pickerShown ? 'picker-open' : ''} ${focusKind === 'bowl' ? 'zoom' : ''} ${toss === 'toss' ? 'tossing' : toss === 'carry' ? 'arriving' : ''}`} tabIndex={-1} data-focus-home>
      <div className="scene-host" ref={hostEl} />
      {hud && (
        <>
          {roundPill()}
          {renderPlate(top, 'top')}
          <div className="hud-foot" ref={footEl}>
            {renderPlate(view, 'bottom')}
            {dock && (
              <div className={`dock ${state.phase}`} ref={dockEl}>
                {dock}
              </div>
            )}
          </div>
        </>
      )}
      {toss && (
        <Coin
          state={state}
          pickSide={coin.pickSide}
          note={coin.note}
          landed={coinDown}
          leaving={toss === 'carry'}
          onToss={(up) => {
            coin.onToss(up);
            setTossUp(up);
          }}
        />
      )}
      {netNote && <div className="net-note">{netNote}</div>}
      {emotes && hud && (
        <div className={`emote-dock ${emoteMenu ? 'open' : ''}`}>
          {emoteMenu && (
            <div className="emote-menu" role="menu" aria-label={t('emote.open')}>
              {EMOTES.map((e) => (
                <button key={e} role="menuitem" className="emote-pick" disabled={emoteCool} onClick={() => sendEmote(e)}>
                  {emoteText(e)}
                </button>
              ))}
            </div>
          )}
          <button
            className={`icon-btn emote-btn ${emoteCool ? 'cool' : ''}`}
            aria-expanded={emoteMenu}
            aria-label={emoteMenu ? t('emote.close') : t('emote.open')}
            title={t('emote.open')}
            onClick={() => {
              sfx.ui();
              setEmoteMenu((v) => !v);
            }}
          >
            <SpeechIcon />
          </button>
        </div>
      )}
      <div className="sr-only" aria-live="polite">
        {banner?.text}
      </div>
      {/* the open rune picker already says what to do, and the banner would sit right over it */}
      {banner?.show && !pickerShown && (
        <div key={banner.key} className="turn-banner" aria-hidden>
          <span>{banner.text}</span>
        </div>
      )}

      {reveal && (
        <div className="reveal" ref={revealEl}>
          {[top, view].map((s) => {
            const pk = state.players[s].pick;
            return (
              <div key={s} className={`reveal-side ${s === view ? 'b' : 't'} ${pk ? '' : 'none'}`}>
                <div className="reveal-name">{names[s]}</div>
                {pk ? (
                  <FavorCard id={pk.power} level={pk.level} compact />
                ) : (
                  <div className="reveal-none">
                    <i aria-hidden />
                    {t('plate.noRune')}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {pickerShown && pickerP && pickerSeat !== null && (
        <PickerSheet boxRef={pickerEl} onHide={() => setPickerOpen(false)}>
          <div className="sheet-grip" data-grip aria-hidden />
          <button className="picker-hide" title={t('picker.peek')} aria-label={t('picker.hide')} onClick={() => setPickerOpen(false)}>
            ▾
          </button>
          <h2>{broke ? t('picker.broke') : local ? t('picker.titleNamed', { name: names[pickerSeat] }) : t('picker.title')}</h2>
          <p className="muted picker-budget">
            {tx('picker.projected', {
              n: (
                <b>
                  {purse}
                  <TokenGlyph />
                </b>
              ),
            })}
          </p>
          {showTally && <Tally state={state} seats={[other(pickerSeat), pickerSeat]} names={names} />}
          <div className="picker-cards">
            {pickerP.powers.map((id) => (
              <FavorCard
                key={id}
                id={id}
                compact
                selected={sel?.power === id}
                level={sel?.power === id ? sel.level : null}
                affordable={purse}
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
          <div className="picker-actions">
            {selDef?.sacrifice && sel && (
              <label className="sacrifice">
                {tx('picker.sacrifice', { n: <b>{sel.x ?? 0}</b> })}
                <input
                  type="range"
                  min={0}
                  max={sacrificeMax}
                  value={sel.x ?? 0}
                  onChange={(e) => setSel({ ...sel, x: Number(e.target.value) })}
                />
              </label>
            )}
            <button
              className={`btn ${broke ? 'primary' : 'ghost'}`}
              onClick={() => {
                haptic.tap();
                dispatch({ type: 'pick', by: pickerSeat, pick: null });
              }}
            >
              {t('hint.noRune')}
            </button>
            {!broke && (
              <button
                className="btn primary"
                disabled={!sel || lacking > 0}
                onClick={() => {
                  sfx.power();
                  haptic.tap();
                  dispatch({ type: 'pick', by: pickerSeat, pick: sel });
                }}
              >
                {lacking > 0 ? t('card.short', { n: lacking }) : t('hint.cast')}
                {lacking > 0 && (
                  <span className="cast-cost">
                    <TokenGlyph />
                  </span>
                )}
                {sel && lacking <= 0 && (
                  <span className="cast-cost">
                    · {POWERS[sel.power].costs[sel.level]}
                    <TokenGlyph />
                  </span>
                )}
              </button>
            )}
          </div>
        </PickerSheet>
      )}

      {hint && coach && !viewCard && (
        <Coach
          step={hint}
          onOk={() => {
            setSeen((s) => new Set(s).add(hint.id));
            if (hint.id === 'sum') coach.onDone();
          }}
          onSkip={coach.onSkip}
        />
      )}
      {viewCard && (
        <Modal onClose={() => setViewCard(null)} className="card-modal" cardClassName="card-modal-inner" label={t('card.label', { name: powerName(viewCard.id) })}>
          <div className="card-owner">{tx('card.owner', { name: <b>{names[viewCard.seat]}</b> })}</div>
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
            {t('common.close')}
          </button>
        </Modal>
      )}
    </div>
  );
}
