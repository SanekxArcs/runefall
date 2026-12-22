import { useEffect, useId, useMemo, useState } from 'react';
import '../cosmetics.css';
import { DICE_SKINS, DiceSkinId } from '../three/diceSkins';
import { COSMETICS, Cosmetic, CosmeticKind, isUnlocked, listed } from './cosmetics';
import { Icon, LockIcon } from './icons';
import { Modal } from './Modal';
import {
  SPEEDS,
  getBattleSpeed,
  getBowl,
  getDice,
  getHaptics,
  getShowEmotes,
  getShowTally,
  getShowTray,
  getTable,
  onBattleSpeed,
  onBowl,
  onDice,
  onHaptics,
  onShowEmotes,
  onShowTally,
  onShowTray,
  onTable,
  setBattleSpeed,
  setBowl,
  setDice,
  setHaptics,
  setShowEmotes,
  setShowTally,
  setShowTray,
  setTable,
} from './prefs';
import { canVibrate, haptic } from './haptics';
import { SpeechIcon } from './icons';
import { getSound, onSound, setSound, sfx } from './sound';
import { t } from '../i18n/react';
import { InstallButton } from './Progress';
import { PackOffer, PurchaseBox, usePurchases } from './Shop';

/** A grid of looks of one kind: open ones pick on tap, locked ones show how to earn them. */
function LookPicker({ kind, label, value, onPick }: { kind: CosmeticKind; label: string; value: string; onPick: (id: string) => void }) {
  // unlocks change between games or with a purchase, so reading them once per opening is enough
  const bought = usePurchases();
  const items = useMemo(() => COSMETICS.filter((c) => c.kind === kind && listed(c)).map((c) => ({ c, open: isUnlocked(c.id) })), [kind, bought]);
  const [hint, setHint] = useState('');
  const pick = (c: Cosmetic, open: boolean) => {
    if (!open) {
      setHint(`${c.name}: ${c.source}`);
      return;
    }
    setHint('');
    if (c.id === value) return;
    sfx.select();
    onPick(c.id);
  };
  return (
    <>
      <div className="tables looks" role="radiogroup" aria-label={label}>
        {items.map(({ c, open }) => (
          <button
            key={c.id}
            role="radio"
            aria-checked={value === c.id}
            aria-disabled={!open}
            aria-label={open ? c.name : t('set.locked', { name: c.name, src: c.source })}
            className={`table-pick look ${value === c.id ? 'on' : ''} ${open ? '' : 'locked'}`}
            onClick={() => pick(c, open)}
          >
            {kind === 'dice' ? (
              <i className="die-swatch" style={{ background: c.swatch, color: DICE_SKINS[c.id as DiceSkinId]?.ink }}>
                {open && <Icon name="axe" />}
              </i>
            ) : (
              <i className={kind === 'bowl' ? 'bowl-swatch' : undefined} style={{ background: c.swatch }} />
            )}
            {!open && <LockIcon className="look-lock" />}
            <span className="look-name">{c.name}</span>
            {!open && <span className="look-src">{c.source}</span>}
          </button>
        ))}
      </div>
      <p className="muted small look-hint" aria-live="polite">
        {hint}
      </p>
    </>
  );
}

const openCount = (kind: CosmeticKind) => {
  // looks that are only sold do not count against someone who earns the rest
  const all = COSMETICS.filter((c) => c.kind === kind && (c.pack !== 'support' || isUnlocked(c.id)));
  return `${all.filter((c) => isUnlocked(c.id)).length}/${all.length}`;
};

export function Settings({
  onClose,
  onLeave,
  onRules,
  onProgress,
  onLearn,
  onAbout,
}: {
  onClose: () => void;
  onLeave?: () => void;
  onRules: () => void;
  onProgress: () => void;
  /** Opens the training; only outside a game. */
  onLearn?: () => void;
  onAbout: () => void;
}) {
  const [snd, setSnd] = useState(getSound());
  const [table, setT] = useState(getTable());
  useEffect(() => onSound(() => setSnd(getSound())), []);
  useEffect(() => onTable(setT), []);
  const [dice, setD] = useState(getDice());
  useEffect(() => onDice(setD), []);
  const [bowl, setB] = useState(getBowl());
  useEffect(() => onBowl(setB), []);
  const bought = usePurchases();
  const counts = useMemo(() => ({ table: openCount('table'), dice: openCount('dice'), bowl: openCount('bowl') }), [bought]);
  const [speed, setSpeed] = useState(getBattleSpeed());
  useEffect(() => onBattleSpeed(setSpeed), []);
  const [showEmotes, setSE] = useState(getShowEmotes());
  useEffect(() => onShowEmotes(setSE), []);
  const [showTally, setST] = useState(getShowTally());
  useEffect(() => onShowTally(setST), []);
  const [showTray, setTray] = useState(getShowTray());
  useEffect(() => onShowTray(setTray), []);
  const [vibe, setV] = useState(getHaptics());
  useEffect(() => onHaptics(setV), []);
  const titleId = useId();

  return (
    <Modal onClose={onClose} labelledBy={titleId} cardClassName="modal-card settings">
      <button className="close" onClick={onClose} aria-label={t('common.close')}>
        ×
      </button>
      <h2 id={titleId}>{t('set.title')}</h2>

      <div className="set-links">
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

      <section>
        <h4>
          {t('set.table')} <span className="look-count">{counts.table}</span>
        </h4>
        <LookPicker kind="table" label={t('set.table')} value={table} onPick={(id) => setTable(id as typeof table)} />
        <PackOffer pack="tables" />
      </section>

      <section>
        <h4>
          {t('set.dice')} <span className="look-count">{counts.dice}</span>
        </h4>
        <LookPicker kind="dice" label={t('set.dice')} value={dice} onPick={(id) => setDice(id as typeof dice)} />
        <PackOffer pack="dice" />
      </section>

      <section>
        <h4>
          {t('set.bowl')} <span className="look-count">{counts.bowl}</span>
        </h4>
        <LookPicker kind="bowl" label={t('set.bowl')} value={bowl} onPick={(id) => setBowl(id as typeof bowl)} />
        <PackOffer pack="bowls" />
        <p className="muted small">{t('set.looksNote')}</p>
      </section>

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
