import { Hint, PadBtn, PadKind, useCurrentHints, usePad } from './gamepad';
import { t } from '../i18n';

const FACE: Record<PadKind, Partial<Record<PadBtn, string>>> = {
  xbox: { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', start: '☰', select: '⧉' },
  generic: { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', start: '☰', select: '⧉' },
  ps: { a: '✕', b: '○', x: '□', y: '△', lb: 'L1', rb: 'R1', start: '☰', select: '⧉' },
};
const ARROW: Partial<Record<PadBtn, string>> = { up: '▲', down: '▼', left: '◀', right: '▶' };

/** One controller button, drawn the way it looks on the pad in hand. */
export function PadGlyph({ b, kind }: { b: PadBtn | PadBtn[]; kind: PadKind }) {
  if (Array.isArray(b)) {
    // a pair of ordinary buttons (LB / RB) is drawn one by one, directions as one D-pad
    if (!b.some((k) => ARROW[k]))
      return (
        <>
          {b.map((k) => (
            <PadGlyph key={k} b={k} kind={kind} />
          ))}
        </>
      );
    const horiz = b.includes('left') || b.includes('right');
    const vert = b.includes('up') || b.includes('down');
    return (
      <span className={`pad-glyph dpad ${horiz && !vert ? 'h' : vert && !horiz ? 'v' : ''}`} aria-label={t('pad.dpad')}>
        <i />
      </span>
    );
  }
  if (ARROW[b])
    return (
      <span className="pad-glyph dpad-one" aria-label={b}>
        {ARROW[b]}
      </span>
    );
  return <span className={`pad-glyph btn-${b} ${kind}`}>{FACE[kind][b]}</span>;
}

const defaultHints = (): Hint[] => [
  [['up', 'down', 'left', 'right'], t('pad.select')],
  ['a', t('pad.press')],
  ['b', t('pad.back')],
];

/** Small strip at the bottom: what each button does right now. Only shown with a pad connected. */
export function PadBar() {
  const kind = usePad();
  const hints = useCurrentHints();
  if (!kind) return null;
  const list: Hint[] = [...(hints.length ? hints : defaultHints()), ['start', t('pad.settings')]];
  return (
    <div className="pad-bar" role="note" aria-label={t('pad.aria')}>
      {list.map(([b, text], i) => (
        <span key={i} className={`pad-hint ${b === 'start' ? 'sys' : ''}`}>
          <PadGlyph b={b} kind={kind} />
          {text}
        </span>
      ))}
    </div>
  );
}
