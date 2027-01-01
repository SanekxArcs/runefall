// The story of the Saga: which scenes there are, who speaks on each page, when they play and what
// the player has read. The words are in src/i18n/uk-saga.ts (story.<scene>.<page>), the plot in
// docs/saga.md; StoryScene.tsx shows the pages.
import { CHAPTERS, type CampaignProgress, type Foe, SAGA, STORY_KEY, chapterDone, chapterOf } from '../engine/campaign';
import { t, tKey } from '../i18n';
import { foeName } from '../i18n/game';
import type { ArtId } from './sagaArt';

/** What a page may react to: the player's health after the first win and the losses before it. */
type When = 'close' | 'retry';
interface PageDef {
  /** A saga foe's id, one of the other voices (story.who.*), or nobody: the narrator. */
  who?: string;
  art?: ArtId;
  when?: When;
}
interface SceneDef {
  art: ArtId;
  pages: PageDef[];
}

const say = (who: string, x: Omit<PageDef, 'who'> = {}): PageDef => ({ who, ...x });
const tell = (x: PageDef = {}): PageDef => x;

const SCENES = {
  prologue: { art: 'home', pages: [tell(), tell(), tell({ art: 'fire' }), tell({ art: 'home' }), tell({ art: 'fjord' })] },
  // for saves from before the Saga went on after Hrimgar
  recap: { art: 'throne', pages: [tell(), tell({ art: 'home' }), tell({ art: 'pass' }), tell({ art: 'throne' })] },

  open1: { art: 'fjord', pages: [tell(), say('gunnvald'), say('gunnvald')] },
  'a-gunnvald': { art: 'fjord', pages: [say('gunnvald'), tell(), say('gunnvald')] },
  'b-ragna': { art: 'bridge', pages: [tell(), say('ragna'), say('ragna')] },
  close1: { art: 'bridge', pages: [say('ragna', { when: 'retry' }), say('ragna'), say('ragna'), tell({ art: 'bowl' }), tell({ art: 'bowl' })] },

  open2: { art: 'fair', pages: [tell(), tell(), say('karba'), say('karba')] },
  'a-viglaf': { art: 'fair', pages: [say('viglaf'), say('viglaf')] },
  'a-thorunn': { art: 'fair', pages: [say('thorunn'), say('thorunn'), tell()] },
  'b-hallvard': { art: 'hall', pages: [tell(), say('hallvard'), say('hallvard')] },
  close2: { art: 'hall', pages: [say('hallvard'), say('hallvard'), tell({ art: 'bowl' }), say('karba', { art: 'fair' })] },

  open3: { art: 'pass', pages: [tell(), tell()] },
  'a-ingvild': { art: 'pass', pages: [say('ingvild'), say('ingvild'), say('ingvild')] },
  'a-raven': { art: 'pass', pages: [say('raven'), say('raven'), say('raven')] },
  'a-groa': { art: 'swamp', pages: [say('groa'), say('groa'), say('groa')] },
  'b-ulfrik': { art: 'pass', pages: [tell(), say('ulfrik'), say('ulfrik')] },
  close3: { art: 'pass', pages: [say('ulfrik'), tell(), tell({ art: 'bowl' }), say('raven')] },

  open4: { art: 'sea', pages: [tell(), say('raven'), tell()] },
  'a-sveinn': { art: 'fire', pages: [say('sveinn'), say('sveinn'), say('sveinn')] },
  'a-harek': { art: 'hall', pages: [say('harek'), say('harek'), say('harek')] },
  'a-sigrun': { art: 'sea', pages: [say('sigrun'), say('sigrun'), say('sigrun')] },
  'b-hrimgar': { art: 'throne', pages: [tell(), say('hrimgar'), say('hrimgar')] },
  close4: {
    art: 'throne',
    pages: [say('hrimgar', { when: 'close' }), say('hrimgar'), say('hrimgar'), tell({ art: 'fire' }), tell({ art: 'crack' }), say('karba', { art: 'crack' }), tell({ art: 'crack' })],
  },

  open5: { art: 'thaw', pages: [tell(), tell(), say('munin'), say('munin')] },
  'b-thorkel': { art: 'thaw', pages: [say('thorkel'), say('thorkel'), tell()] },
  'a-thorkel': { art: 'thaw', pages: [say('thorkel')] },
  'a-asa': { art: 'thaw', pages: [say('asa'), say('asa'), say('asa')] },
  'b-gudlaug': { art: 'thing', pages: [tell(), say('gudlaug')] },
  close5: { art: 'thing', pages: [say('gudlaug'), say('gudlaug'), tell(), say('munin'), tell({ art: 'bowl' })] },

  open6: { art: 'fire', pages: [tell(), tell(), say('hrimgar')] },
  'a-eldrid': { art: 'fire', pages: [say('eldrid'), say('eldrid')] },
  'b-urd': { art: 'roots', pages: [tell(), say('urd'), tell({ art: 'bowl' })] },
  'a-verdandi': { art: 'roots', pages: [say('verdandi'), say('urd'), say('verdandi'), tell()] },
  'b-astrid': { art: 'table', pages: [tell(), say('karba'), say('astrid'), tell()] },
  'a-astrid': { art: 'table', pages: [say('astrid'), tell(), say('astrid'), tell({ art: 'bowl' })] },
  'b-skuld': { art: 'table', pages: [tell(), tell(), say('skuld'), say('skuld'), tell()] },
  close6: {
    art: 'table',
    pages: [say('skuld', { when: 'retry' }), say('skuld'), say('skuld'), tell(), tell({ art: 'fire' }), tell()],
  },
  epilogue: {
    art: 'home',
    pages: [tell({ art: 'bowl' }), say('sister', { art: 'home' }), tell({ art: 'thing' }), tell({ art: 'fjord' }), tell({ art: 'roots' }), tell(), say('sister')],
  },
} satisfies Record<string, SceneDef>;

