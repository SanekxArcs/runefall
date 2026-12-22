import { useEffect, useRef, useState } from 'react';
import { HeroScene, type Shot } from '../three/HeroScene';

/**
 * The table behind every menu screen, one continuous shot: a step of the menu moves the camera
 * (`shot`) instead of replacing the picture. Behind the Saga list it is dim and holds still.
 */
export function HeroBackdrop({ shot }: { shot: Shot }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<HeroScene | null>(null);
  const front = shot !== 'saga';
  const now = useRef(shot);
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
      scene.current.setShot(now.current, false);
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
    now.current = shot;
    scene.current?.setShot(shot);
  }, [shot]);
  return (
    <div className={`hero ${ready ? 'ready' : ''} ${front ? 'front' : ''} shot-${shot}`}>
      <div className="hero-canvas" ref={host} aria-hidden onClick={() => scene.current?.throwDice()} />
    </div>
  );
}
