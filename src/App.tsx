import { ReactNode, Suspense, lazy, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { BOT_LEVELS, BOT_PROFILES, BotLevel, botDraft } from './engine/bot';
import {
  CampaignOutcome,
  Foe,
  currentTrial,
  foeGameOptions,
  loadDaily,
  loadProgress,
  recordForfeitFor,
  recordOutcome,
} from './engine/campaign';
import { Battery } from './ui/Battery';
import { Campaign, foeKicker, foeRewardLine } from './ui/Campaign';
import { FoeIntro } from './ui/FoeIntro';
import { StoryScene } from './ui/StoryScene';
import { type SceneId, type StoryState, entryScenes, knownName, loadStory, markSeen, noteFight, scenesAfter, scenesBefore } from './ui/story';
import { Action, GameState, Seat, VARIANTS, VARIANT_HP, Variant, apply, newGame, redactFor, variantOptions } from './engine/engine';
import { CODE_LEN, Link, NetMsg, host, join, normalizeCode } from './net/net';
import { type CoinSide, Draft, GameOver, PlainCoin, Rules } from './ui/Screens';
import { usePadHandler } from './ui/gamepad';
import type { IconName } from './ui/gameIcons';
import { Icon } from './ui/icons';
import { PadBar } from './ui/PadBar';
import { QrCode, Scanner } from './ui/Qr';
import { Settings } from './ui/Settings';
import { About } from './ui/About';
import { Account } from './ui/Account';
import { ACCOUNTS, syncSoon } from './sync/run';
import { PurchaseReturn } from './ui/Shop';
import { holdBack, isInstalled, leavePage, releaseBack, startBack, useBack } from './ui/back';
import { campaignEnd } from './ui/campaignEnd';
import { leaveCost, picksSide } from './ui/leave';
import { LEARN_TOKENS, hasLearned, setLearned } from './ui/lesson';
import { setUpdateIdle } from './update';
import { sfx } from './ui/sound';
import { recordForfeit, recordResignWin, watchGame } from './ui/achievements';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { Modal } from './ui/Modal';
import { haptic } from './ui/haptics';
import { Morph, nav } from './ui/transitions';
import { isAppReloading } from './reload';
import { AchievementToasts, ImportFromLink, InstallButton, Progress } from './ui/Progress';
import { checkCosmeticUnlocks } from './ui/cosmetics';
import { type Looks, getLooks, getShowEmotes, getVariant, onLooks, readLooks, revalidateLooks, setVariant as saveVariant } from './ui/prefs';
import { EMOTE_GAP, rateGate } from './ui/emotes';
import { t, useLang } from './i18n/react';
import { foeText } from './i18n/game';

// the 3D board pulls in three.js and the physics engine: load it only when a game starts
const loadBoard = () => import('./ui/Board').then((m) => ({ default: m.Board }));
const Board = lazy(loadBoard);

// the live table behind the menu: the same lazily loaded 3D code, the menu works without it
const HeroBackdrop = lazy(() => import('./ui/HeroBackdrop').then((m) => ({ default: m.HeroBackdrop })));

// 'saga' is the campaign screen, 'story' its scenes, 'intro' a foe stepping up before a fight,
// 'campaign' a game against a saga, trial or daily foe
// 'pick-*' are the setup steps of the main menu (bot strength, second player, online room)
// 'pick-learn' offers the training match ('learn': a real game against an easy bot, with hints) and the rules
type Mode = 'menu' | 'pick-learn' | 'learn' | 'pick-bot' | 'pick-local' | 'pick-net' | 'local' | 'bot' | 'host' | 'guest' | 'saga' | 'story' | 'intro' | 'campaign';

function BackArrow() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path d="M15 4.5 7.5 12l7.5 7.5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** The player's name, top left of the main menu: tap to edit, saved for every mode. */
function NameChip({ name, onChange }: { name: string; onChange: (v: string) => void }) {
  const [edit, setEdit] = useState(false);
  if (edit)
    return (
      // same chip, the name becomes a field: the avatar stays and the width follows the text
      <span className="name-chip editing">
        <span className="name-chip-rune" aria-hidden>
          ᛟ
        </span>
        <input
          className="name-chip-input"
          value={name}
          placeholder={t('player.1')}
          maxLength={18}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          enterKeyHint="done"
          style={{ width: `${Math.max(6, name.length + 2)}ch` }}
          aria-label={t('menu.yourName')}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => setEdit(false)}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === 'Escape') && setEdit(false)}
        />
        {/* the pencil's slot stays, so the chip keeps its width while editing */}
        <svg viewBox="0 0 24 24" aria-hidden className="name-chip-pen" style={{ visibility: 'hidden' }} />
      </span>
    );
  return (
    <button className="name-chip" onClick={() => setEdit(true)} aria-label={t('menu.editName', { name: name || t('player.1') })}>
      <span className="name-chip-rune" aria-hidden>
        ᛟ
      </span>
      <span className="name-chip-text">{name || t('player.1')}</span>
      <svg viewBox="0 0 24 24" aria-hidden className="name-chip-pen">
        <path d="M4 20h4L19 9l-4-4L4 16z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/** A big entry of the main menu: title and a short line on what it is. */
function MenuEntry({ title, hint, icon, main, className = '', onClick }: { title: string; hint: string; icon: IconName; main?: boolean; className?: string; onClick: () => void }) {
  return (
    <button
      className={`menu-entry ${main ? 'main' : ''} ${className}`}
      onClick={() => {
        haptic.tap();
        onClick();
      }}
    >
      <Icon name={icon} className="menu-entry-icon" />
      <b>{title}</b>
      <small>{hint}</small>
    </button>
  );
}

/** Label, in-game name and hint of a bot level, in the current language. */
const botInfo = (l: BotLevel) => ({
  label: t(`bot.${l}.label`),
  name: t(`bot.${l}.name`),
  hint: t(`bot.${l}.hint`),
});
const BOT_SEAT: Seat = 1;

/**
 * The scroll container of every screen. `screen` names what is shown: when it changes, the new
 * screen starts at the top instead of inheriting the previous one's scroll position.
 */
function Stage({ screen, children }: { screen: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // the top row gets its backdrop only once content scrolls under it
  const [scrolled, setScrolled] = useState(false);
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
    setScrolled(false);
  }, [screen]);
  return (
    <div className={`stage ${scrolled ? 'scrolled' : ''}`} ref={ref} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 4)}>
      {children}
    </div>
  );
}

