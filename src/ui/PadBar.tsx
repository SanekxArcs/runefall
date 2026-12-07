import { Hint, PadBtn, PadKind, useCurrentHints, usePad } from './gamepad';

const FACE: Record<PadKind, Partial<Record<PadBtn, string>>> = {
  xbox: { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', start: '☰', select: '⧉' },
  generic: { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', start: '☰', select: '⧉' },
  ps: { a: '✕', b: '○', x: '□', y: '△', lb: 'L1', rb: 'R1', start: '☰', select: '⧉' },
};
const ARROW: Partial<Record<PadBtn, string>> = { up: '▲', down: '▼', left: '◀', right: '▶' };

/** One controller button, drawn the way it looks on the pad in hand. */
export function PadGlyph({ b, kind }: { b: PadBtn | PadBtn[]; kind: PadKind }) {
  if (Array.isArray(b)) {
    const horiz = b.includes('left') || b.includes('right');
    const vert = b.includes('up') || b.includes('down');
    return (
      <span className={`pad-glyph dpad ${horiz && !vert ? 'h' : vert && !horiz ? 'v' : ''}`} aria-label="хрестовина">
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

const DEFAULT: Hint[] = [
  [['up', 'down', 'left', 'right'], 'Вибір'],
  ['a', 'Натиснути'],
  ['b', 'Назад'],
];

/** Small strip at the bottom: what each button does right now. Only shown with a pad connected. */
export function PadBar() {
  const kind = usePad();
  const hints = useCurrentHints();
  if (!kind) return null;
  const list: Hint[] = [...(hints.length ? hints : DEFAULT), ['start', 'Налаштування']];
  return (
    <div className="pad-bar" role="note" aria-label="Кнопки геймпада">
      {list.map(([b, text], i) => (
        <span key={i} className={`pad-hint ${b === 'start' ? 'sys' : ''}`}>
          <PadGlyph b={b} kind={kind} />
          {text}
        </span>
      ))}
    </div>
  );
}
