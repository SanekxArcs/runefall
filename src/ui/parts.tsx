import { POWERS, PowerId, isPreCombat } from '../engine/data';
import { tokensShort } from '../engine/engine';
import { TokenGlyph } from './icons';
import { t } from '../i18n';
import { powerLevel, powerName, powerText } from '../i18n/game';

interface CardProps {
  id: PowerId;
  selected?: boolean;
  level?: number | null;
  onPickLevel?: (lvl: 0 | 1 | 2) => void;
  onClick?: (e?: React.MouseEvent) => void;
  affordable?: number;
  compact?: boolean;
  dense?: boolean;
  /** Number shown in a check badge (draft order). */
  badge?: number;
  /** Faded: cannot be taken right now. */
  dim?: boolean;
}

/**
 * Power card: name, effect, priority, and the three cost tiers.
 * When clickable, the card's name is a real button stretched over the whole card (::after),
 * and the level buttons sit above it as siblings, so no button is nested inside another.
 * The click bubbles up to the card, so the name button needs no handler of its own.
 */
export function FavorCard(p: CardProps) {
  const def = POWERS[p.id];
  // tokens still missing for the cheapest level (picker only: `affordable` is the tokens held)
  const short = p.affordable !== undefined ? tokensShort(p.affordable, p.id, 0) : 0;
  const body = (
    <>
      <div className="card-head">
        <span className="card-rune" aria-hidden>
          {def.rune}
        </span>
        <h4>
          {p.onClick ? (
            <button type="button" className="card-main" aria-pressed={!!p.selected}>
              {powerName(p.id)}
            </button>
          ) : (
            powerName(p.id)
          )}
        </h4>
        {short > 0 && (
          <span className="card-short">
            {t('card.short', { n: short })}
            <TokenGlyph />
          </span>
        )}
      </div>
      <p className="card-text">{powerText(p.id)}</p>
      <div className="card-prio">
        <span>{t('card.priority', { n: def.priority })}</span>
        <small>{isPreCombat(p.id) ? t('card.pre') : t('card.post')}</small>
      </div>
    </>
  );
  return (
    <div
      className={`card ${p.selected ? 'selected' : ''} ${p.onClick ? 'clickable' : ''} ${p.compact ? 'compact' : ''} ${p.dense ? 'dense' : ''} ${p.dim ? 'dim' : ''} ${short > 0 ? 'short' : ''}`}
      style={{ ['--hue' as string]: def.hue }}
      onClick={p.onClick}
    >
      <span className="corner tl" />
      <span className="corner tr" />
      <span className="corner bl" />
      <span className="corner br" />
      {p.badge !== undefined && (
        <span className="card-badge" aria-hidden>
          {p.badge}
        </span>
      )}
      {body}
      <div className="card-levels">
        {def.costs.map((c, i) => {
          const lvl = i as 0 | 1 | 2;
          const too = p.affordable !== undefined && tokensShort(p.affordable, p.id, lvl) > 0;
          const Tag = p.onPickLevel ? 'button' : 'div';
          return (
            <Tag
              key={i}
              type={p.onPickLevel ? 'button' : undefined}
              className={`card-lvl ${p.level === i ? 'on' : ''} ${too ? 'too' : ''}`}
              onClick={
                p.onPickLevel
                  ? (e: React.MouseEvent) => {
                      e.stopPropagation();
                      p.onPickLevel!(lvl);
                    }
                  : undefined
              }
            >
              <span className="cost">
                {c}
                <TokenGlyph />
              </span>
              <span className="eff">{powerLevel(p.id, def.values[i])}</span>
            </Tag>
          );
        })}
      </div>
    </div>
  );
}
