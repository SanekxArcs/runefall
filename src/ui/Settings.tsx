import { Fragment, type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import '../cosmetics.css';
import { DICE_SKINS, DiceSkinId } from '../three/diceSkins';
import { COSMETICS, Cosmetic, CosmeticKind, isUnlocked, listed } from './cosmetics';
import { Icon, LockIcon } from './icons';
import { Modal } from './Modal';
import {
  GFX,
  SPEEDS,
  getBattleSpeed,
  getBowl,
  getCoin,
  getDice,
  getGem,
  getGfx,
  getHaptics,
  getShowBattery,
  getShowEmotes,
  getShowTally,
  getShowTray,
  getStone,
  getTable,
  onBattleSpeed,
  onBowl,
  onCoin,
  onDice,
  onGem,
  onGfx,
  onHaptics,
  onShowBattery,
  onShowEmotes,
  onShowTally,
  onShowTray,
  onStone,
  onTable,
  setBattleSpeed,
  setBowl,
  setCoin,
  setDice,
  setGem,
  setGfx,
  setHaptics,
  setShowBattery,
  setShowEmotes,
  setShowTally,
  setShowTray,
  setStone,
  setTable,
} from './prefs';
import { canReadBattery } from './Battery';
import { canVibrate, haptic } from './haptics';
import { BatteryIcon, SpeechIcon } from './icons';
import { getSound, onSound, setSound, sfx } from './sound';
import { LANGS, LANG_NAMES, type Lang, setLang } from '../i18n';
import { t, useLang } from '../i18n/react';
import { InstallButton } from './Progress';
import { PackOffer, PurchaseBox, usePurchases } from './Shop';
import type { PackId } from './purchases';

/** A small preview of a look; `plain` leaves the glyph off a die. */
function Swatch({ look, plain }: { look: Cosmetic; plain?: boolean }) {
  if (look.kind === 'dice')
    return (
      <i className="die-swatch" style={{ background: look.swatch, color: DICE_SKINS[look.id as DiceSkinId]?.ink }}>
        {!plain && <Icon name="axe" />}
      </i>
    );
  // coins and stones are drawn with their own outline, so their box has none
  const cls = look.kind === 'table' ? undefined : look.kind === 'bowl' ? 'bowl-swatch' : 'drawn-swatch';
  return <i className={cls} style={{ background: look.swatch }} />;
}

/** A grid of looks of one kind: open ones pick on tap, locked ones show how to earn them. */
function LookPicker({ kind, label, value, onPick }: { kind: CosmeticKind; label: string; value: string; onPick: (id: string) => void }) {
  // unlocks change between games or with a purchase, so reading them once per opening is enough
  const bought = usePurchases();
  const items = useMemo(() => COSMETICS.filter((c) => c.kind === kind && listed(c)).map((c) => ({ c, open: isUnlocked(c.id) })), [kind, bought]);
  /** The locked look just tapped: it is shown larger under its row, with the way to earn it. */
  const [asked, setAsked] = useState('');
  const answer = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    answer.current?.scrollIntoView({ block: 'nearest' });
  }, [asked]);
  const pick = (c: Cosmetic, open: boolean) => {
    if (!open) {
      setAsked(asked === c.id ? '' : c.id);
      return;
    }
    setAsked('');
    if (c.id === value) return;
    sfx.select();
    onPick(c.id);
  };
  return (
    <>
      <div className="tables looks" role="radiogroup" aria-label={label}>
        {items.map(({ c, open }) => (
          <Fragment key={c.id}>
            <button
              role="radio"
              aria-checked={value === c.id}
              aria-disabled={!open}
              aria-label={open ? c.name : t('set.locked', { name: c.name, src: c.source })}
              className={`table-pick look ${value === c.id ? 'on' : ''} ${open ? '' : 'locked'} ${asked === c.id ? 'asked' : ''}`}
              onClick={() => pick(c, open)}
            >
              <Swatch look={c} plain={!open} />
              {!open && <LockIcon className="look-lock" />}
              <span className="look-name">{c.name}</span>
            </button>
            {asked === c.id && (
              <span className="look-ask" ref={answer}>
                <Swatch look={c} plain />
                <span>
                  <b>{c.name}</b>
                  {c.source}
                </span>
              </span>
            )}
          </Fragment>
        ))}
      </div>
      {/* the same for screen readers: a region that is there before its text */}
      <p className="sr-only" aria-live="polite">
        {asked && t('set.locked', { name: COSMETICS.find((c) => c.id === asked)!.name, src: COSMETICS.find((c) => c.id === asked)!.source })}
      </p>
    </>
  );
}