export type SceneId = keyof typeof SCENES;
export const SCENE_IDS = Object.keys(SCENES) as SceneId[];
const isScene = (id: string): id is SceneId => (SCENE_IDS as string[]).includes(id);
const only = (...ids: string[]) => ids.filter(isScene);

/** The name the second bowl carried, one rune for each finished chapter. */
export const BOWL_RUNES = ['ᚨ', 'ᛋ', 'ᛏ', 'ᚱ', 'ᛁ', 'ᛞ'] as const;

// ---------- what the player has read ----------

export interface StoryState {
  seen: SceneId[];
  /** Losses to a saga foe before the first win. */
  lost: Record<string, number>;
  /** The player's health at the first win. */
  hp: Record<string, number>;
}

const count = (x: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (x && typeof x === 'object')
    for (const [k, v] of Object.entries(x)) if (SAGA.some((f) => f.id === k) && typeof v === 'number' && Number.isInteger(v) && v > 0) out[k] = v;
  return out;
};

/** Accepts anything and returns a valid state; scenes this version does not know are dropped. */
export function sanitizeStory(raw: unknown): StoryState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof StoryState, unknown>>;
  const seen = Array.isArray(r.seen) ? [...new Set(r.seen)].filter((x): x is SceneId => typeof x === 'string' && isScene(x)) : [];
  return { seen, lost: count(r.lost), hp: count(r.hp) };
}

export function loadStory(): StoryState {
  try {
    return sanitizeStory(JSON.parse(localStorage.getItem(STORY_KEY) ?? 'null'));
  } catch {
    return sanitizeStory(null);
  }
}

function saveStory(s: StoryState) {
  try {
    localStorage.setItem(STORY_KEY, JSON.stringify(s));
  } catch {
    /* storage may be blocked: the scenes just play again next time */
  }
}

export function markSeen(ids: SceneId[]) {
  const s = loadStory();
  const fresh = ids.filter((id) => !s.seen.includes(id));
  if (fresh.length) saveStory({ ...s, seen: [...s.seen, ...fresh] });
}

/** Keeps how a saga fight went, for the lines that react to it. Call it before the win is booked. */
export function noteFight(foe: Foe, won: boolean, hp: number, before: CampaignProgress) {
  if (foe.kind !== 'saga' || (before.wins[foe.id] ?? 0) > 0) return;
  const s = loadStory();
  saveStory(won ? { ...s, hp: { ...s.hp, [foe.id]: hp } } : { ...s, lost: { ...s.lost, [foe.id]: (s.lost[foe.id] ?? 0) + 1 } });
}

// ---------- when the scenes play ----------

/** Every scene of a chapter in story order, with the foe each one waits for. */
export function chapterScenes(n: number): { before: Record<string, SceneId[]>; after: Record<string, SceneId[]> } {
  const { foes } = CHAPTERS[n - 1];
  const before: Record<string, SceneId[]> = {};
  const after: Record<string, SceneId[]> = {};
  foes.forEach((f, i) => {
    before[f.id] = only(...(i ? [] : n === 1 ? ['prologue', 'open1'] : [`open${n}`]), `b-${f.id}`);
    after[f.id] = only(`a-${f.id}`, ...(i < foes.length - 1 ? [] : n === CHAPTERS.length ? [`close${n}`, 'epilogue'] : [`close${n}`]));
  });
  return { before, after };
}

const beaten = (p: CampaignProgress, foe: Foe) => (p.wins[foe.id] ?? 0) > 0;
const unseen = (ids: SceneId[], s: StoryState) => ids.filter((id) => !s.seen.includes(id));

/**
 * What to show on opening the Saga: how it began, or, for a save that had finished it, where it
 * stopped. An ending cut short (the app was closed on the victory screen) plays now: no later
 * fight would bring it up.
 */
export function entryScenes(p: CampaignProgress, s: StoryState): SceneId[] {
  if (p.veteran && !chapterDone(p, CHAPTERS[4]) && !s.seen.includes('open5')) return unseen(['recap', 'close4'], s);
  const last = SAGA[SAGA.length - 1];
  const due = beaten(p, last) ? scenesAfter(last, p, s) : [];
  return [...(p.veteran ? [] : unseen(['prologue'], s)), ...due];
}

