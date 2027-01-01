import { beforeEach, describe, expect, it } from 'vitest';
import { CHAPTERS, type CampaignProgress, SAGA, STORAGE_KEY, STORY_KEY, freshProgress, sanitize } from '../engine/campaign';
import { tKey } from '../i18n';
import { uk } from '../i18n/uk';
import { BOWL_RUNES, SCENE_IDS, type SceneId, entryScenes, knownName, litRunes, loadStory, markSeen, noteFight, sanitizeStory, sceneOpen, scenePages, sceneTitle, scenesAfter, scenesBefore, scenesOf } from './story';

// node has no localStorage: a tiny in-memory one
const mem = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
  },
});
beforeEach(() => mem.clear());

const foe = (id: string) => SAGA.find((f) => f.id === id)!;
/** Everyone before `id` is beaten, `id` is next. */
const before = (id: string): CampaignProgress => ({
  ...freshProgress(),
  unlocked: foe(id).index,
  wins: Object.fromEntries(SAGA.slice(0, foe(id).index).map((f) => [f.id, 1])),
});
const beat = (p: CampaignProgress, id: string): CampaignProgress => ({ ...p, unlocked: Math.min(26, Math.max(p.unlocked, foe(id).index + 1)), wins: { ...p.wins, [id]: 1 } });
const read = (...seen: SceneId[]) => sanitizeStory({ seen });