const openCount = (kind: CosmeticKind) => {
  // looks that are only sold do not count against someone who earns the rest
  const all = COSMETICS.filter((c) => c.kind === kind && (c.pack !== 'support' || isUnlocked(c.id)));
  return `${all.filter((c) => isUnlocked(c.id)).length}/${all.length}`;
};

type Pref = { get: () => string; set: (v: never) => void; on: (f: () => void) => () => void };
/** The kinds of looks in the order of the tabs. */
const KINDS: { kind: CosmeticKind; label: 'set.table' | 'set.dice' | 'set.bowl' | 'set.coin' | 'set.gem' | 'set.stone'; pack: PackId; pref: Pref }[] = [
  { kind: 'table', label: 'set.table', pack: 'tables', pref: { get: getTable, set: setTable, on: onTable } },
  { kind: 'dice', label: 'set.dice', pack: 'dice', pref: { get: getDice, set: setDice, on: onDice } },
  { kind: 'bowl', label: 'set.bowl', pack: 'bowls', pref: { get: getBowl, set: setBowl, on: onBowl } },
  { kind: 'gem', label: 'set.gem', pack: 'gems', pref: { get: getGem, set: setGem, on: onGem } },
  { kind: 'stone', label: 'set.stone', pack: 'stones', pref: { get: getStone, set: setStone, on: onStone } },
  { kind: 'coin', label: 'set.coin', pack: 'coins', pref: { get: getCoin, set: setCoin, on: onCoin } },
];
/** The tab stays where it was between openings of the settings. */
let lastTab = 0;

/** Six kinds of looks, one at a time: every tab shows what is worn now and how many are open. */
function Looks() {
  const id = useId();
  const bought = usePurchases();
  const [tab, setTab] = useState(lastTab);
  const [worn, setWorn] = useState(() => KINDS.map((k) => k.pref.get()));
  useEffect(() => {
    const off = KINDS.map((k) => k.pref.on(() => setWorn(KINDS.map((x) => x.pref.get()))));
    return () => off.forEach((f) => f());
  }, []);
  const counts = useMemo(() => KINDS.map((k) => openCount(k.kind)), [bought]);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const go = (i: number) => {
    lastTab = i;
    setTab(i);
  };
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 3, ArrowUp: -3 }[e.key];
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? KINDS.length - 1 : step ? (tab + step + KINDS.length) % KINDS.length : -1;
    if (to < 0) return;
    e.preventDefault();
    go(to);
    tabs.current[to]?.focus();
  };
  const { kind, label, pack, pref } = KINDS[tab];
  return (
    <section>
      <h4>{t('set.looks')}</h4>
      <div className="look-tabs" role="tablist" aria-label={t('set.looks')} onKeyDown={onKey}>
        {KINDS.map((k, i) => (
          <button
            key={k.kind}
            ref={(el) => (tabs.current[i] = el)}
            id={`${id}-t${i}`}
            role="tab"
            aria-selected={i === tab}
            aria-controls={`${id}-p`}
            tabIndex={i === tab ? 0 : -1}
            className={`look-tab ${i === tab ? 'on' : ''}`}
            onClick={() => {
              if (i !== tab) sfx.select();
              go(i);
            }}
          >
            <Swatch look={COSMETICS.find((c) => c.id === worn[i])!} />
            <span>{t(k.label)}</span>
            <span className="look-count">{counts[i]}</span>
          </button>
        ))}
      </div>
      <div className="look-panel" id={`${id}-p`} role="tabpanel" aria-labelledby={`${id}-t${tab}`}>
        <LookPicker key={kind} kind={kind} label={t(label)} value={worn[tab]} onPick={(v) => pref.set(v as never)} />
        <PackOffer key={`offer-${pack}`} pack={pack} />
      </div>
      <p className="muted small">{t('set.looksNote')}</p>
    </section>
  );
}