/** Scenes still due before the fight with `foe`: what followed the last fight, the chapter's opening, the meeting. */
export function scenesBefore(foe: Foe, p: CampaignProgress, s: StoryState): SceneId[] {
  if (foe.kind !== 'saga' || beaten(p, foe)) return [];
  const prev = SAGA[foe.index - 1];
  const due = prev && beaten(p, prev) ? chapterScenes(chapterOf(prev).n).after[prev.id] : [];
  const c = chapterOf(foe);
  const own = chapterScenes(c.n).before;
  return unseen([...due, ...own[c.foes[0].id].filter((id) => id.startsWith('open')), ...own[foe.id].filter((id) => id !== 'prologue')], s).filter((id, i, all) => all.indexOf(id) === i);
}

/** Scenes due after a won fight; with `next`, also the opening of the chapter it leads into. */
export function scenesAfter(foe: Foe, p: CampaignProgress, s: StoryState, next?: Foe): SceneId[] {
  if (foe.kind !== 'saga' || !beaten(p, foe)) return [];
  const n = chapterOf(foe).n;
  const into = next && next.index === foe.index + 1 && chapterOf(next).n !== n ? only(`open${n + 1}`) : [];
  return unseen([...chapterScenes(n).after[foe.id], ...into], s);
}

/** Scenes the player may read again: what has happened so far, read or not. */
export function sceneOpen(id: SceneId, p: CampaignProgress, s: StoryState): boolean {
  if (s.seen.includes(id) || id === 'prologue') return true;
  for (const c of CHAPTERS) {
    const { before, after } = chapterScenes(c.n);
    // a meeting stays a surprise until the foe is fought
    for (const f of c.foes) if (before[f.id].includes(id) || after[f.id].includes(id)) return beaten(p, f);
  }
  return false;
}

// ---------- pages ----------

export interface StoryPage {
  scene: SceneId;
  text: string;
  /** Who speaks; empty for the narrator. */
  name: string;
  who?: string;
  art: ArtId;
  title: string;
}

/** Which foe a beat belongs to ('b-ragna', 'a-groa'). */
const beatFoe = (id: SceneId) => SAGA.find((f) => id === `a-${f.id}` || id === `b-${f.id}`);

/** The chapter a scene belongs to; 0 for the prologue and the recap. */
export function sceneChapter(id: SceneId): number {
  const m = /^(?:open|close)(\d)$/.exec(id);
  if (m) return +m[1];
  const foe = beatFoe(id);
  return foe ? chapterOf(foe).n : id === 'epilogue' ? CHAPTERS.length : 0;
}

export function sceneTitle(id: SceneId): string {
  const own = tKey(`story.${id}.title`);
  if (own) return own;
  const foe = beatFoe(id);
  // both beats of chapter 6's last fights come when the name in them is already known, or still hidden
  if (foe) return t(id.startsWith('a-') ? 'story.after.title' : 'story.before.title', { name: foe.id === 'skuld' ? tKey('foe.skuld.known') : foeName(foe) });
  return t(id.startsWith('open') ? 'story.open.title' : 'story.close.title');
}

const speaker = (who?: string): string => {
  if (!who) return '';
  const foe = SAGA.find((f) => f.id === who);
  return tKey(`story.who.${who}`) || (foe ? foeName(foe) : who);
};

/** The pages of a scene, with the lines that react to how its fight went. `name`: the player's own, if given. */
export function scenePages(id: SceneId, s: StoryState, name = ''): StoryPage[] {
  const def: SceneDef = SCENES[id];
  const n = /^close(\d)$/.exec(id)?.[1];
  const foe = n ? CHAPTERS[+n - 1].foes.slice(-1)[0].id : '';
  const facts: Record<When, boolean> = { retry: (s.lost[foe] ?? 0) > 0, close: foe in s.hp && s.hp[foe] <= 4 };
  return def.pages.flatMap((p, i) =>
    p.when && !facts[p.when]
      ? []
      : [{ scene: id, text: tKey(`story.${id}.${i}`, { name: name.trim() || t('story.hero') }), name: speaker(p.who), who: p.who, art: p.art ?? def.art, title: sceneTitle(id) }],
  );
}

// ---------- names ----------

/** Two foes go by another name until the story gives the real one back. */
export function knownName(foe: Foe, p: CampaignProgress): string {
  const by = foe.id === 'skuld' ? 'verdandi' : foe.id === 'astrid' ? 'skuld' : '';
  return (by && (p.wins[by] ?? 0) > 0 && tKey(`foe.${foe.id}.known`)) || foeName(foe);
}

/** How many runes glow on the second bowl in a scene; other pictures have no bowl up close. */
export function litRunes(id: SceneId, art: ArtId): number {
  if (art !== 'bowl') return 0;
  if (id === 'epilogue') return BOWL_RUNES.length;
  return sceneChapter(id) - (id.startsWith('close') ? 0 : 1);
}

/** All scenes of a chapter in the order they happen. */
export const scenesOf = (n: number): SceneId[] => {
  const { before, after } = chapterScenes(n);
  return CHAPTERS[n - 1].foes.flatMap((f) => [...before[f.id], ...after[f.id]]);
};