const load = (k: string, d: string) => {
  try {
    return localStorage.getItem(k) ?? d;
  } catch {
    return d;
  }
};
const save = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
};

/** Match length for quick games: a compact segmented control (shared by the menu cards). */
/** Match lengths shortest first, so the row reads as a scale. */
const LENGTH_ORDER: Variant[] = ['short', 'normal', 'long'];

function VariantPick({ value, onPick }: { value: Variant; onPick: (v: Variant) => void }) {
  return (
    <div className="variant-pick seg" role="radiogroup" aria-label={t('menu.variant')}>
      <i className="seg-thumb" style={{ ['--i' as string]: LENGTH_ORDER.indexOf(value) }} aria-hidden />
      {LENGTH_ORDER.map((v) => (
        <button
          key={v}
          role="radio"
          aria-checked={value === v}
          aria-label={t('variant.aria', {
            name: t(`variant.${v}`),
            n: VARIANT_HP[v],
          })}
          className={`variant-opt ${value === v ? 'on' : ''}`}
          onClick={() => {
            if (v === value) return;
            sfx.select();
            haptic.tap();
            onPick(v);
          }}
        >
          <span className="variant-name">{t(`variant.${v}`)}</span>
          <span className="variant-hp">{VARIANT_HP[v]} ♥</span>
        </button>
      ))}
    </div>
  );
}

function ConfirmLeave({ warning, onYes, onNo }: { warning: string; onYes: () => void; onNo: () => void }) {
  const titleId = useId();
  const stay = useRef<HTMLButtonElement>(null);
  // not autoFocus: the shared Modal must first see what had focus, to give it back on close
  useEffect(() => stay.current?.focus({ preventScroll: true }), []);
  usePadHandler(
    (b) => {
      if (b === 'b' || b === 'start') {
        onNo();
        return true;
      }
      return false;
    },
    [onNo],
  );
  return (
    <Modal onClose={onNo} labelledBy={titleId} cardClassName="modal-card confirm">
      <h3 id={titleId}>{t('confirm.title')}</h3>
      <p className="muted">{warning}</p>
      <div className="share-btns">
        <button className="btn ghost leave" onClick={onYes}>
          {t('confirm.yes')}
        </button>
        <button className="btn primary" ref={stay} onClick={onNo}>
          {t('confirm.stay')}
        </button>
      </div>
    </Modal>
  );
}

/**
 * The last Back in the installed app: ask, because an accidental press would close the game.
 * There is no "exit" button: Android does not let a web app close itself, only its own Back does.
 */
function ConfirmExit({ onStay }: { onStay: () => void }) {
  const titleId = useId();
  const stay = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    stay.current?.focus({ preventScroll: true });
    // a double press by accident must not go straight through: only after a moment Back leaves
    const id = setTimeout(holdBack, 700);
    return () => {
      clearTimeout(id);
      releaseBack();
    };
  }, []);
  return (
    <Modal onClose={onStay} labelledBy={titleId} cardClassName="modal-card confirm">
      <SwallowBack />
      <h3 id={titleId}>{t('exit.title')}</h3>
      <p className="muted">{t('exit.text')}</p>
      <div className="share-btns">
        <button className="btn primary" ref={stay} onClick={onStay}>
          {t('confirm.stay')}
        </button>
      </div>
    </Modal>
  );
}
/** Sits over the dialog's own Back handling, so a quick second press does nothing. */
function SwallowBack() {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(true), []);
  useBack(on ? () => {} : null);
  return null;
}

/** The end of the training: keep playing this very match or go to the menu. */
function LearnDone({ onPlay, onMenu, onRules }: { onPlay: () => void; onMenu: () => void; onRules: () => void }) {
  const titleId = useId();
  return (
    <Modal onClose={onPlay} labelledBy={titleId} cardClassName="modal-card confirm learn-done">
      <h3 id={titleId}>{t('learn.done.title')}</h3>
      <p className="muted">{t('learn.done.text')}</p>
      <div className="share-btns">
        <button className="btn ghost" onClick={onMenu}>
          {t('common.toMenu')}
        </button>
        <button className="btn primary" onClick={onPlay}>
          {t('learn.done.play')}
        </button>
      </div>
      <button className="coach-skip" onClick={onRules}>
        {t('learn.done.rules')}
      </button>
    </Modal>
  );
}

/** What an untouched name was saved as by earlier versions: not a name the player chose. */
const DEFAULT_NAMES = ['Гравець 1', 'Гравець 2'];
const loadName = (key: string) => {
  const v = load(key, '');
  return DEFAULT_NAMES.includes(v) ? '' : v;
};

