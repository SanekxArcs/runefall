import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../i18n';
import { EMOTE_COUNT, host, isNetMsg, join, type NetMsg } from './net';
import { rateGate } from '../ui/emotes';

describe('isNetMsg', () => {
  it('accepts the known messages', () => {
    expect(isNetMsg({ k: 'hello', name: 'Ейрік' })).toBe(true);
    expect(isNetMsg({ k: 'bye' })).toBe(true);
    expect(isNetMsg({ k: 'resign' })).toBe(true);
    expect(isNetMsg({ k: 'action', action: { type: 'roll', by: 1 } })).toBe(true);
    expect(isNetMsg({ k: 'state', state: { seq: 3, phase: 'roll', players: [] } })).toBe(true);
  });

  it('accepts every quick reaction', () => {
    for (let e = 0; e < EMOTE_COUNT; e++) expect(isNetMsg({ k: 'emote', e })).toBe(true);
  });

  it('rejects malformed quick reactions', () => {
    for (const e of [-1, EMOTE_COUNT, 1.5, NaN, Infinity, '1', null, undefined, {}, [0]]) expect(isNetMsg({ k: 'emote', e }), String(e)).toBe(false);
    expect(isNetMsg({ k: 'emote' })).toBe(false);
  });

  it('accepts looks only as three ids', () => {
    expect(isNetMsg({ k: 'looks', looks: { table: 'oak', dice: 'bone', bowl: 'bowl-ash' } })).toBe(true);
    for (const looks of [undefined, null, 'oak', {}, { table: 'oak', dice: 'bone' }, { table: 'oak', dice: 1, bowl: 'bowl-ash' }])
      expect(isNetMsg({ k: 'looks', looks })).toBe(false);
  });

  it('rejects junk', () => {
    for (const x of [null, undefined, 0, 'emote', [], {}, { k: 'nope' }, { k: 'hello' }, { k: 'action', action: null }, { k: 'state', state: {} }])
      expect(isNetMsg(x)).toBe(false);
  });
});

describe('rateGate', () => {
  it('lets one through per gap', () => {
    const g = rateGate(2000);
    expect(g.pass(0)).toBe(true);
    expect(g.pass(500)).toBe(false);
    expect(g.pass(1999)).toBe(false);
    expect(g.pass(2000)).toBe(true);
    expect(g.pass(3000)).toBe(false);
    g.reset();
    expect(g.pass(3001)).toBe(true);
  });
});

// ---------- transports (PeerJS and MQTT faked) ----------

type Handler = (...a: unknown[]) => void;
class Emitter {
  handlers = new Map<string, Handler[]>();
  on(ev: string, f: Handler) {
    this.handlers.set(ev, [...(this.handlers.get(ev) ?? []), f]);
    return this;
  }
  emit(ev: string, ...a: unknown[]) {
    (this.handlers.get(ev) ?? []).forEach((f) => f(...a));
  }
}
const fakes = vi.hoisted(() => ({ peers: [] as unknown[], clients: [] as unknown[] }));

class FakeConn extends Emitter {
  open = true;
  sent: unknown[] = [];
  send(m: unknown) {
    this.sent.push(m);
  }
  close() {
    this.open = false;
    this.emit('close');
  }
}
class FakePeer extends Emitter {
  open = false;
  destroyed = false;
  reconnects = 0;
  constructor(public id?: unknown) {
    super();
    fakes.peers.push(this);
  }
  destroy() {
    this.destroyed = true;
  }
  reconnect() {
    this.reconnects += 1;
  }
  connect() {
    return new FakeConn();
  }
}
class FakeClient extends Emitter {
  published: { topic: string; payload: string }[] = [];
  constructor() {
    super();
    fakes.clients.push(this);
  }
  subscribe(_t: string, _o: unknown, cb: (e: unknown) => void) {
    cb(null);
  }
  publish(topic: string, payload: string) {
    this.published.push({ topic, payload });
  }
  end() {}
}
vi.mock('peerjs', () => ({ default: FakePeer }));
vi.mock('mqtt', () => ({ default: { connect: () => new FakeClient() } }));