/** The languages, each by its own name, so anyone finds theirs whatever is on the screen. */
function LangPicker() {
  const lang = useLang();
  const [failed, setFailed] = useState(false);
  const pick = (l: Lang) => {
    if (l === lang) return;
    sfx.select();
    setFailed(false);
    setLang(l).catch(() => setFailed(true));
  };
  return (
    <section>
      <h4>{t('set.lang')}</h4>
      <div className="speed-pick lang-pick" role="radiogroup" aria-label={t('set.lang')}>
        {LANGS.map((l) => (
          <button key={l} lang={l} role="radio" aria-checked={lang === l} className={`table-pick speed ${lang === l ? 'on' : ''}`} onClick={() => pick(l)}>
            <b>{LANG_NAMES[l]}</b>
          </button>
        ))}
      </div>
      {failed && (
        <p className="muted small" role="alert">
          {t('set.langFail')}
        </p>
      )}
    </section>
  );
}

/** How much the device draws: for a strong one, for one that stutters, for a long way from a socket. */
function GfxPicker() {
  const [gfx, setG] = useState(getGfx);
  useEffect(() => onGfx(setG), []);
  return (
    <section>
      <h4>{t('set.gfx')}</h4>
      <div className="speed-pick lang-pick" role="radiogroup" aria-label={t('set.gfx')}>
        {GFX.map((g) => (
          <button
            key={g}
            role="radio"
            aria-checked={gfx === g}
            className={`table-pick speed ${gfx === g ? 'on' : ''}`}
            onClick={() => {
              sfx.select();
              setGfx(g);
            }}
          >
            <b>{t(`set.gfx.${g}`)}</b>
          </button>
        ))}
      </div>
      <p className="muted small" aria-live="polite">
        {t(`set.gfxNote.${gfx}`)}
      </p>
    </section>
  );
}

