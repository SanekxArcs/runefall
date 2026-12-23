import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../i18n';
import { EMOTE_COUNT, host, isNetMsg, join } from './net';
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
