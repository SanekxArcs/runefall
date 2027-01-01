import { beforeEach, describe, expect, it, vi } from 'vitest';

const mem = new Map<string, string>();
let full = false;
const store = {
  get length() {
    return mem.size;
  },
  key: (i: number) => [...mem.keys()][i] ?? null,
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (full) throw new Error('quota');
    mem.set(k, String(v));
  },
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
};
const win = new Map<string, ((e: unknown) => void)[]>();
const fire = (type: string, e: unknown = {}) => win.get(type)?.forEach((f) => f(e));
const loc = { hash: '', search: '', pathname: '/' };
const go = (url: string) => {
  const u = new URL(url, 'https://game.test');
  Object.assign(loc, { hash: u.hash, search: u.search, pathname: u.pathname });
};
Object.assign(globalThis, {
  localStorage: store,
  location: loc,
  history: { state: { rfBack: 2 }, replaceState: (_s: unknown, _t: string, url: string) => go(url) },
  window: { addEventListener: (t: string, f: (e: unknown) => void) => win.set(t, [...(win.get(t) ?? []), f]) },
});
const net = vi.fn<(url: string) => Promise<Response>>();
vi.stubGlobal('fetch', net);

const S = await import('./purchases');
const C = await import('./cosmetics');
const P = await import('./prefs');
const IO = await import('./progressIO');
const { ACHIEVEMENTS } = await import('./achievements');
const { SAGA, STORAGE_KEY, resetCampaignProgress } = await import('../engine/campaign');
const { resetStats } = await import('./stats');

const DICE = 'cs_test_diceDICEdice0000001';
const TABLES = 'cs_test_tablesTABLES000002';
const answer = (status: number, body: unknown) => net.mockImplementation(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
const paid = (item: string) => answer(200, { status: 'paid', item });
const locked = (kind: string) => C.COSMETICS.filter((c) => c.kind === kind && c.pack !== 'support' && !C.isUnlocked(c.id)).length;
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  full = false;
  mem.clear();
  net.mockReset();
  go('/');
  if (S.arrivedCode() !== null) S.closeArrival();
});

