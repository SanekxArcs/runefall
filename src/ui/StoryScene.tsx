import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { quote } from '../i18n';
import { t, useLang } from '../i18n/react';
import { isModalOpen } from './Modal';
import { usePadHandler, usePadHints } from './gamepad';
import { ART_AIR, type ArtId, paintArt } from './sagaArt';
import { sfx } from './sound';
import { SETTLE, useSettle } from './taps';
import { type SceneId, type StoryState, litRunes, scenePages } from './story';
import '../story.css';

/** One painted picture filling its box, repainted when the box changes size. */
export function ArtCanvas({ art, lit = 0, ground, className }: { art: ArtId; lit?: number; ground?: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const cv = ref.current!;
    const paint = () => {
      const k = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(cv.clientWidth * k);
      const h = Math.round(cv.clientHeight * k);
      // phones on their side: the words take the lower half, so the scene stands higher
      // (and what lies on the table in front must clear the words too)
      const line = ground ?? (cv.clientHeight < 500 ? 0.44 : 0.62) - (art === 'table' ? 0.11 : 0);
      if (!w || !h || (cv.width === w && cv.height === h && cv.dataset.art === `${art}:${lit}`)) return;
      cv.width = w;
      cv.height = h;
      cv.dataset.art = `${art}:${lit}`;
      paintArt(cv, art, line, lit);
    };
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(cv);
    return () => ro.disconnect();
  }, [art, lit, ground]);
  return <canvas ref={ref} className={className} aria-hidden />;
}

// fixed, not random per render: a new page must not reshuffle the snow
const FLAKES = Array.from({ length: 22 }, (_, i) => ({
  x: (i * 37.7) % 100,
  y: (i * 53.3) % 100,
  s: 2 + ((i * 7) % 5) * 0.8,
  d: -((i * 2.9) % 14),
  t: 9 + ((i * 5) % 8),
  w: (i % 2 ? 1 : -1) * (14 + ((i * 11) % 30)),
}));

/** The rune on a speaker's medallion: the first sound of the name. */
const VOICE: Record<string, string> = {
  a: 'ᚨ', b: 'ᛒ', e: 'ᛖ', f: 'ᚠ', g: 'ᚷ', h: 'ᚺ', i: 'ᛁ', k: 'ᚲ', m: 'ᛗ', r: 'ᚱ', s: 'ᛋ', t: 'ᚦ', u: 'ᚢ', v: 'ᚹ',
};
const voiceRune = (who: string) => (who === 'sister' ? VOICE.a : who === 'raven' ? '?' : (VOICE[who[0]] ?? 'ᛟ'));

/** A page stays at least this long: a double tap turns one page, not two. */
const PAGE_MIN = 250;

/**
 * Plays story scenes one after another: a painted picture, a speaker or the narrator, a few lines
 * a page. Everything can be skipped; `onSeen` is told about each scene as its last page is passed.
 */