const flush = async () => {
  await vi.dynamicImportSettled();
  for (let i = 0; i < 5; i++) await Promise.resolve();
};
const hostHandlers = () => ({ onOpen: vi.fn(), onGuest: vi.fn(), onMsg: vi.fn(), onGuestLeft: vi.fn(), onError: vi.fn() });

describe('host transport', () => {
  beforeEach(() => {
    fakes.peers.length = 0;
    fakes.clients.length = 0;
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('keeps a direct game running when the code is lost to the relay-only fallback', async () => {
    const h = hostHandlers();
    const link = host(h);
    await flush();
    const p = fakes.peers[0] as FakePeer;
    p.open = true;
    p.emit('open');
    expect(h.onOpen).toHaveBeenCalledTimes(1);
    const c = new FakeConn();
    p.emit('connection', c);
    c.emit('data', { k: 'hello', name: 'Гість' });
    expect(h.onGuest).toHaveBeenCalledWith('Гість');
    // the broker blinks and someone else got the id meanwhile
    p.emit('error', { type: 'unavailable-id', message: '' });
    expect(p.destroyed).toBe(false);
    p.emit('disconnected');
    expect(p.reconnects).toBe(0);
    link.send({ k: 'bye' });
    expect(c.sent).toEqual([{ k: 'bye' }]);
    // the direct game ends: now the peer goes
    c.close();
    expect(p.destroyed).toBe(true);
    expect(h.onGuestLeft).toHaveBeenCalledTimes(1);
    link.close();
  });

  it('drops the peer at once when no direct game runs', async () => {
    const h = hostHandlers();
    const link = host(h);
    await flush();
    const p = fakes.peers[0] as FakePeer;
    vi.advanceTimersByTime(8000); // broker slow: the room opens over the relay
    expect(h.onOpen).toHaveBeenCalledTimes(1);
    p.emit('error', { type: 'unavailable-id', message: '' });
    expect(p.destroyed).toBe(true);
    expect(fakes.peers).toHaveLength(1); // the code is kept: no new peer under another one
    link.close();
  });
});

describe('guest transport', () => {
  beforeEach(() => {
    fakes.peers.length = 0;
    fakes.clients.length = 0;
    vi.useFakeTimers();
    vi.stubGlobal('location', { search: '' });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks the relay before saying the room does not exist', async () => {
    const h = { onOpen: vi.fn(), onStatus: vi.fn(), onMsg: vi.fn(), onClose: vi.fn(), onError: vi.fn() };
    const link = join('12345', 'Гість', h);
    await flush();
    const p = fakes.peers[0] as FakePeer;
    p.emit('open');
    p.emit('error', { type: 'peer-unavailable', message: '' });
    expect(h.onError).not.toHaveBeenCalled();
    expect(p.destroyed).toBe(true);
    await flush();
    const c = fakes.clients[0] as FakeClient;
    c.emit('connect');
    expect(c.published.some((x) => x.topic.endsWith('/12345/host') && JSON.parse(x.payload).m.k === 'hello')).toBe(true);
    // the host never answers there either: now it is "no such room"
    vi.advanceTimersByTime(20000);
    expect(h.onError).toHaveBeenCalledWith(t('net.noRoom'));
    link.close();
  });
});

describe('relay game when a connection blinks', () => {
  beforeEach(() => {
    fakes.peers.length = 0;
    fakes.clients.length = 0;
    vi.useFakeTimers();
    vi.stubGlobal('location', { search: '?relay' });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const state = (seq: number) => ({ k: 'state', state: { seq, phase: 'roll', players: [] } }) as unknown as NetMsg;
  /** Messages of one kind published by a client so far. */
  const sent = (c: FakeClient, k: string) => c.published.map((x) => JSON.parse(x.payload)).filter((x) => x.m.k === k);
  /** Hands everything `from` published since the last call over to `to`. */
  const deliver = (from: FakeClient, to: FakeClient) => from.published.splice(0).forEach((x) => to.emit('message', '', x.payload));

  /** A running relay game on the first broker; each side has a client per broker. */
  const start = async () => {
    const hh = hostHandlers();
    const hostLink = host(hh, '12345');
    await flush();
    (fakes.peers[0] as FakePeer).emit('open');
    await flush();
    const hc = fakes.clients.splice(0) as FakeClient[];
    const gh = { onOpen: vi.fn(), onStatus: vi.fn(), onMsg: vi.fn(), onClose: vi.fn(), onError: vi.fn() };
    const guestLink = join('12345', 'Guest', gh);
    await flush();
    const gc = fakes.clients.splice(0) as FakeClient[];
    hc[0].emit('connect');
    gc[0].emit('connect');
    const guestId = sent(gc[0], 'hello')[0].from as string;
    deliver(gc[0], hc[0]);
    hostLink.send(state(1));
    const hostId = sent(hc[0], 'state')[0].from as string;
    deliver(hc[0], gc[0]);
    expect(hh.onGuest).toHaveBeenCalledTimes(1);
    expect(gh.onOpen).toHaveBeenCalledTimes(1);
    const will = (from: string) => JSON.stringify({ from, id: 'w', m: { k: 'bye' } });
    const close = () => {
      guestLink.close();
      hostLink.close();
    };
    return { hh, hostLink, hc, gh, gc, guestWill: will(guestId), hostWill: will(hostId), close };
  };

  it('the guest joins again after its connection comes back', async () => {
    const { hh, hostLink, hc, gh, gc, guestWill, close } = await start();
    gc[0].emit('close');
    hc[0].emit('message', '', guestWill);
    expect(hh.onGuestLeft).toHaveBeenCalledTimes(1);
    hostLink.send(state(2)); // nobody to send it to
    expect(hc[0].published).toHaveLength(0);
    gc[0].published.length = 0;
    gc[0].emit('connect');
    deliver(gc[0], hc[0]);
    expect(hh.onGuest).toHaveBeenLastCalledWith('Guest');
    hostLink.send(state(2));
    deliver(hc[0], gc[0]);
    expect(gh.onMsg).toHaveBeenLastCalledWith(state(2));
    close();
  });

  it('asks again after every return, even when the host saw no goodbye', async () => {
    const { gc, close } = await start();
    for (let i = 0; i < 2; i++) {
      gc[0].emit('close');
      gc[0].published.length = 0;
      gc[0].emit('connect');
      // the one queued at the drop may go to another broker first, so there is one more for this one
      expect(sent(gc[0], 'hello')).toHaveLength(2);
    }
    close();
  });

  it('the guest moves to another broker when its own does not come back', async () => {
    const { hh, hc, gc, guestWill, close } = await start();
    hc[1].emit('connect');
    gc[1].emit('connect');
    gc[0].emit('close');
    gc[0].emit('close'); // a failed retry
    expect(sent(gc[1], 'hello')).toHaveLength(1);
    deliver(gc[1], hc[1]);
    expect(hh.onGuest).toHaveBeenCalledTimes(2);
    // the late last will from the old broker changes nothing
    hc[0].emit('message', '', guestWill);
    expect(hh.onGuestLeft).not.toHaveBeenCalled();
    close();
  });

  it('a guest that comes back does not push out the one who took its seat', async () => {
    const { hh, hc, gc, guestWill, close } = await start();
    const say = (from: string, id: string, m: unknown) => hc[0].emit('message', '', JSON.stringify({ from, id, m }));
    const action = { k: 'action', action: { type: 'keep' } };
    gc[0].emit('close');
    hc[0].emit('message', '', guestWill);
    say('other', 'o1', { k: 'hello', name: 'Other' });
    expect(hh.onGuest).toHaveBeenLastCalledWith('Other');
    gc[0].emit('connect');
    deliver(gc[0], hc[0]);
    expect(hh.onGuest).toHaveBeenLastCalledWith('Other');
    say('other', 'o2', action);
    expect(hh.onMsg).toHaveBeenCalledTimes(1);
    // once the seat is free the first guest may have it again
    say('other', 'o3', { k: 'bye' });
    gc[0].emit('close');
    gc[0].emit('connect');
    deliver(gc[0], hc[0]);
    expect(hh.onGuest).toHaveBeenLastCalledWith('Guest');
    // and gives it back when the newer one returns
    say('other', 'o4', { k: 'hello', name: 'Other' });
    expect(hh.onGuest).toHaveBeenLastCalledWith('Other');
    say('other', 'o5', action);
    expect(hh.onMsg).toHaveBeenCalledTimes(2);
    close();
  });

  it.each([
    ['X Y -Y X Y', 'Y'],
    ['X Y -Y X Z Y', 'Z'],
    ['X Y Z -Z X Y', 'Y'],
    ['X Y Z X Y', 'Z'],
    ['X Y -Y X -X Y X', 'Y'],
  ])('the newest guest around has the seat: %s', async (steps, seated) => {
    const { hh, hc, close } = await start();
    let n = 0;
    const say = (from: string, m: unknown) => hc[0].emit('message', '', JSON.stringify({ from, id: `s${n++}`, m }));
    for (const s of steps.split(' ')) say(s.replace('-', ''), s[0] === '-' ? { k: 'bye' } : { k: 'hello', name: s });
    for (const g of ['X', 'Y', 'Z']) {
      hh.onMsg.mockClear();
      say(g, { k: 'action', action: { type: 'keep' } });
      expect(hh.onMsg).toHaveBeenCalledTimes(g === seated ? 1 : 0);
    }
    close();
  });

  it('a guest turned away does not move the host to another broker', async () => {
    const { hostLink, hc, close } = await start();
    hc[1].emit('connect');
    const say = (c: FakeClient, from: string, id: string, m: unknown) => c.emit('message', '', JSON.stringify({ from, id, m }));
    say(hc[0], 'X', '1', { k: 'hello', name: 'X' });
    say(hc[0], 'Y', '2', { k: 'hello', name: 'Y' });
    say(hc[1], 'X', '3', { k: 'hello', name: 'X' });
    hostLink.send(state(3));
    expect(sent(hc[0], 'state')).toHaveLength(1);
    close();
  });

  it('a relay guest no longer plays once a direct one has the seat', async () => {
    const { hh, hc, guestWill, close } = await start();
    const { from } = JSON.parse(guestWill);
    const act = (id: string) => hc[0].emit('message', '', JSON.stringify({ from, id, m: { k: 'action', action: { type: 'keep' } } }));
    act('a1');
    expect(hh.onMsg).toHaveBeenCalledTimes(1);
    const c = new FakeConn();
    (fakes.peers[0] as FakePeer).emit('connection', c);
    c.emit('data', { k: 'hello', name: 'Direct' });
    act('a2');
    expect(hh.onMsg).toHaveBeenCalledTimes(1);
    // nor does it push out whoever plays after the direct guest
    c.close();
    const hello = (id: string, name: string) => hc[0].emit('message', '', JSON.stringify({ from: id, id: `h-${id}`, m: { k: 'hello', name } }));
    hello('later', 'Later');
    hello(from, 'Guest');
    expect(hh.onGuest).toHaveBeenLastCalledWith('Later');
    close();
  });

  it('says nothing when a broker not in use blinks', async () => {
    const { hc, gc, close } = await start();
    for (const c of [gc[1], hc[1]]) {
      c.emit('connect');
      c.emit('close');
      c.emit('connect');
    }
    expect([...gc, ...hc].flatMap((c) => c.published)).toHaveLength(0);
    close();
  });

  it('the host repeats the last state after its connection comes back', async () => {
    const { hc, gh, gc, hostWill, close } = await start();
    deliver(gc[0], hc[0]);
    hc[0].emit('close');
    gc[0].emit('message', '', hostWill);
    expect(gh.onClose).toHaveBeenCalledTimes(1);
    gh.onMsg.mockClear();
    hc[0].emit('connect');
    deliver(hc[0], gc[0]);
    expect(gh.onMsg).toHaveBeenLastCalledWith(state(1));
    close();
  });
});
