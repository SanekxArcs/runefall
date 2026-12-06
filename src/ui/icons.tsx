import type { FaceKind } from '../engine/data';

/** Carved glyphs for dice faces. Drawn on a 100x100 grid, filled with currentColor. */
export function FaceGlyph({ kind }: { kind: FaceKind }) {
  switch (kind) {
    case 'axe':
      return (
        <svg viewBox="0 0 100 100" aria-hidden>
          <path d="M38 8h8v86h-8z" />
          <path d="M46 16c10 2 22-1 32-8 8 14 10 34 4 52-4 12-14 22-24 26 1-14-2-26-12-32z" />
          <path d="M38 18c-8 0-15 3-20 8 4 6 4 14 0 20 5 5 12 8 20 8z" opacity=".7" />
          <rect x="35" y="88" width="14" height="6" rx="2" />
        </svg>
      );
    case 'arrow':
      return (
        <svg viewBox="0 0 100 100" aria-hidden>
          <path d="M22 78l50-50" stroke="currentColor" strokeWidth="7" strokeLinecap="round" fill="none" />
          <path d="M84 16L58 24l18 18z" />
          <path d="M14 70l14 2-6 6zM22 86l-2-14 6 6zM16 78l12 0" />
          <path d="M14 64l18 4-4 4zM30 88l-4-18 4 4z" opacity=".75" />
        </svg>
      );
    case 'helm':
      return (
        <svg viewBox="0 0 100 100" aria-hidden>
          <path
            fillRule="evenodd"
            d="M16 62C16 30 30 14 50 14s34 16 34 48v8H58l-3 20h-10l-3-20H16zM24 60c4-6 10-8 16-6l-2 8H24zM76 60c-4-6-10-8-16-6l2 8h14z"
          />
          <path d="M16 44h68v6H16z" fill="#0004" />
          <path d="M48 14h4v30h-4z" fill="#fff3" />
        </svg>
      );
    case 'shield':
      return (
        <svg viewBox="0 0 100 100" aria-hidden>
          <circle cx="50" cy="50" r="36" />
          <circle cx="50" cy="50" r="27" fill="#0002" />
          <circle cx="50" cy="50" r="10" fill="#fff3" />
          <path d="M50 14v72M14 50h72" stroke="#0003" strokeWidth="3" />
        </svg>
      );
    case 'hand':
      return (
        <svg viewBox="0 0 100 100" aria-hidden>
          <path d="M30 90c-6-10-10-22-10-34V36c0-4 6-4 6 0v16h4V22c0-5 7-5 7 0v28h4V16c0-5 7-5 7 0v34h4V22c0-5 7-5 7 0v34h3V40c0-4 6-4 6 0v18c0 14-4 24-10 32z" />
        </svg>
      );
  }
}

export function TokenGlyph() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden>
      <circle cx="50" cy="50" r="44" fill="url(#tokgrad)" stroke="#6b4a10" strokeWidth="4" />
      <circle cx="50" cy="50" r="33" fill="none" stroke="#7a5512" strokeWidth="2" opacity=".6" />
      <path d="M50 26v48M50 40l-12-12M50 40l12-12" stroke="#5a3d0a" strokeWidth="6" strokeLinecap="round" fill="none" />
      <defs>
        <radialGradient id="tokgrad" cx="35%" cy="30%">
          <stop offset="0" stopColor="#fff1b8" />
          <stop offset=".5" stopColor="#e0b040" />
          <stop offset="1" stopColor="#9a6c14" />
        </radialGradient>
      </defs>
    </svg>
  );
}