export function StoryScene({
  ids,
  story,
  name,
  endLabel,
  onSeen,
  onDone,
}: {
  ids: SceneId[];
  /** As it was when the scenes began: the lines react to it. */
  story: StoryState;
  /** The player's own name, '' when none is set. */
  name: string;
  /** The button on the last page ("To battle"). */
  endLabel: string;
  onSeen: (ids: SceneId[]) => void;
  /** After the last page, or on skipping. */
  onDone: () => void;
}) {
  const lang = useLang();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pages = useMemo(() => ids.flatMap((id) => scenePages(id, story, name)), [ids, story, name, lang]);
  const [at, setAt] = useState(0);
  const page = pages[at];
  const last = at === pages.length - 1;
  const next = useRef<HTMLButtonElement>(null);
  const finished = useRef(false);
  useSettle();
  const turnable = useRef(0);
  if (!turnable.current) turnable.current = performance.now() + SETTLE;
  const lit = litRunes(page.scene, page.art);
  const pic = `${page.art}:${lit}`;

  // the picture before this one stays underneath while the new one fades in
  const [under, setUnder] = useState<{ art: ArtId; lit: number; key: string } | null>(null);
  const shown = useRef({ art: page.art, lit, key: pic });
  useLayoutEffect(() => {
    if (shown.current.key === pic) return;
    setUnder(shown.current);
    shown.current = { art: page.art, lit, key: pic };
    const id = setTimeout(() => setUnder(null), 900);
    return () => clearTimeout(id);
  }, [pic, page.art, lit]);

  // leafing back quickly can bring up the very picture that is still fading
  const below = under?.key === pic ? null : under;

  useEffect(() => next.current?.focus({ preventScroll: true }), []);

  const finish = () => {
    if (finished.current) return;
    finished.current = true;
    onSeen(ids);
    onDone();
  };
  const go = (d: 1 | -1) => {
    if (d < 0) {
      if (at > 0) setAt(at - 1);
      return;
    }
    if (performance.now() < turnable.current) return;
    turnable.current = performance.now() + PAGE_MIN;
    if (last) return finish();
    if (pages[at + 1].scene !== page.scene) onSeen([page.scene]);
    sfx.select();
    setAt(at + 1);
  };
  // one set of listeners; they always reach the current page
  const act = useRef({ go });
  act.current = { go };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isModalOpen()) return;
      // a key held down would leaf through the whole story
      if (e.repeat && ['ArrowRight', 'Enter', ' '].includes(e.key)) return e.preventDefault();
      if (e.key === 'ArrowRight') act.current.go(1);
      else if (e.key === 'ArrowLeft') act.current.go(-1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  usePadHints([
    ['a', t('story.next')],
    ['x', t('story.skip')],
    ['b', t('common.back')],
  ]);
  usePadHandler(
    (b) => {
      if (isModalOpen()) return false;
      if (b === 'a' || b === 'right') act.current.go(1);
      else if (b === 'left') act.current.go(-1);
      else if (b === 'x') finish();
      else return false;
      return true;
    },
    [ids],
  );

  return (
    // a tap anywhere on the picture turns the page, like the button does
    <div className="screen story" onClick={(e) => !(e.target as Element).closest('button') && go(1)}>
      <div className="story-art" aria-hidden>
        {below && <ArtCanvas key={below.key} art={below.art} lit={below.lit} />}
        <ArtCanvas key={pic} art={page.art} lit={lit} className={below ? 'in' : undefined} />
        <div className={`story-air ${ART_AIR[page.art]}`}>
          {FLAKES.map((f, i) => (
            <i key={i} style={{ left: `${f.x}%`, top: `${f.y}%`, width: f.s, height: f.s, animationDelay: `${f.d}s`, animationDuration: `${f.t}s`, ['--w' as string]: `${f.w}px` }} />
          ))}
        </div>
      </div>
      <section className={`story-card ${page.who ? 'said' : 'told'}`} aria-labelledby="story-title">
        <h1 id="story-title" className="story-title">
          {page.title}
        </h1>
        <div className="story-page" key={at} aria-live="polite">
          {page.who && (
            <div className="story-who">
              <span className="story-rune" aria-hidden>
                {voiceRune(page.who)}
              </span>
              <b>{page.name}</b>
            </div>
          )}
          <p>{page.who ? quote(page.text) : page.text}</p>
        </div>
        <div className="story-foot">
          <button className="btn ghost story-skip" onClick={finish}>
            {last ? '' : t('story.skip')}
          </button>
          <div className="story-dots" role="img" aria-label={t('story.page', { i: at + 1, n: pages.length })}>
            {pages.length <= 7 ? pages.map((_, i) => <i key={i} className={i === at ? 'on' : i < at ? 'past' : ''} />) : <span>{`${at + 1}/${pages.length}`}</span>}
          </div>
          <button ref={next} className="btn primary story-next" onClick={() => go(1)}>
            {last ? endLabel : t('story.next')}
          </button>
        </div>
      </section>
    </div>
  );
}
