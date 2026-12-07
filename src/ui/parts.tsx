import { POWERS, PowerId, isPreCombat } from '../engine/data';
import { TokenGlyph } from './icons';

interface CardProps {
  id: PowerId;
  selected?: boolean;
  level?: number | null;
  onPickLevel?: (lvl: 0 | 1 | 2) => void;
  onClick?: () => void;
  affordable?: number;
  compact?: boolean;
  dense?: boolean;
}

/** Power card: name, effect, priority, and the three cost tiers. */
export function FavorCard(p: CardProps) {
  const def = POWERS[p.id];
  return (
    <div
      className={`card ${p.selected ? 'selected' : ''} ${p.onClick ? 'clickable' : ''} ${p.compact ? 'compact' : ''} ${p.dense ? 'dense' : ''}`}
      style={{ ['--hue' as string]: def.hue }}
      onClick={p.onClick}
      tabIndex={p.onClick ? 0 : undefined}
      role={p.onClick ? 'button' : undefined}
      aria-pressed={p.onClick ? !!p.selected : undefined}
      onKeyDown={
        p.onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                p.onClick!();
              }
            }
          : undefined
      }
    >
      <span className="corner tl" />
      <span className="corner tr" />
      <span className="corner bl" />
      <span className="corner br" />
      <div className="card-head">
        <span className="card-rune">{def.rune}</span>
        <h4>{def.name}</h4>
      </div>
      <p className="card-text">{def.text}</p>
      <div className="card-prio">
        <span>Пріоритет: {def.priority}</span>
        <small>{isPreCombat(p.id) ? 'до бою' : 'після бою'}</small>
      </div>
      <div className="card-levels">
        {def.costs.map((c, i) => {
          const lvl = i as 0 | 1 | 2;
          const too = p.affordable !== undefined && c > p.affordable;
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
              <span className="eff">{def.level(def.values[i])}</span>
            </Tag>
          );
        })}
      </div>
    </div>
  );
}
