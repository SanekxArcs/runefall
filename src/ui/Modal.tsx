import { ReactNode, useEffect, useRef } from 'react';
import { useBack } from './back';
import { useExit, useSheetDrag } from './transitions';

// Shared dialog shell: role="dialog" + aria-modal, labelled by its title, Esc closes,
// focus moves in, Tab stays inside, and focus goes back where it was on close.

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open dialogs, top-most last: only the top one reacts to Esc and Tab. */
const stack: HTMLElement[] = [];

/** True while any modal dialog is open (keyboard shortcuts should stand down). */
export const isModalOpen = () => stack.length > 0 || !!document.querySelector('[role="dialog"][aria-modal="true"]');

/**
 * Focus goes back to the element that opened the dialog. When that was nothing in particular
 * (a tap on the 3D table leaves focus on <body>) or it is gone, focus the screen's home
 * element (the game board marks itself with data-focus-home) or the toolbar, so keyboard and
 * screen-reader users do not land at the top of an empty document.
 */
function restoreFocus(back: HTMLElement | null) {
  const usable = (el: HTMLElement | null): el is HTMLElement =>
    !!el && el !== document.body && el.isConnected && (el.offsetParent !== null || getComputedStyle(el).position === 'fixed');
  // another dialog still open underneath takes the focus itself
  const target = usable(back)
    ? back
    : stack.length
      ? stack[stack.length - 1]
      : (document.querySelector<HTMLElement>('[data-focus-home]') ?? document.querySelector<HTMLElement>('.toolbar .icon-btn'));
  target?.focus({ preventScroll: true });
}

interface Props {
  onClose: () => void;
  /** id of the element that names the dialog */
  labelledBy?: string;
  /** used when there is no visible title */
  label?: string;
  /** backdrop class: 'modal' (parchment sheet) or 'card-modal' (card viewer) */
  className?: string;
  /** class of the dialog box itself */
  cardClassName?: string;
  children: ReactNode;
}

export function Modal({ onClose, labelledBy, label, className = 'modal', cardClassName = 'modal-card', children }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  useExit(shade);
  useSheetDrag(box, onClose);
  useBack(onClose);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const el = box.current!;
    const back = document.activeElement as HTMLElement | null;
    stack.push(el);
    el.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== el) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const list = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null || n === document.activeElement);
      if (!list.length) {
        e.preventDefault();
        el.focus();
        return;
      }
      const first = list[0];
      const last = list[list.length - 1];
      const cur = document.activeElement;
      if (e.shiftKey && (cur === first || cur === el || !el.contains(cur))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (cur === last || !el.contains(cur))) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      const i = stack.lastIndexOf(el);
      if (i >= 0) stack.splice(i, 1);
      restoreFocus(back);
    };
  }, []);

  return (
    <div className={className} ref={shade} onClick={() => close.current()}>
      <div
        ref={box}
        className={cardClassName}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-label={labelledBy ? undefined : label}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        {className === 'modal' && <div className="sheet-grip" data-grip aria-hidden />}
        {children}
      </div>
    </div>
  );
}
