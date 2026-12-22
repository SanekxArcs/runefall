import { useRef } from 'react';
import { DICE } from '../engine/data';
import type { Die } from '../engine/engine';
import { t } from '../i18n';
import { FaceGlyph, LockIcon } from './icons';

/**
 * Your six dice as a row of big buttons in the action panel, in thumb reach: the dice in the bowl
 * can lie on top of each other, these never do. Tap one to keep or return it, or slide along the
 * row to take several at once. While the dice tumble their slots are blank, so the panel keeps
 * its height and the camera does not jump.
 */
export function DiceTray({
  dice,
  busy,
  open,
  cursor,
  onSet,
}: {
  dice: Die[];
  /** The throw is still rolling. */
  busy: boolean;
  /** Dice can be kept or returned now. */
  open: boolean;
  /** Die under the keyboard or gamepad cursor. */
  cursor: number | null;
  onSet: (i: number, on: boolean) => void;
}) {
  // a slide paints every die it crosses the way the first one went
  const paint = useRef<{ id: number; on: boolean; seen: Set<number> } | null>(null);
  const take = (i: number) => {
    const p = paint.current;
    if (!p || p.seen.has(i) || dice[i].kept) return;
    p.seen.add(i);
    if (dice[i].selected !== p.on) onSet(i, p.on);
  };
  const at = (e: React.PointerEvent) => {
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.tray-die');
    return el && e.currentTarget.contains(el) ? Number(el.dataset.i) : -1;
  };
  const end = (e: React.PointerEvent) => {
    if (paint.current?.id === e.pointerId) paint.current = null;
  };
  return (
    <div
      className={`dice-tray ${busy ? 'busy' : ''}`}
      role="group"
      aria-label={t('tray.aria')}
      onPointerDown={(e) => {
        if (!open || paint.current || (e.pointerType === 'mouse' && e.button !== 0)) return;
        const i = at(e);
        if (i < 0 || dice[i].kept) return;
        paint.current = { id: e.pointerId, on: !dice[i].selected, seen: new Set() };
        // capture on the row: the slide keeps reporting even past its edges
        e.currentTarget.setPointerCapture(e.pointerId);
        take(i);
      }}
      onPointerMove={(e) => {
        if (paint.current?.id !== e.pointerId) return;
        const i = at(e);
        if (i >= 0) take(i);
      }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      {dice.map((d, i) => {
        const hidden = busy && !d.kept;
        const face = d.face >= 0 ? DICE[i][d.face] : null;
        const name = face ? t(`face.${face.kind}`) + (face.gold ? `, ${t('tray.gold')}` : '') : '';
        return (
          <button
            key={i}
            type="button"
            data-i={i}
            className={`tray-die ${face?.gold && !hidden ? 'gold' : ''} ${d.kept ? 'kept' : d.selected ? 'sel' : ''} ${cursor === i ? 'cur' : ''}`}
            style={{ ['--i' as string]: i }}
            disabled={d.kept || !open}
            aria-pressed={d.kept || d.selected}
            aria-label={hidden ? t('dock.rolling') : name}
            // pointers are handled by the row; this is the keyboard and screen readers
            onClick={(e) => e.detail === 0 && onSet(i, !d.selected)}
          >
            {!hidden && face && (
              <span className="tray-face" key={d.rollId}>
                <FaceGlyph kind={face.kind} />
              </span>
            )}
            {d.kept && <LockIcon className="tray-lock" />}
          </button>
        );
      })}
    </div>
  );
}