describe('packs', () => {
  it('each opens only its own kind', async () => {
    const [t0, d0, b0] = ['table', 'dice', 'bowl'].map(locked);
    expect(Math.min(t0, d0, b0)).toBeGreaterThan(0);
    paid('runefall-dice');
    expect(await S.redeem(DICE)).toEqual({ status: 'paid', packs: ['dice'] });
    expect(['table', 'dice', 'bowl'].map(locked)).toEqual([t0, 0, b0]);
    paid('runefall-tables');
    await S.redeem(TABLES);
    expect(['table', 'dice', 'bowl'].map(locked)).toEqual([0, 0, b0]);
    expect(S.loadPurchases()).toEqual({ owned: { dice: DICE, tables: TABLES }, waiting: [] });
    mem.clear();
    paid('runefall-bowls');
    expect(await S.redeem('cs_test_bowlsBOWLS00005')).toEqual({ status: 'paid', packs: ['bowls'] });
    expect(['table', 'dice', 'bowl'].map(locked)).toEqual([t0, d0, 0]);
  });

  it('the supporter set opens its three looks and nothing else; nothing else opens them', async () => {
    const set = C.COSMETICS.filter((c) => c.pack === 'support');
    expect(set.map((c) => c.kind).sort()).toEqual(['bowl', 'dice', 'table']);
    const open = () => set.filter((c) => C.isUnlocked(c.id)).length;
    // everything earned and every other pack bought
    mem.set('rf-achievements', JSON.stringify(Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, '2026-01-01']))));
    mem.set(STORAGE_KEY, JSON.stringify({ wins: Object.fromEntries(SAGA.map((f) => [f.id, 1])) }));
    for (const [code, item] of [[DICE, 'dice'], [TABLES, 'tables'], ['cs_test_bowlsBOWLS00005', 'bowls'], ['cs_test_allALLall00000003', 'all']]) {
      paid(`runefall-${item}`);
      await S.redeem(code);
    }
    expect(open()).toBe(0);
    expect(set.every(C.listed)).toBe(S.packsOnSale());
    mem.clear();
    paid('runefall-support');
    expect(await S.redeem('cs_test_supportSUPPORT0004')).toEqual({ status: 'paid', packs: ['support'] });
    expect(open()).toBe(3);
    expect(set.every(C.listed)).toBe(true);
    expect(Math.min(locked('table'), locked('dice'), locked('bowl'))).toBeGreaterThan(0);
    for (const [set1, get, id] of [[P.setTable, P.getTable, 'aurora'], [P.setDice, P.getDice, 'polar'], [P.setBowl, P.getBowl, 'bowl-serpent']] as [(v: string) => void, () => string, string][]) {
      set1(id);
      expect(get()).toBe(id);
    }
  });

  it('the one with everything opens tables, dice and bowls', async () => {
    paid('runefall-all');
    expect(await S.redeem('cs_test_allALLall00000003')).toEqual({ status: 'paid', packs: ['all'] });
    expect([locked('dice'), locked('table'), locked('bowl')]).toEqual([0, 0, 0]);
    expect(C.newlyUnlocked()).toEqual([]);
    P.setBowl('bowl-rune');
    expect(P.getBowl()).toBe('bowl-rune');
  });

  it('asks the payment site once per code, then never again', async () => {
    paid('runefall-dice');
    await Promise.all([S.redeem(DICE), S.redeem(DICE)]);
    await S.redeem(DICE);
    expect(net).toHaveBeenCalledTimes(1);
    expect(net.mock.calls[0][0]).toBe(`https://pay.o-d.dev/api/purchase?code=${DICE}`);
  });

  it('opens a saved look at once and announces no parade of new looks', async () => {
    const heard: string[] = [];
    const off = P.onDice((d) => heard.push(d));
    paid('runefall-dice');
    await S.redeem(DICE);
    P.setDice('gold');
    expect(P.getDice()).toBe('gold');
    expect(heard).toEqual(['gold']);
    off();
    expect(C.newlyUnlocked()).toEqual([]);
    // earning a bought look later is no news either; a table still is
    mem.set(STORAGE_KEY, JSON.stringify({ wins: { ragna: 1, solvi: 1 } }));
    expect(C.newlyUnlocked().map((c) => c.id)).toEqual(['wool']);
  });

  it('every kind of look has a pack of its own, and the one with everything opens all six', async () => {
    const kinds = ['table', 'dice', 'bowl', 'coin', 'gem', 'stone'];
    for (const [k, pack] of (['coins', 'gems', 'stones'] as const).entries()) {
      mem.clear();
      paid(`runefall-${pack}`);
      expect(await S.redeem(`cs_test_${pack}PACK0000001`)).toEqual({ status: 'paid', packs: [pack] });
      expect(kinds.filter((kind) => !locked(kind))).toEqual([kinds[k + 3]]);
    }
    mem.clear();
    paid('runefall-all');
    await S.redeem('cs_test_allALLall00000003');
    expect(kinds.map(locked)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('links carry the item, the tip only the project, both the language', () => {
    expect(S.packUrl('tables')).toBe('https://pay.o-d.dev/?item=runefall-tables&lang=uk');
    expect(S.tipUrl()).toBe('https://pay.o-d.dev/?project=runefall&lang=uk');
  });
});

describe('the sale switch', () => {
  it('offers only what the payment site can sell: not yet coins, life stones and rune stones', () => {
    const on = (Object.keys(S.PACKS) as (keyof typeof S.PACKS)[]).filter(S.onSale);
    expect(on.sort()).toEqual(['all', 'bowls', 'dice', 'support', 'tables']);
    expect(S.packsOnSale()).toBe(true);
  });

  it('a custom payment site puts every pack on sale', async () => {
    vi.stubEnv('VITE_PAY_URL', 'http://localhost:3210');
    vi.resetModules();
    const L = await import('./purchases');
    expect((Object.keys(L.PACKS) as (keyof typeof L.PACKS)[]).every(L.onSale)).toBe(true);
    expect(L.packUrl('gems')).toBe('http://localhost:3210/?item=runefall-gems&lang=uk');
    // all six on sale: everything at once is the better deal while more than two are missing
    expect(L.allWorthIt(['dice', 'bowls', 'gems'])).toBe(true);
    expect(L.allWorthIt(['dice', 'bowls'])).toBe(false);
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('everything at once is offered to an owner of a small pack while it still opens more for the money', () => {
    expect(S.allWorthIt(S.SINGLE_PACKS)).toBe(true);
    // the only way to buy coins today
    expect(S.allWorthIt(['coins'])).toBe(true);
    expect(S.allWorthIt(['tables'])).toBe(false);
    expect(S.allWorthIt([])).toBe(false);
  });
});

describe('gift codes', () => {
  // made up for the tests: not in the game's list
  const GIFT = 'x-ad-900-tested';
  it('open packs on the device, without asking the payment site', async () => {
    const G = await import('./gifts');
    const list = { 'x-ad-900': '38ec92cc236f7f095ec6255cf5de6cc0' };
    expect(await G.giftPacks('x-ad-900-tested', list)).toEqual(['all', 'support']);
    expect(await G.giftPacks('x-ad-900-testee', list)).toBeNull();
    expect(await G.giftPacks('c-ad-900-tested', list)).toBeNull();
    expect(net).not.toHaveBeenCalled();
  });

  it('are read in any case and dash, also from a link; a wrong one is refused and dropped', async () => {
    expect(S.extractPurchaseCode(' X-AD–900-Tested ')).toBe(GIFT);
    expect(S.extractPurchaseCode(`https://game.test/#unlock=${GIFT}`)).toBe(GIFT);
    expect(await S.redeem(GIFT)).toEqual({ status: 'wrong' });
    expect(S.loadPurchases()).toEqual({ owned: {}, waiting: [] });
    expect(net).not.toHaveBeenCalled();
  });

  it('one code can hold two packs, and stays after a reload', () => {
    mem.set(S.PURCHASES_KEY, JSON.stringify({ owned: { all: GIFT, support: GIFT }, waiting: [] }));
    expect(S.openedBy(GIFT)).toEqual({ status: 'paid', packs: ['all', 'support'] });
    expect(C.COSMETICS.every((c) => C.isUnlocked(c.id))).toBe(true);
  });
});

describe('answers of the payment site', () => {
  const rows: [string, () => unknown, string, boolean][] = [
    ['pending', () => answer(200, { status: 'pending', item: 'runefall-dice' }), 'pending', true],
    ['unknown code', () => answer(404, { status: 'not_found' }), 'wrong', false],
    ['another product', () => paid('something-else'), 'other', false],
    ['Stripe down', () => answer(502, { status: 'error' }), 'error', true],
    ['a 404 page instead of the endpoint', () => answer(404, '<!doctype html>'), 'error', true],
    ['nonsense', () => answer(200, 'hello'), 'error', true],
    ['offline', () => net.mockRejectedValue(new TypeError('Failed to fetch')), 'offline', true],
  ];
  for (const [name, setup, status, kept] of rows)
    it(`${name}: opens nothing, ${kept ? 'keeps' : 'drops'} the code`, async () => {
      setup();
      expect((await S.redeem(DICE)).status).toBe(status);
      expect(S.ownsPack('dice')).toBe(false);
      expect(S.loadPurchases().waiting).toEqual(kept ? [DICE] : []);
    });

  it('a waiting code opens later, with one notice', async () => {
    net.mockRejectedValue(new TypeError('offline'));
    await S.redeem(DICE);
    const got: string[] = [];
    const off = S.onPackOpened((p) => got.push(p));
    paid('runefall-dice');
    await S.retryWaiting();
    await S.retryWaiting();
    expect(got).toEqual(['dice']);
    expect(S.ownsPack('dice')).toBe(true);
    off();
  });

  it('takes a pasted link or a broken-up code; refuses anything else without asking', async () => {
    expect(S.extractPurchaseCode(` https://x.app/#unlock=${DICE} `)).toBe(DICE);
    expect(S.extractPurchaseCode(`${DICE.slice(0, 9)}\n${DICE.slice(9)}`)).toBe(DICE);
    expect((await S.redeem('hello')).status).toBe('wrong');
    expect(net).not.toHaveBeenCalled();
  });

  it('a browser that refuses to store still opens the pack, and says so', async () => {
    full = true;
    paid('runefall-dice');
    await S.redeem(DICE);
    expect(S.ownsPack('dice')).toBe(true);
    expect(S.isStored()).toBe(false);
    full = false;
    S.forgetCode('x');
    paid('runefall-tables');
    await S.redeem(TABLES);
    expect(S.isStored()).toBe(true);
    expect(Object.keys(S.parsePurchases(mem.get(S.PURCHASES_KEY)).owned)).toHaveLength(2);
  });
});

describe('the way back', () => {
  it('stores the code first, cleans the address and keeps other parameters', () => {
    go(`/?join=04797#unlock=${DICE}`);
    S.startPurchases();
    expect(S.arrivedCode()).toBe(DICE);
    expect(S.loadPurchases().waiting).toEqual([DICE]);
    expect([loc.hash, loc.search]).toEqual(['', '?join=04797']);
    expect(net).not.toHaveBeenCalled();
  });

  it('works when the game is already open; other hashes are left alone', () => {
    go('/#something');
    fire('hashchange');
    expect([loc.hash, S.arrivedCode()]).toEqual(['#something', null]);
    go(`/#unlock=${TABLES}`);
    fire('hashchange');
    expect([loc.hash, S.arrivedCode()]).toEqual(['', TABLES]);
  });

  it('a purchase made in another tab reaches this one', () => {
    let n = 0;
    const off = S.onPurchases(() => n++);
    mem.set(S.PURCHASES_KEY, JSON.stringify({ owned: { dice: DICE }, waiting: [] }));
    fire('storage', { key: S.PURCHASES_KEY });
    fire('storage', { key: 'rf-stats' });
    expect(n).toBe(1);
    expect(locked('dice')).toBe(0);
    off();
  });

  it('retries by itself when the network is back', async () => {
    mem.set(S.PURCHASES_KEY, JSON.stringify({ owned: {}, waiting: [DICE] }));
    paid('runefall-dice');
    fire('online');
    await flush();
    await flush();
    expect(S.ownsPack('dice')).toBe(true);
  });
});

describe('reset and import', () => {
  const own = (o: object, waiting: string[] = []) => JSON.stringify({ owned: o, waiting });
  const load = async (data: Record<string, string>) => IO.applyProgress(await IO.unpackProgress(await IO.packProgress(data)));

  it('a progress reset keeps the purchase', () => {
    mem.set(S.PURCHASES_KEY, own({ dice: DICE }));
    resetCampaignProgress();
    resetStats();
    P.revalidateLooks();
    expect(locked('dice')).toBe(0);
  });

  it('an export carries it to another device', async () => {
    mem.set(S.PURCHASES_KEY, own({ dice: DICE }));
    const data = IO.collectKeys();
    mem.clear();
    expect(await load(data)).toBe(true);
    expect(S.ownsPack('dice')).toBe(true);
  });

  it('a save without a purchase does not remove it, and brings no parade of notices', async () => {
    mem.set(S.PURCHASES_KEY, own({ dice: DICE }, [TABLES]));
    expect(await load({ 'rf-stats': '{}', 'rf-cosmetics-seen': '[]' })).toBe(true);
    expect(S.loadPurchases()).toEqual({ owned: { dice: DICE }, waiting: [TABLES] });
    expect(C.newlyUnlocked()).toEqual([]);
  });

  it('purchases of both sides are joined; junk is dropped', async () => {
    mem.set(S.PURCHASES_KEY, own({ dice: DICE }));
    await load({ [S.PURCHASES_KEY]: own({ tables: TABLES, dice: 'cs_test_other' }, [DICE]) });
    expect(S.loadPurchases()).toEqual({ owned: { dice: DICE, tables: TABLES }, waiting: [] });
    mem.clear();
    await load({ [S.PURCHASES_KEY]: '{"owned":{"dice":5},"waiting":"x"}', 'rf-stats': '{}' });
    expect(mem.has(S.PURCHASES_KEY)).toBe(false);
  });

  it('two purchases still fit the QR code of a long save', async () => {
    const live = (s: string) => `cs_live_${s}${'aZ3kQ9xW7bN2mV5cR8tY1uI6oP4sD0fG3hJ7kL9zX2cV5bN8'.repeat(2)}`.slice(0, 66);
    const link = async (data: Record<string, string>) => IO.importLink(await IO.packProgress(IO.qrData(data))).length;
    expect((await link({ [S.PURCHASES_KEY]: own({ dice: live('q'), tables: live('w') }) })) - (await link({ 'rf-a': '1' }))).toBeLessThan(420);
  });
});