describe('the words of the story', () => {
  it('every page has its text and every text its page', () => {
    const used = new Set<string>();
    // all conditional lines on
    const s = sanitizeStory({ lost: Object.fromEntries(SAGA.map((f) => [f.id, 2])), hp: Object.fromEntries(SAGA.map((f) => [f.id, 1])) });
    for (const id of SCENE_IDS) {
      const pages = scenePages(id, s, 'Руна');
      expect(pages.length, id).toBeGreaterThan(0);
      expect(sceneTitle(id), id).toBeTruthy();
      pages.forEach((p, i) => {
        used.add(`story.${id}.${i}`);
        expect(p.text, `${id}.${i}`).toBeTruthy();
        expect(p.text, `${id}.${i}`).not.toContain('{');
        // a page must fit a phone without scrolling
        expect(p.text.length, `${id}.${i}`).toBeLessThanOrEqual(260);
        if (p.who) expect(p.name, `${id}.${i}`).not.toBe(p.who);
      });
    }
    for (const k of Object.keys(uk)) if (/^story\..+\.\d+$/.test(k)) expect(used, k).toContain(k);
  });

  it('chapters have a title, a lead and a hint for those who are not there yet', () => {
    for (const c of CHAPTERS) for (const k of ['title', 'lead', 'tease']) expect(tKey(`chapter.${c.n}.${k}`), `${c.n}.${k}`).toBeTruthy();
    expect(BOWL_RUNES).toHaveLength(CHAPTERS.length);
  });

  it('keeps to the typography of the game: no long dashes, one kind of apostrophe and quotes', () => {
    for (const [k, v] of Object.entries(uk)) if (/^(story|chapter|foe)\./.test(k)) expect(v, k).not.toMatch(/[—–"'’ыэъё]/i);
  });

  it('uses the saved name, or calls the player after the bowls', () => {
    expect(scenePages('b-skuld', read(), 'Руна').slice(-1)[0].text).toContain('«Руна»');
    expect(scenePages('b-skuld', read(), '  ').slice(-1)[0].text).toContain('«Дві Миски»');
  });
});

describe('when scenes play', () => {
  it('a whole playthrough tells every scene once, in order', () => {
    const told: SceneId[] = [];
    let p: CampaignProgress = { ...freshProgress() };
    const play = (ids: SceneId[]) => {
      told.push(...ids);
      markSeen(ids);
    };
    play(entryScenes(p, loadStory()));
    SAGA.forEach((f, i) => {
      play(scenesBefore(f, p, loadStory()));
      // a rematch goes straight into the fight
      expect(scenesBefore(f, p, loadStory())).toEqual([]);
      p = beat(p, f.id);
      play(scenesAfter(f, p, loadStory(), SAGA[i + 1]));
      expect(scenesAfter(f, p, loadStory(), SAGA[i + 1])).toEqual([]);
    });
    expect(told).toEqual(CHAPTERS.flatMap((c) => scenesOf(c.n)));
    expect([...told, 'recap'].sort()).toEqual([...SCENE_IDS].sort());
  });

  it('a scene left unread after a win is told before the next fight', () => {
    expect(scenesBefore(foe('viglaf'), before('viglaf'), read('prologue', 'open1'))).toEqual(['close1', 'open2']);
  });

  it('a finished old save hears where the story stopped and goes on from chapter 5', () => {
    const old = ['gunnvald', 'solvi', 'eyolf', 'ragna', 'viglaf', 'hallvard', 'ingvild', 'groa', 'ulfrik', 'sveinn', 'harek', 'sigrun', 'hrimgar'];
    const p = sanitize({ unlocked: 12, wins: Object.fromEntries(old.map((id) => [id, 1])) });
    expect(entryScenes(p, loadStory())).toEqual(['recap', 'close4']);
    markSeen(['recap', 'close4']);
    expect(entryScenes(p, loadStory())).toEqual([]);
    expect(scenesBefore(foe('varga'), p, loadStory())).toEqual(['open5']);
    // what they played before the story came can be read, what is ahead cannot
    for (const id of scenesOf(1)) expect(sceneOpen(id, p, loadStory()), id).toBe(true);
    expect(sceneOpen('b-gudlaug', p, loadStory())).toBe(false);
    expect(sceneOpen('epilogue', p, loadStory())).toBe(false);
  });

  it('an ending cut short plays on the next visit', () => {
    const p = beat(before('skuld'), 'skuld');
    markSeen(SCENE_IDS.filter((id) => id !== 'close6' && id !== 'epilogue'));
    expect(entryScenes(p, loadStory())).toEqual(['close6', 'epilogue']);
    markSeen(['close6', 'epilogue']);
    expect(entryScenes(p, loadStory())).toEqual([]);
  });

  it('the bowl shows as many runes as chapters are told', () => {
    expect([1, 2, 3, 5].map((n) => litRunes(`close${n}` as SceneId, 'bowl'))).toEqual([1, 2, 3, 5]);
    expect(litRunes('b-urd', 'bowl')).toBe(5);
    expect(litRunes('epilogue', 'bowl')).toBe(6);
    expect(litRunes('close1', 'bridge')).toBe(0);
  });
});

describe('what the story remembers', () => {
  it('losses before the first win and the health of that win change the lines', () => {
    const p = before('ragna');
    const plain = scenePages('close1', loadStory()).length;
    noteFight(foe('ragna'), false, 0, p);
    noteFight(foe('ragna'), false, 0, p);
    noteFight(foe('ragna'), true, 3, p);
    expect(loadStory()).toMatchObject({ lost: { ragna: 2 }, hp: { ragna: 3 } });
    expect(scenePages('close1', loadStory())).toHaveLength(plain + 1);
    // later fights change nothing
    noteFight(foe('ragna'), true, 15, beat(p, 'ragna'));
    expect(loadStory().hp.ragna).toBe(3);
    const close = (hp: number) => scenePages('close4', sanitizeStory({ hp: { hrimgar: hp } })).length;
    expect(close(2)).toBe(close(12) + 1);
  });

  it('tolerates junk and forgets scenes it does not know', () => {
    for (const x of [null, 5, 'x', [], { seen: 'open1', lost: 3, hp: null }]) expect(sanitizeStory(x)).toEqual({ seen: [], lost: {}, hp: {} });
    expect(sanitizeStory({ seen: ['open1', 'open1', 'gone', 'toString', 7], lost: { ragna: -1, nobody: 2, finn: 1 } })).toEqual({ seen: ['open1'], lost: { finn: 1 }, hp: {} });
    mem.set(STORY_KEY, '{broken');
    expect(loadStory().seen).toEqual([]);
    expect(mem.has(STORAGE_KEY)).toBe(false);
  });

  it('two foes get their real names only when the story gives them back', () => {
    expect(knownName(foe('skuld'), before('verdandi'))).toBe('Карба');
    expect(knownName(foe('skuld'), before('astrid'))).toBe('Скульд');
    expect(knownName(foe('astrid'), before('skuld'))).toBe('Безіменна');
    expect(knownName(foe('astrid'), beat(before('skuld'), 'skuld'))).toBe('Астрід');
    expect(knownName(SAGA[0], freshProgress())).toBe('Гуннвальд Сіть');
  });
});