export default function App() {
  // every text below is read while rendering, so a new language shows at once
  useLang();
  const [mode, setMode] = useState<Mode>('menu');
  const [game, setGame] = useState<GameState | null>(null);
  const gameRef = useRef<GameState | null>(null);
  const link = useRef<Link | null>(null);
  // bumped on every new online session and on leaving: late callbacks from an old link are ignored
  const session = useRef(0);
  const guestHere = useRef(false);
  /** The online opponent is gone (left or connection lost): leaving then is no forfeit. */
  const opponentGone = useRef(false);
  /** The running game was already counted as a forfeit (e.g. on pagehide). */
  const forfeited = useRef(false);
  /**
   * The coin of the current game has been tossed (bot and campaign: the player picks a side, then
   * the toss draws who starts). From then on leaving is a forfeit, as in 'play'. Cleared by every
   * state outside the coin phase (a new game or a rematch starts at the draft) and on leaving.
   */
  const tossed = useRef(false);
  /** The face of the coin that came up in the current game, when the player called a side. */
  const coinUp = useRef<CoinSide | null>(null);
  const [ask, setAsk] = useState<null | (() => void)>(null);
  const [code, setCode] = useState('');
  const [net, setNet] = useState('');
  const [error, setError] = useState('');
  const [rules, setRules] = useState(false);
  const [settings, setSettings] = useState(false);
  const [about, setAbout] = useState(false);
  const [exitAsk, setExitAsk] = useState(false);
  const [learned, setLearnedState] = useState(hasLearned);
  /** Training hints: on, their closing question, or off. */
  const [coaching, setCoaching] = useState<'on' | 'done' | null>(null);
  const endCoaching = (to: 'done' | null) => {
    setLearned();
    setLearnedState(true);
    setCoaching(to);
  };
  const [scan, setScan] = useState(false);
  const [copied, setCopied] = useState(false);
  // controller: Start opens the settings, Select the rules (and closes them again)
  usePadHandler((b) => {
    if (b === 'start') {
      setRules(false);
      setSettings((v) => !v);
      return true;
    }
    if (b === 'select') {
      setSettings(false);
      setRules((v) => !v);
      return true;
    }
    return false;
  }, []);
  const [name1, setName1] = useState(() => loadName('rf-name1'));
  const [name2, setName2] = useState(() => loadName('rf-name2'));
  const [joinCode, setJoinCode] = useState(() => normalizeCode(new URLSearchParams(location.search).get('join') ?? ''));

  useEffect(() => save('rf-name1', name1), [name1]);
  useEffect(() => save('rf-name2', name2), [name2]);
  const [botLevel, setBotLevel] = useState<BotLevel>(() => {
    const v = load('rf-bot', 'normal') as BotLevel;
    return BOT_LEVELS.includes(v) ? v : 'normal';
  });
  useEffect(() => save('rf-bot', botLevel), [botLevel]);
  const [variant, setVariantState] = useState<Variant>(getVariant);
  const pickVariant = (v: Variant) => {
    setVariantState(v);
    saveVariant(v);
  };

  // ---------- online quick reactions ----------
  // the opponent's latest reaction (shown by Board); at most one per EMOTE_GAP gets through
  const [emoteIn, setEmoteIn] = useState<{ e: number; id: number } | null>(null);
  const emoteGate = useRef(rateGate(EMOTE_GAP - 300));
  const onEmote = (m: NetMsg) => {
    if (m.k !== 'emote' || !getShowEmotes() || !emoteGate.current.pass(performance.now())) return;
    setEmoteIn((cur) => ({ e: m.e, id: (cur?.id ?? 0) + 1 }));
  };
  /** The online opponent forfeited on purpose: say so instead of "connection lost". */
  const resigned = useRef(false);
  const onResign = () => {
    if (resigned.current) return;
    resigned.current = true;
    opponentGone.current = true;
    recordResignWin(gameRef.current, mode, mode === 'guest' ? 1 : 0);
    sfx.leave();
    setNet(t('net.oppResigned'));
  };
  // ---------- online looks ----------
  // the opponent's table, dice and bowl; null until they arrive (or for good, from an older version)
  const [foeLooks, setFoeLooks] = useState<Looks | null>(null);
  const sendLooks = () => link.current?.send({ k: 'looks', looks: getLooks() });
  // changed in the settings mid-game: the other side sees it too
  useEffect(() => onLooks(sendLooks), []);
  const sendEmote = useCallback((e: number) => link.current?.send({ k: 'emote', e }), []);

  const commit = useCallback((n: GameState) => {
    if (n.phase !== 'coin') tossed.current = false;
    if (n.phase === 'draft') coinUp.current = null;
    gameRef.current = n;
    setGame(n);
    if (link.current && modeRef.current === 'host') link.current.send({ k: 'state', state: redactFor(n, 1) });
  }, []);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const dispatch = useCallback(
    (a: Action) => {
      if (modeRef.current === 'guest') {
        link.current?.send({ k: 'action', action: { ...a, by: 1 } as Action });
        return;
      }
      const g = gameRef.current;
      if (!g) return;
      const n = apply(g, a);
      if (n !== g) commit(n);
    },
    [commit],
  );

  const leave = () => {
    // a decided game keeps its real result; leaving an undecided one against someone is a loss
    settle();
    forfeit();
    forfeited.current = false;
    tossed.current = false;
    opponentGone.current = false;
    resigned.current = false;
    session.current += 1;
    guestHere.current = false;
    setAsk(null);
    link.current?.close();
    link.current = null;
    gameRef.current = null;
    setGame(null);
    setNet('');
    setError('');
    setCode('');
    setEmoteIn(null);
    setFoeLooks(null);
    setMode('menu');
    setCoaching(null);
    // the state marks our Back entries (ui/back.ts): keep it
    history.replaceState(history.state, '', location.pathname);
  };

  const startLocal = () => {
    setMode('local');
    commit(newGame([name1 || t('player.1'), name2 || t('player.2')], variantOptions(variant)));
  };

  const startBot = () => {
    setMode('bot');
    commit(newGame([name1 || t('player.1'), botInfo(botLevel).name], variantOptions(variant)));
  };

  const startLearn = () => {
    setMode('learn');
    setCoaching('on');
    commit(newGame([name1 || t('player.1'), t('learn.foe')], { tokens: LEARN_TOKENS }));
  };

  // ---------- Saga (campaign) ----------
  const [foe, setFoe] = useState<Foe | null>(null);
  /** What the last finished campaign game actually recorded (null while a game runs). */
  const [sagaResult, setSagaResult] = useState<null | (CampaignOutcome & { won: boolean })>(null);
  const startFoe = (f: Foe) => {
    setFoe(f);
    setSagaResult(null);
    setMode('campaign');
    commit(newGame([name1 || t('player.1'), knownName(f, loadProgress())], foeGameOptions(f)));
  };
  /** The story scenes on screen: what they lead to and where Back goes. */
  const [tale, setTale] = useState<null | { ids: SceneId[]; story: StoryState; end: string; then: () => void; back: () => void }>(null);
  /** The Saga screen opens on this chapter after a scene was read again there. */
  const [sagaChapter, setSagaChapter] = useState<number | undefined>();
  const play = (ids: SceneId[], end: string, then: () => void, back: () => void = backToSaga) => {
    if (!ids.length) return then();
    gameRef.current = null;
    setGame(null);
    setTale({ ids, story: loadStory(), end, then, back });
    setMode('story');
  };
  /** From the menu: how it all began comes first, once. */
  const openSaga = () => play(entryScenes(loadProgress(), loadStory()), t('story.next'), backToSaga, () => setMode('menu'));
  /** Into the fight, through the scenes that lead up to it (each plays once). */
  const fightFoe = (f: Foe) => play(scenesBefore(f, loadProgress(), loadStory()), t('story.fight'), () => startFoe(f));
  /** Every campaign, trial and daily fight starts with the foe's intro screen. */
  const showIntro = (f: Foe) => {
    gameRef.current = null;
    setGame(null);
    setFoe(f);
    setSagaResult(null);
    setMode('intro');
  };
  const backToSaga = () => {
    gameRef.current = null;
    setGame(null);
    setSagaChapter(undefined);
    setMode('saga');
  };
  // record each finished campaign game once (a rematch is a new game). Reset only while the game
  // is undecided: a game settled on leaving (settle) must not be booked again when it reaches 'over'.
  const sagaRecorded = useRef(false);
  const recordSaga = (f: Foe, g: GameState) => {
    if (sagaRecorded.current) return;
    sagaRecorded.current = true;
    const won = g.winner === 0;
    noteFight(f, won, g.players[0].hp, loadProgress());
    setSagaResult({ won, ...recordOutcome(f, won) });
    // a saga win may open a table or dice skin; announce it (listeners live in AchievementToasts)
    checkCosmeticUnlocks();
    // a saved table or dice look that was locked may be open again
    revalidateLooks();
  };
  useEffect(() => {
    if (mode !== 'campaign' || !foe || !game) return;
    if (game.winner === null) {
      sagaRecorded.current = false;
      setSagaResult(null);
      return;
    }
    if (game.phase === 'over') recordSaga(foe, game);
  }, [mode, foe, game]);

  // the bot picks its runes as soon as the draft opens (again after a rematch)
  useEffect(() => {
    const vsBot = mode === 'bot' || mode === 'learn' || (mode === 'campaign' && foe);
    if (!vsBot || game?.phase !== 'draft' || game.players[BOT_SEAT].draftDone) return;
    const mirror = mode === 'campaign' && foe?.mirror;
    // this foe plays with the player's own runes: wait for the pick
    if (mirror && !game.players[0].draftDone) return;
    const powers = mirror ? [...game.players[0].powers] : mode === 'campaign' && foe ? botDraft(foe.profile) : botDraft(mode === 'learn' ? 'easy' : botLevel);
    const timer = setTimeout(() => dispatch({ type: 'draft', by: BOT_SEAT, powers }), 500);
    return () => clearTimeout(timer);
  }, [mode, game, botLevel, foe, dispatch]);

  const startHost = () => {
    setMode('host');
    setError('');
    setNet(t('net.opening'));
    const my = ++session.current;
    const live = () => session.current === my;
    guestHere.current = false;
    link.current = host({
      onOpen: (c) => {
        if (!live()) return;
        setCode(c);
        setNet((s) => (s === t('net.opening') ? '' : s));
      },
      onGuest: (guestName) => {
        if (!live()) return;
        if (!guestHere.current) sfx.join();
        guestHere.current = true;
        opponentGone.current = false;
        resigned.current = false;
        const g = gameRef.current;
        if (!g) commit(newGame([name1 || t('player.1'), guestName || t('player.2')], variantOptions(variant)));
        else {
          let n = g;
          try {
            n = apply(g, {
              type: 'rename',
              by: 1,
              name: String(guestName).slice(0, 18),
            });
          } catch {
            /* keep the old name */
          }
          commit(n);
        }
        sendLooks();
        setNet('');
      },
      onMsg: (m: NetMsg) => {
        if (!live()) return;
        if (m.k === 'emote') return onEmote(m);
        if (m.k === 'looks') return setFoeLooks(readLooks(m.looks));
        if (m.k === 'resign') return onResign();
        if (m.k !== 'action') return;
        const g = gameRef.current;
        if (!g) return;
        let n = g;
        try {
          n = apply(g, { ...m.action, by: 1 } as Action);
        } catch (e) {
          console.warn('Rejected guest action', m.action, e);
        }
        if (n !== g) commit(n);
        else link.current?.send({ k: 'state', state: redactFor(g, 1) });
      },
      onGuestLeft: () => {
        if (!live() || resigned.current) return;
        if (guestHere.current) sfx.leave();
        guestHere.current = false;
        opponentGone.current = true;
        setNet(t('net.guestLeft'));
      },
      onError: (e) => live() && setError(e),
    });
  };

  const startJoin = (raw = joinCode) => {
    const c = normalizeCode(raw);
    if (c.length < CODE_LEN) return;
    setMode('guest');
    setError('');
    setNet(t('net.connecting'));
    const my = ++session.current;
    const live = () => session.current === my;
    let lost = false;
    link.current = join(c, name1 || t('player.guest'), {
      onOpen: () => {
        if (!live()) return;
        // back after a drop: the sound comes with the state
        if (!lost) sfx.join();
        sendLooks();
        setNet('');
      },
      onStatus: (s) => live() && !resigned.current && setNet(s),
      onMsg: (m) => {
        if (!live()) return;
        if (m.k === 'emote') return onEmote(m);
        if (m.k === 'looks') return setFoeLooks(readLooks(m.looks));
        if (m.k === 'resign') return onResign();
        if (m.k !== 'state') return;
        const cur = gameRef.current;
        const s = m.state;
        // the host is clearly there: drop any stale "connection lost" note
        if (lost) sfx.join();
        lost = false;
        opponentGone.current = false;
        resigned.current = false;
        setNet('');
        // relay messages can arrive twice or out of order: only ever step forward. A rematch
        // continues the old game's seq (engine 'rematch'), so a new game is always newer too.
        if (cur && s.seq <= cur.seq) return;
        gameRef.current = s;
        setGame(s);
      },
      onClose: () => {
        if (!live() || resigned.current) return;
        if (!lost) sfx.leave();
        lost = true;
        opponentGone.current = true;
        setNet(t('net.hostLost'));
      },
      onError: (e) => {
        if (!live()) return;
        setError(e);
        // the seat went to someone else in the middle of a game: the lobby error is not on screen
        if (!gameRef.current) return;
        opponentGone.current = true;
        setNet(e);
      },
    });
  };

  const seat: Seat = mode === 'guest' ? 1 : 0;
  const local = mode === 'local';
  const pickSide = picksSide(mode);
  /** Options for engine gameStage, shared by leaveCost and the forfeit record (local and online: the coin stays 'setup'). */
  const stageOpts = () => ({ tossed: pickSide && tossed.current });
  const canAct = useCallback((s: Seat) => (local ? true : s === seat), [local, seat]);

  /** What leaving means right now. Reads the refs on every call: forfeit also runs from pagehide, long after a render. */
  const leaveNow = () =>
    leaveCost({
      game: gameRef.current,
      mode,
      tossed: stageOpts().tossed,
      forfeited: forfeited.current,
      opponentGone: opponentGone.current,
      foe,
      trialStreak: foe?.kind === 'trial' ? loadProgress().streak : 0,
    });
  /** Counts leaving a running game as a loss: in stats and, in the campaign, against the foe (ends a trial streak). */
  const forfeit = () => {
    if (!leaveNow()?.forfeit) return;
    forfeited.current = true;
    // tell the online opponent it was a forfeit, not a dropped connection
    if (mode === 'host' || mode === 'guest') link.current?.send({ k: 'resign' });
    recordForfeit(gameRef.current, mode, seat, mode === 'bot' ? botLevel : undefined, stageOpts());
    if (mode === 'campaign' && foe) {
      noteFight(foe, false, 0, loadProgress());
      recordForfeitFor(foe);
    }
  };
  /**
   * Leaving a decided game whose last round is still playing back (phase 'resolve', winner set):
   * book the real result now, exactly as reaching 'over' would. Repeats are harmless.
   */
  const settle = () => {
    const g = gameRef.current;
    if (!g || g.winner === null || g.phase === 'over') return;
    // the campaign first: the saga achievements watchGame checks read the saved progress
    if (mode === 'campaign' && foe) recordSaga(foe, g);
    watchGame({ ...g, phase: 'over' }, mode, seat, botLevel);
  };
  // closing or reloading the tab mid-game is leaving too (best effort: pagehide is the last
  // reliable moment, and localStorage writes are synchronous). An automatic reload after a
  // deploy is not the player's choice and does not count.
  const latest = useRef({ forfeit, settle, leave });
  latest.current = { forfeit, settle, leave };
  useEffect(() => {
    const onHide = () => {
      if (isAppReloading()) return;
      latest.current.settle();
      latest.current.forfeit();
    };
    // back from the browser's page cache after a forfeit: that game is over, return to the menu
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted && forfeited.current) latest.current.leave();
    };
    window.addEventListener('pagehide', onHide);
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('pageshow', onShow);
    };
  }, []);

  // stats and achievements: follows every state change, records a finished game once
  const [progress, setProgress] = useState(false);
  const [account, setAccount] = useState(false);
  useEffect(() => watchGame(game, mode, seat, botLevel), [game, mode, seat, botLevel]);

  /** Where the top-left back button leads; null in a game (leaving it goes through the settings). */
  const back: (() => void) | null =
    mode === 'pick-learn' || mode === 'pick-bot' || mode === 'pick-local' || mode === 'pick-net'
      ? () => setMode('menu')
      : mode === 'saga'
        ? leave
        : mode === 'story' && tale
          ? tale.back
          : mode === 'intro'
            ? backToSaga
            : (mode === 'host' || mode === 'guest') && !game
              ? () => {
                  leave();
                  setMode('pick-net');
                }
              : null;
  usePadHandler(
    (b) => {
      // the foe intro handles B itself
      // and an open dialog closes first
      if (b !== 'b' || !back || mode === 'intro' || document.querySelector('.modal-card')) return false;
      nav(back)();
      return true;
    },
    [back, mode],
  );

  const toolbar = (
    <div className="toolbar">
      {back ? (
        <button className="icon-btn back-btn" title={t('common.back')} aria-label={t('common.back')} onClick={nav(back)}>
          <BackArrow />
        </button>
      ) : (
        mode === 'menu' && <NameChip name={name1} onChange={setName1} />
      )}
      <Battery />
      <button className="icon-btn set-btn" title={t('toolbar.settings')} aria-label={t('toolbar.settings')} onClick={() => setSettings(true)}>
        <Icon name="settings" />
      </button>
    </div>
  );
  /** Runs `then` right away when leaving changes nothing (see leaveCost), otherwise after the player confirms. */
  const confirmLeave = (then: () => void) => {
    if (!leaveNow()) then();
    else setAsk(() => then);
  };

  // the phone's Back button, once every dialog is closed: one screen back, a question in a game,
  // and at the menu a question before the installed app closes
  const onSystemBack = useRef(() => {});
  onSystemBack.current = () => {
    if (back) nav(back)();
    else if (mode !== 'menu') confirmLeave(leave);
    else if (isInstalled()) setExitAsk(true);
    else leavePage();
  };
  useEffect(() => startBack(() => onSystemBack.current()), []);
  // a new build may restart the app only from the menu
  useEffect(() => {
    setUpdateIdle(mode === 'menu');
    // back from a game: send what it brought
    if (mode === 'menu') void syncSoon();
  }, [mode]);

  // which screen is shown, for the scroll reset: the in-game phases (roll, pick, ...) are one screen
  const phase = game?.phase;
  // the coin is tossed on the board, so it is the same screen
  const screen = `${mode}:${!game ? 'none' : phase === 'draft' || phase === 'over' ? phase : 'board'}`;
  // the 3D table is a big chunk: fetch it while the runes are picked, so the toss starts at once
  useEffect(() => {
    if (phase === 'draft') loadBoard().catch(() => undefined);
  }, [phase]);
  // a new toss is a new table, even if a guest's relay lost everything between two games
  const table = useRef({ n: 0, phase });
  if (table.current.phase !== phase) table.current = { n: table.current.n + (phase === 'coin' ? 1 : 0), phase };

  let body: ReactNode;
  if (mode === 'menu') {
    body = (
      <div className="screen menu">
        <div className="logo">
          <div className="logo-runes">ᚱ ᚢ ᚾ ᛖ ᚠ ᚨ ᛚ ᛚ</div>
          <h1>Runefall</h1>
          <div className="logo-sub">{t('menu.tagline')}</div>
        </div>
        <nav className="menu-nav" aria-label={t('menu.navAria')}>
          <MenuEntry main icon="axe" title={t('menu.saga.title')} hint={t('menu.saga.short')} onClick={nav(openSaga)} />
          <MenuEntry icon="helm" title={t('menu.bot.title')} hint={t('menu.bot.short')} onClick={nav(() => setMode('pick-bot'))} />
          <MenuEntry icon="shield" title={t('menu.local.title')} hint={t('menu.local.short')} onClick={nav(() => setMode('pick-local'))} />
          <MenuEntry icon="arrow" title={t('menu.net.title')} hint={t('menu.net.short')} onClick={nav(() => setMode('pick-net'))} />
          <MenuEntry className={`learn ${learned ? '' : 'fresh'}`} icon="rules" title={t('menu.learn.title')} hint={t('menu.learn.short')} onClick={nav(() => setMode('pick-learn'))} />
          <InstallButton />
        </nav>
      </div>
    );
  } else if (mode === 'pick-learn') {
    body = (
      <div className="screen pick">
        <h2 className="title-sm pick-head">{t('menu.learn.title')}</h2>
        <section className="menu-card">
          <p className="learn-lead">{t('learn.lead')}</p>
          <button className="btn primary big" onClick={nav(startLearn)}>
            {t('learn.start')}
          </button>
          <button className="btn" onClick={() => setRules(true)}>
            {t('learn.rules')}
          </button>
        </section>
      </div>
    );
  } else if (mode === 'pick-bot') {
    body = (
      <div className="screen pick">
        <h2 className="title-sm pick-head">{t('menu.bot.title')}</h2>
        <section className="menu-card">
          <div className="level-pick seg" role="radiogroup" aria-label={t('menu.difficulty')}>
            <i className="seg-thumb" style={{ ['--i' as string]: BOT_LEVELS.indexOf(botLevel) }} aria-hidden />
            {BOT_LEVELS.map((l, i) => (
              <button
                key={l}
                role="radio"
                aria-checked={botLevel === l}
                className={`btn small ${botLevel === l ? 'on' : 'ghost'}`}
                onClick={() => {
                  sfx.select();
                  haptic.tap();
                  setBotLevel(l);
                }}
              >
                <span>{botInfo(l).label}</span>
                {/* one, two, three axes: the strength at a glance */}
                <span className="level-axes" aria-hidden>
                  {Array.from({ length: i + 1 }, (_, k) => (
                    <Icon key={k} name="axe" />
                  ))}
                </span>
              </button>
            ))}
          </div>
          <p className="level-hint">
            <Morph k={botLevel}>{botInfo(botLevel).hint}</Morph>
          </p>
          <VariantPick value={variant} onPick={pickVariant} />
          <button className="btn primary big" onClick={nav(startBot)}>
            {t('menu.bot.play')}
          </button>
        </section>
      </div>
    );
  } else if (mode === 'pick-local') {
    body = (
      <div className="screen pick">
        <h2 className="title-sm pick-head">{t('menu.local.title')}</h2>
        <section className="menu-card">
          <label>
            {t('menu.local.second')} <input value={name2} maxLength={18} placeholder={t('player.2')} onChange={(e) => setName2(e.target.value)} />
          </label>
          <VariantPick value={variant} onPick={pickVariant} />
          <button className="btn primary big" onClick={nav(startLocal)}>
            {t('menu.local.play')}
          </button>
        </section>
      </div>
    );
  } else if (mode === 'pick-net') {
    body = (
      <div className="screen pick">
        <h2 className="title-sm pick-head">{t('menu.net.title')}</h2>
        <section className="menu-card">
          <VariantPick value={variant} onPick={pickVariant} />
          <button className="btn primary big" onClick={nav(startHost)}>
            {t('menu.net.host')}
          </button>
          <div className="or">{t('menu.or')}</div>
          <div className="join-row">
            <input
              className="code-input"
              placeholder={t('menu.codePlaceholder')}
              value={joinCode}
              inputMode="numeric"
              autoComplete="off"
              maxLength={8}
              onChange={(e) => setJoinCode(normalizeCode(e.target.value).slice(0, CODE_LEN))}
              onKeyDown={(e) => e.key === 'Enter' && startJoin()}
            />
            <button className="btn" onClick={nav(() => startJoin())} disabled={normalizeCode(joinCode).length < CODE_LEN}>
              {t('menu.join')}
            </button>
            <button className="btn ghost scan-btn" onClick={() => setScan(true)} aria-label={t('menu.scan')} title={t('menu.scan')}>
              <Icon name="qr" />
            </button>
          </div>
        </section>
      </div>
    );
  } else if (mode === 'saga') {
    // the open foe's card in the Saga is the intro: "До бою" starts the fight right away
    body = (
      <Campaign
        chapter={sagaChapter}
        onFight={nav(fightFoe)}
        onRead={nav((ids: SceneId[], n: number) => {
          const back = () => {
            backToSaga();
            setSagaChapter(n);
          };
          play(ids, t('story.end'), back, back);
        })}
      />
    );
  } else if (mode === 'story' && tale) {
    const own = name1.trim();
    body = (
      <StoryScene
        key={tale.ids.join()}
        ids={tale.ids}
        story={tale.story}
        name={own}
        endLabel={tale.end}
        onSeen={markSeen}
        onDone={nav(tale.then)}
      />
    );
  } else if (mode === 'intro' && foe) {
    body = <FoeIntro key={foe.id} foe={foe} kicker={foeKicker(foe)} reward={foeRewardLine(foe)} onFight={nav(() => fightFoe(foe))} onBack={nav(backToSaga)} />;
  } else if (!game) {
    const url = `${location.origin}${location.pathname}?join=${code}`;
    body = (
      <div className="screen lobby">
        {mode === 'host' ? (
          code ? (
            <>
              <h2>{t('lobby.ready')}</h2>
              <div className="lobby-share">
                <QrCode text={url} />
                <div className="lobby-code">
                  <div className="big-code">{code}</div>
                  <p className="muted">{t('lobby.instructions')}</p>
                  <div className="share-btns">
                    <button
                      className="btn small"
                      onClick={() => {
                        void navigator.clipboard?.writeText(url);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1800);
                      }}
                    >
                      {copied ? t('lobby.copied') : t('lobby.copy')}
                    </button>
                    {'share' in navigator && (
                      <button
                        className="btn small"
                        onClick={() =>
                          void navigator
                            .share({
                              title: 'Runefall',
                              text: t('lobby.shareText'),
                              url,
                            })
                            .catch(() => undefined)
                        }
                      >
                        {t('lobby.send')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <p className="waiting">{t('lobby.waiting')}</p>
            </>
          ) : (
            <p className="waiting">{net || t('net.opening')}</p>
          )
        ) : (
          !error && <p className="waiting">{net || t('lobby.waitHost')}</p>
        )}
        {error && <p className="error">{error}</p>}
      </div>
    );
  } else if (game.phase === 'draft') {
    const draftSeat: Seat | null = local ? (game.players[0].draftDone ? 1 : 0) : game.players[seat].draftDone ? null : seat;
    body = <Draft state={game} seat={draftSeat} local={local} ownCoin={mode !== 'guest'} onDone={(s, powers) => dispatch({ type: 'draft', by: s, powers })} onSkipCoach={coaching ? () => endCoaching(null) : undefined} />;
  } else if (game.phase === 'over') {
    const rematch = () => dispatch({ type: 'rematch', by: seat });
    if (mode === 'campaign' && foe) {
      const after = sagaResult?.after ?? loadProgress();
      const won = sagaResult ? sagaResult.won : game.winner === 0;
      /** What the win brought on in the story, up to `next`; then on to wherever the button leads. */
      const told = (next?: Foe) => (won ? scenesAfter(foe, after, loadStory(), next) : []);
      const end = campaignEnd({ foe, won, outcome: sagaResult, progress: after, daily: loadDaily(), story: told().length > 0 });
      const { main } = end;
      const onMain = () => {
        if (main.to === 'foe') play(told(main.foe), t('story.next'), () => showIntro(main.foe));
        else if (main.to === 'trial') showIntro(currentTrial(loadProgress()));
        else if (main.to === 'saga') play(told(), t('story.next'), backToSaga);
        else rematch();
      };
      body = (
        <GameOver
          state={game}
          bottom={seat}
          local={false}
          onRematch={onMain}
          rematchLabel={end.mainLabel}
          rematchMain={main.to !== 'rematch'}
          onMenu={leave}
          onSaga={end.sagaLabel === null ? undefined : () => play(told(), t('story.next'), backToSaga)}
          sagaLabel={end.sagaLabel ?? undefined}
          note={end.note}
          quote={foe.kind === 'saga' && game.winner !== 'draw' ? (won ? foeText(foe).fall : foeText(foe).again) : undefined}
        />
      );
    } else body = <GameOver state={game} bottom={seat} local={local} onRematch={rematch} onMenu={leave} />;
  } else {
    const coin = {
      pickSide,
      note: coaching ? t('learn.coin') : undefined,
      onToss: (up: CoinSide) => {
        tossed.current = true;
        coinUp.current = up;
      },
      onDone: mode === 'guest' ? undefined : () => dispatch({ type: 'coinDone', by: 0 }),
    };
    body = (
      <ErrorBoundary fallback={game.phase === 'coin' && <PlainCoin state={game} {...coin} />}>
        <Board
          key={table.current.n}
          state={game}
          coin={{ ...coin, up: coinUp.current }}
          bottom={seat}
          canAct={canAct}
          dispatch={dispatch}
          local={local}
          netNote={net || error}
          foeLooks={mode === 'host' || mode === 'guest' ? foeLooks : null}
          emotes={mode === 'host' || mode === 'guest' ? { send: sendEmote, incoming: emoteIn } : undefined}
          coach={coaching === 'on' ? { onDone: () => endCoaching('done'), onSkip: () => endCoaching(null) } : undefined}
          bot={mode === 'learn' ? { seat: BOT_SEAT, profile: BOT_PROFILES.easy } : mode === 'bot' ? { seat: BOT_SEAT, profile: BOT_PROFILES[botLevel] } : mode === 'campaign' && foe ? { seat: BOT_SEAT, profile: foe.profile } : undefined}
        />
      </ErrorBoundary>
    );
  }

  return (
    <>
      <div className="backdrop" />
      {/* an extra, never a blocker: if WebGL or the chunk fails, the painted backdrop stays */}
      {!game && (
        <ErrorBoundary quiet>
          <Suspense fallback={null}>
            <HeroBackdrop shot={mode === 'pick-bot' || mode === 'pick-learn' ? 'bot' : mode === 'pick-local' ? 'local' : mode === 'pick-net' || mode === 'host' || mode === 'guest' ? 'net' : mode === 'menu' ? 'menu' : 'saga'} />
          </Suspense>
        </ErrorBoundary>
      )}
      <Stage screen={screen}>
        {/* a failed screen (e.g. the 3D chunk gone after a deploy) shows a reload button, not a blank page */}
        <ErrorBoundary key={mode}>
          <Suspense fallback={<p className="waiting">{t('common.loading')}</p>}>{body}</Suspense>
        </ErrorBoundary>
        {/* the board shows it by itself; the draft and the end screen need to hear it too */}
        {net && game && (game.phase === 'draft' || game.phase === 'over') && (
          <div className="net-note over-screen" role="status">
            {net}
          </div>
        )}
        {toolbar}
        {rules && <Rules onClose={() => setRules(false)} />}
        {progress && <Progress onClose={() => setProgress(false)} />}
        {/* notices wait while a round plays back, so they never give its outcome away, and while a story is told */}
        <AchievementToasts hold={phase === 'resolve' || mode === 'story'} />
        <ImportFromLink />
        <PurchaseReturn onLooks={() => setSettings(true)} />
        {settings && (
          <Settings
            onClose={() => setSettings(false)}
            onRules={() => {
              setSettings(false);
              setRules(true);
            }}
            onLearn={
              game || mode === 'host' || mode === 'guest'
                ? undefined
                : () => {
                    setSettings(false);
                    setMode('pick-learn');
                  }
            }
            onAccount={
              ACCOUNTS && mode === 'menu'
                ? () => {
                    setSettings(false);
                    setAccount(true);
                  }
                : undefined
            }
            onAbout={() => {
              setSettings(false);
              setAbout(true);
            }}
            onProgress={() => {
              setSettings(false);
              setProgress(true);
            }}
            onLeave={
              // outside a game the back button does this
              !game
                ? undefined
                : () =>
                    confirmLeave(() => {
                      setSettings(false);
                      leave();
                    })
            }
          />
        )}
        {account && <Account onClose={() => setAccount(false)} />}
        {about && <About inGame={!!game} onClose={() => setAbout(false)} />}
        {exitAsk && <ConfirmExit onStay={() => setExitAsk(false)} />}
        {coaching === 'done' && (
          <LearnDone
            onPlay={() => setCoaching(null)}
            onMenu={leave}
            onRules={() => {
              setCoaching(null);
              setRules(true);
            }}
          />
        )}
        {ask && (
          <ConfirmLeave
            warning={leaveNow()?.note ?? t('confirm.default')}
            onYes={() => {
              const f = ask;
              setAsk(null);
              f();
            }}
            onNo={() => setAsk(null)}
          />
        )}
        <PadBar />
        {scan && (
          <Scanner
            onClose={() => setScan(false)}
            onCode={(c) => {
              setScan(false);
              setJoinCode(c);
              sfx.select();
              startJoin(c);
            }}
          />
        )}
      </Stage>
    </>
  );
}
