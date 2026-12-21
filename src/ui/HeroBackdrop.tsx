import { useEffect, useRef, useState } from 'react';
import { HeroScene } from '../three/HeroScene';

/**
 * The table behind the menu. `front`: the main menu, where it is alive; behind the other setup
 * screens it stays as a dim, still backdrop. Fades in once it is ready.
 */
export function HeroBackdrop({ front }: { front: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<HeroScene | null>(null);
  const isFront = useRef(front);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const rm = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onRm = () => scene.current?.setStill(rm.matches);
    // painting the materials takes a moment: let the menu itself appear and settle first
    const wait = setTimeout(() => {
      try {
        scene.current = new HeroScene(host.current!, rm.matches);
      } catch {
        return; // no WebGL: the painted backdrop is enough
      }
      scene.current.setFront(isFront.current);
      setReady(true);
    }, 120);
    rm.addEventListener('change', onRm);
    return () => {
      clearTimeout(wait);
      rm.removeEventListener('change', onRm);
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);
  useEffect(() => {
    isFront.current = front;
    scene.current?.setFront(front);
  }, [front]);
  return (
    <div className={`hero ${ready ? 'ready' : ''} ${front ? 'front' : ''}`}>
      <div className="hero-canvas" ref={host} aria-hidden onClick={() => scene.current?.throwDice()} />
    </div>
  );
}
