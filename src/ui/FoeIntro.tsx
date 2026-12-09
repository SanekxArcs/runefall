import { useEffect, useRef } from 'react';
import { POWERS } from '../engine/data';
import type { Foe } from '../engine/campaign';
import { t, tx } from '../i18n/react';
import { foeText, powerName } from '../i18n/game';
import { usePadHandler } from './gamepad';
import { sfx } from './sound';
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
  /** Small line above the name, e.g. "Saga · 4/13" or "Daily Trial · fight 2/3". */
  kicker: string;
  /** What a win brings, already worded (e.g. "Reward: Frozen lake" or "Win: streak 3"). */
  reward?: string;
  onFight: () => void;
  onBack: () => void;
}) {
  const fight = useRef<HTMLButtonElement>(null);
  const ft = foeText(foe);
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
          {ft.name}
        </h1>
        <div className="saga-title">{ft.title}</div>
        <blockquote className="intro-taunt">{t('intro.quote', { t: ft.taunt })}</blockquote>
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
        <div className="intro-hp">
          <span>{tx('intro.you', { hp: <b>{foe.hp[0]} ♥</b> })}</span>
          <span className="intro-vs">{t('common.vs')}</span>
          <span>
            {ft.name.split(' ')[0]} <b>{foe.hp[1]} ♥</b>
          </span>
        </div>
        {ft.note && <p className="intro-note">{ft.note}</p>}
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
          <button className="btn ghost" onClick={onBack}>
            {t('common.back')}
          </button>
        </div>
      </section>
    </div>
  );
}