export function Settings({
  onClose,
  onLeave,
  onRules,
  onProgress,
  onLearn,
  onAbout,
  onAccount,
}: {
  onClose: () => void;
  onLeave?: () => void;
  onRules: () => void;
  onProgress: () => void;
  /** Opens the training; only outside a game. */
  onLearn?: () => void;
  onAbout: () => void;
  /** Opens the account window; only in the main menu, where synced progress may be taken over. */
  onAccount?: () => void;
}) {
  const [snd, setSnd] = useState(getSound());
  useEffect(() => onSound(() => setSnd(getSound())), []);
  const [speed, setSpeed] = useState(getBattleSpeed());
  useEffect(() => onBattleSpeed(setSpeed), []);
  const [showEmotes, setSE] = useState(getShowEmotes());
  useEffect(() => onShowEmotes(setSE), []);
  const [showTally, setST] = useState(getShowTally());
  useEffect(() => onShowTally(setST), []);
  const [showTray, setTray] = useState(getShowTray());
  useEffect(() => onShowTray(setTray), []);
  const [battery, setBattery] = useState(getShowBattery);
  useEffect(() => {
    const read = () => setBattery(getShowBattery());
    const off = [onShowBattery(read), onGfx(read)];
    return () => off.forEach((f) => f());
  }, []);
  const [vibe, setV] = useState(getHaptics());
  useEffect(() => onHaptics(setV), []);
  const titleId = useId();

  return (
    <Modal onClose={onClose} labelledBy={titleId} cardClassName="modal-card settings">
      <div className="settings-head">
        <h2 id={titleId}>{t('set.title')}</h2>
        <button className="close" onClick={onClose} aria-label={t('common.close')}>
          ×
        </button>
      </div>

      <div className="set-links">
        {onAccount && (
          <button className="btn ghost" onClick={onAccount}>
            {t('acc.title')}
          </button>
        )}
        {onLearn && (
          <button className="btn ghost" onClick={onLearn}>
            {t('menu.learn.title')}
          </button>
        )}
        <button className="btn ghost" onClick={onRules}>
          {t('menu.rules')}
        </button>
        <button className="btn ghost" onClick={onProgress}>
          {t('menu.progress')}
        </button>
        <button className="btn ghost" onClick={onAbout}>
          {t('about.title')}
        </button>
        <InstallButton />
      </div>

      <LangPicker />

      <section>
        <h4>{t('set.sound')}</h4>
        <div className={`set-row ${snd.sfx ? 'on' : ''}`}>
          <button className={`toggle ${snd.sfx ? 'on' : ''}`} onClick={() => setSound(snd.sfx ? { sfx: false } : { sfx: true, sfxVol: snd.sfxVol || 0.8 })} aria-pressed={snd.sfx}>
            <Icon name={snd.sfx ? 'speaker' : 'speakerOff'} />
            {t('set.sfx')}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={snd.sfx ? snd.sfxVol : 0}
            aria-label={t('set.sfxVol')}
            onChange={(e) => {
              // one decision per channel: moving the slider turns it on, 0 turns it off
              const v = Number(e.target.value);
              setSound({ sfxVol: v, sfx: v > 0 });
            }}
            onPointerUp={() => sfx.select()}
          />
        </div>
        <div className={`set-row ${snd.music ? 'on' : ''}`}>
          <button className={`toggle ${snd.music ? 'on' : ''}`} onClick={() => setSound(snd.music ? { music: false } : { music: true, musicVol: snd.musicVol || 0.6 })} aria-pressed={snd.music}>
            <Icon name="music" />
            {t('set.music')}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={snd.music ? snd.musicVol : 0}
            aria-label={t('set.musicVol')}
            onChange={(e) => {
              const v = Number(e.target.value);
              setSound({ musicVol: v, music: v > 0 });
            }}
          />
        </div>
      </section>

      <Looks />

      <PackOffer pack="all" />
      <PackOffer pack="support" />

      <PurchaseBox />

      <section>
        <h4>{t('set.speed')}</h4>
        <div className="speed-pick" role="radiogroup" aria-label={t('set.speed')}>
          {SPEEDS.map((v) => (
            <button
              key={v}
              role="radio"
              aria-checked={speed === v}
              className={`table-pick speed ${speed === v ? 'on' : ''}`}
              onClick={() => {
                sfx.select();
                setBattleSpeed(v);
              }}
            >
              <b>{v}x</b>
            </button>
          ))}
        </div>
        <p className="muted small">{t('set.speedNote')}</p>
      </section>

      <GfxPicker />

      <section>
        <h4>{t('set.other')}</h4>
        <div className="set-toggles">
          <button
            className={`toggle ${showEmotes ? 'on' : ''}`}
            aria-pressed={showEmotes}
            onClick={() => {
              sfx.select();
              setShowEmotes(!showEmotes);
            }}
          >
            <SpeechIcon />
            {t('set.emotes')}
          </button>
          <button
            className={`toggle ${showTray ? 'on' : ''}`}
            aria-pressed={showTray}
            onClick={() => {
              sfx.select();
              setShowTray(!showTray);
            }}
          >
            <Icon name="dice" />
            {t('set.tray')}
          </button>
          <button
            className={`toggle ${showTally ? 'on' : ''}`}
            aria-pressed={showTally}
            onClick={() => {
              sfx.select();
              setShowTally(!showTally);
            }}
          >
            <Icon name="axe" />
            {t('set.tally')}
          </button>
          {canReadBattery() && (
            <button
              className={`toggle ${battery ? 'on' : ''}`}
              aria-pressed={battery}
              onClick={() => {
                sfx.select();
                setShowBattery(!battery);
              }}
            >
              <BatteryIcon />
              {t('set.battery')}
            </button>
          )}
          {canVibrate() && (
            <button
              className={`toggle ${vibe ? 'on' : ''}`}
              aria-pressed={vibe}
              onClick={() => {
                setHaptics(!vibe);
                // a little buzz when switching it on, so the player feels what it does
                if (!vibe) haptic.test();
              }}
            >
              <Icon name="dice" />
              {t('set.haptics')}
            </button>
          )}
        </div>
      </section>

      <div className="settings-foot">
        {onLeave && (
          <button className="btn ghost dark" onClick={onLeave}>
            <Icon name="exit" className="btn-ico" /> {t('set.leave')}
          </button>
        )}
        <button className="btn primary" onClick={onClose}>
          {t('common.done')}
        </button>
      </div>
    </Modal>
  );
}
