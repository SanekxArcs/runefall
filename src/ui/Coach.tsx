import { ReactNode, useEffect, useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../i18n/react';
import type { Step } from './lesson';
import { usePadHandler } from './gamepad';
import { FaceGlyph, TokenGlyph } from './icons';
import { haptic } from './haptics';
import { sfx } from './sound';

const GAP = 12;
const EDGE = 8;

/** Where the hint goes: above what it explains, else below, beside it, or at the top of the screen. */
function place(r: DOMRect | null, w: number, h: number) {
  const W = innerWidth;
  const H = innerHeight;
  const clampX = (x: number) => Math.max(EDGE, Math.min(W - w - EDGE, x));
  const clampY = (y: number) => Math.max(EDGE, Math.min(H - h - EDGE, y));
  if (!r) return { x: (W - w) / 2, y: clampY(H - h - 24) };
  const cx = clampX(r.left + r.width / 2 - w / 2);
  if (r.top - h - GAP >= EDGE) return { x: cx, y: r.top - h - GAP };
  if (r.bottom + h + GAP <= H - EDGE) return { x: cx, y: r.bottom + GAP };
  const cy = clampY(r.top + r.height / 2 - h / 2);
  if (r.right + w + GAP <= W - EDGE) return { x: r.right + GAP, y: cy };
  if (r.left - w - GAP >= EDGE) return { x: r.left - w - GAP, y: cy };
  return { x: cx, y: EDGE };
}

/** One hint of the training match, next to what it talks about. */
export function Coach({ step, onOk, onSkip, action, children }: { step: Step; onOk: () => void; onSkip: () => void; /** An extra button next to "no hints". */ action?: ReactNode; children?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const ok = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const textId = useId();

  // the panel it points at slides, grows and shrinks: follow it
  useLayoutEffect(() => {
    let raf = 0;
    let last = '';
    if (step.target) document.querySelector(step.target)?.scrollIntoView({ block: 'nearest' });
    const follow = () => {
      raf = requestAnimationFrame(follow);
      const b = box.current;
      if (!b) return;
      const rect = (sel?: string) => (sel ? (document.querySelector(sel)?.getBoundingClientRect() ?? null) : null);
      const r = rect(step.target);
      const at = place(rect(step.at) ?? r, b.offsetWidth, b.offsetHeight);
      const key = [at.x, at.y, r?.left, r?.top, r?.width, r?.height].map((v) => Math.round(v ?? -1)).join();
      if (key === last) return;
      last = key;
      b.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
      const o = ring.current!;
      o.style.display = r || step.ok ? '' : 'none';
      // without a target an empty ring still darkens the whole screen
      Object.assign(o.style, {
        left: `${(r?.left ?? innerWidth / 2) - (r ? 4 : 0)}px`,
        top: `${(r?.top ?? -20) - (r ? 4 : 0)}px`,
        width: `${r ? r.width + 8 : 0}px`,
        height: `${r ? r.height + 8 : 0}px`,
      });
    };
    follow();
    return () => cancelAnimationFrame(raf);
  }, [step.id, step.target, step.at, step.ok]);

  useEffect(() => {
    if (step.ok) ok.current?.focus({ preventScroll: true });
  }, [step.id, step.ok]);
  usePadHandler(
    (b) => {
      if (!step.ok || b === 'start' || b === 'select' || document.querySelector('.modal')) return false;
      if (b === 'a') onOk();
      return true;
    },
    [step.id, step.ok, onOk],
  );

  return createPortal(
    <>
      {step.ok && <div className="coach-block" />}
      <div ref={ring} className={`coach-ring ${step.ok ? 'dark' : ''}`} aria-hidden />
      <div
        ref={box}
        className="coach"
        role={step.ok ? 'dialog' : 'status'}
        aria-modal={step.ok ? true : undefined}
        aria-labelledby={step.ok && step.title ? titleId : undefined}
        aria-describedby={step.ok ? textId : undefined}
      >
        <div className="coach-in" key={step.id}>
          {step.title && <h3 id={titleId}>{t(step.title)}</h3>}
          <p id={textId}>{t(step.text)}</p>
          {step.faces && (
            <ul className="coach-faces">
              {(['axe', 'arrow', 'helm', 'shield', 'hand'] as const).map((k) => (
                <li key={k}>
                  <span className="mini-face">
                    <FaceGlyph kind={k} />
                  </span>
                  {t(`learn.face.${k}`)}
                </li>
              ))}
              <li>
                <span className="mini-face gold">
                  <TokenGlyph />
                </span>
                {t('learn.face.gold')}
              </li>
            </ul>
          )}
          {children}
          <div className="coach-btns">
            <button className="coach-skip" onClick={onSkip}>
              {t('learn.skip')}
            </button>
            {action}
            {step.ok && (
              <button
                ref={ok}
                className="btn primary small"
                onClick={() => {
                  sfx.ui();
                  haptic.tap();
                  onOk();
                }}
              >
                {t('learn.ok')}
              </button>
            )}
          </div>
        </div>
      </div>
    </>,
    document.querySelector('.stage') ?? document.body,
  );
}
