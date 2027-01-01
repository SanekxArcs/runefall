import { useEffect, useRef, useState } from 'react';
import { POWERS } from '../engine/data';
import { type Foe, loadProgress } from '../engine/campaign';
import { quote } from '../i18n';
import { t, tx } from '../i18n/react';
import { foeText, powerName } from '../i18n/game';
import { usePadHandler } from './gamepad';
import { sfx } from './sound';
import { knownName, loadStory } from './story';
import { useSettle } from './taps';
import '../campaign.css';

/**
 * The foe steps up before a campaign, trial or daily fight: who they are, what they say, their
 * runes and health, and what beating them brings. "Fight" starts the game (and the rune draft).
 */
export function FoeIntro({
  foe,
  kicker,
  reward,
  onFight,
  onBack,
}: {
  foe: Foe;
  /** Small line above the name, e.g. "Chapter 1 · 4/27" or "Daily Trial · fight 2/3". */
  kicker: string;
  /** What a win brings, already worded (e.g. "Reward: Frozen lake" or "Win: streak 3"). */
  reward?: string;
  onFight: () => void;
  /** Gamepad B; on screen the top-left back button does it. */
  onBack: () => void;
}) {
  const fight = useRef<HTMLButtonElement>(null);
  useSettle();
  const ft = foeText(foe);
  const [{ name, words }] = useState(() => {
    const p = loadProgress();
    // a saga foe remembers a beaten player until the first win
    const back = foe.kind === 'saga' && !p.wins[foe.id] && (loadStory().lost[foe.id] ?? 0) > 0;
    return { name: knownName(foe, p), words: (back && ft.again) || ft.taunt };
  });
  useEffect(() => fight.current?.focus({ preventScroll: true }), []);
  usePadHandler(
    (b) => {
      if (b !== 'b') return false;
      onBack();
      return true;
    },
    [onBack],
  );
  return (
    <div className="screen foe-intro">
      <section className="menu-card intro-card" aria-labelledby="intro-name" data-vt-hero>
        <div className="intro-kicker">{kicker}</div>
        <h1 id="intro-name" className="intro-name">
          {name}
        </h1>
        <div className="saga-title">{ft.title}</div>
        <blockquote className="intro-taunt">{quote(words)}</blockquote>
        {!foe.mirror && (
          <ul className="intro-runes" aria-label={t('intro.runesAria')}>
            {foe.runes.map((r) => (
              <li key={r}>
                <span className="saga-rune big" style={{ ['--hue' as string]: POWERS[r].hue }} aria-hidden>
                  {POWERS[r].rune}
                </span>
                <b>{powerName(r)}</b>
              </li>
            ))}
          </ul>
        )}
        <div className="intro-hp">
          <span>{tx('intro.you', { hp: <b>{foe.hp[0]} ♥</b> })}</span>
          <span className="intro-vs">{t('common.vs')}</span>
          <span>
            {name.split(' ')[0]} <b>{foe.hp[1]} ♥</b>
          </span>
        </div>
        {ft.note && <p className={`intro-note ${foe.kind === 'saga' ? 'edge' : ''}`}>{ft.note}</p>}
        {reward && <p className="intro-reward">{reward}</p>}
        <div className="intro-btns">
          <button
            ref={fight}
            className="btn primary big"
            onClick={() => {
              sfx.power();
              onFight();
            }}
          >
            {t('saga.fight')}
          </button>
        </div>
      </section>
    </div>
  );
}
