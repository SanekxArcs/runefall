import type { MqttClient } from 'mqtt';
import type Peer from 'peerjs';
import type { DataConnection } from 'peerjs';
import type { Action, GameState } from '../engine/engine';
import { t } from '../i18n';

// Online play tries peer-to-peer first (WebRTC): the PeerJS public broker only introduces
// the two browsers and game traffic goes directly between them. When the two networks
// can't reach each other (mobile data, strict routers), the game falls back to a relay
// over a public MQTT broker: slower by a few hundred milliseconds, but it always connects.

const PREFIX = 'runefall-duel-';
// Digits only: easy to dictate and type on any keyboard layout or phone keypad.
const ALPHABET = '0123456789';
export const CODE_LEN = 5;

export const makeCode = () =>
  Array.from({ length: CODE_LEN }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');

// Cyrillic letters that look like Latin ones (a code typed on a Ukrainian layout).
const LOOKALIKE: Record<string, string> = {
  А: 'A', В: 'B', С: 'C', Е: 'E', Н: 'H', І: 'I', К: 'K', М: 'M', О: 'O', Р: 'P', Т: 'T', Х: 'X', У: 'Y',
};

/** Cleans up a typed room code: case, spaces, look-alike Cyrillic letters. */
export const normalizeCode = (raw: string) =>
  [...raw.toUpperCase()]
    .map((c) => LOOKALIKE[c] ?? c)
    .join('')
    .replace(/[^A-Z0-9]/g, '');

// Public STUN servers find each browser's address; TURN relays traffic when a direct link is impossible
// (e.g. one player on mobile data). PeerJS's own TURN is used by default; a private one can be set
// with VITE_TURN_URL / VITE_TURN_USER / VITE_TURN_PASS at build time.
const env = import.meta.env as Record<string, string | undefined>;
const ICE: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] },
  {
    urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'],
    username: 'peerjs',
    credential: 'peerjsp',
  },
  ...(env.VITE_TURN_URL
    ? [{ urls: env.VITE_TURN_URL.split(','), username: env.VITE_TURN_USER, credential: env.VITE_TURN_PASS }]
    : []),
];
const PEER_OPTS = { debug: 0, config: { iceServers: ICE } };

/** How many quick reactions there are (their texts live in the UI: ui/emotes). */
export const EMOTE_COUNT = 6;

export type NetMsg =
  /** `id` tells the host that a guest coming back another way is the same one. Older versions send none. */
  | { k: 'hello'; name: string; id?: string }
  | { k: 'state'; state: GameState }
  | { k: 'action'; action: Action }
  /** A quick reaction (index into the reaction list). Not part of the game state. */
  | { k: 'emote'; e: number }
  /** The sender's looks, for their side of the table. Older versions send no coin, gem or stone, or nothing at all. */
  | { k: 'looks'; looks: { table: string; dice: string; bowl: string; coin?: string; gem?: string; stone?: string } }
  /** The sender left a running game on purpose (a forfeit), not a lost connection. */
  | { k: 'resign' }
  | { k: 'bye' }
  /** The host checks that its guest is still there when someone else asks for the seat; the guest answers `pong`. */
  | { k: 'ping' }
  | { k: 'pong' }
  /** The host turns this guest away: the seat is taken. */
  | { k: 'full' };

// ---------- relay (fallback transport) ----------

const BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
const topic = (code: string, box: 'host' | 'guest') => `runefall-duel/v1/${code}/${box}`;
const newId = () => Math.random().toString(36).slice(2, 10);

interface Relay {
  /** `to`: only for the side with this id. `everywhere`: on every broker, not just the one in use. */
  send(m: NetMsg, to?: string, everywhere?: boolean): void;
  /** Forget which broker is in use: the other side has changed. */
  forget(): void;
  close(): void;
}

/** How many recent message ids each relay remembers to drop duplicates. */
const SEEN_MAX = 256;

/** Checks the shape of a message from the other side before anything trusts it. */
export function isNetMsg(x: unknown): x is NetMsg {
  if (!x || typeof x !== 'object') return false;
  const m = x as Record<string, unknown>;
  switch (m.k) {
    case 'hello':
      return typeof m.name === 'string' && (m.id === undefined || typeof m.id === 'string');
    case 'bye':
    case 'resign':
    case 'ping':
    case 'pong':
    case 'full':
      return true;
    case 'emote':
      return Number.isInteger(m.e) && (m.e as number) >= 0 && (m.e as number) < EMOTE_COUNT;
    case 'looks': {
      const l = m.looks as Record<string, unknown> | null;
      return !!l && typeof l === 'object' && [l.table, l.dice, l.bowl].every((x) => typeof x === 'string') && [l.coin, l.gem, l.stone].every((x) => x === undefined || typeof x === 'string');
    }
    case 'action': {
      const a = m.action as Record<string, unknown> | null;
      return !!a && typeof a === 'object' && typeof a.type === 'string';
    }
    case 'state': {
      const st = m.state as Record<string, unknown> | null;
      return !!st && typeof st === 'object' && typeof st.seq === 'number' && typeof st.phase === 'string' && Array.isArray(st.players);
    }
    default:
      return false;
  }
}

/**
 * Listens on `inbox`, publishes to `outbox`.
 * Both sides connect to every broker at once: whichever brokers each of them can reach, they
 * meet on a common one. Until the other side has spoken, messages go out on every broker;
 * after that only on the broker it last spoke from. `main` is false for a message that came
 * over some other broker (e.g. a stale goodbye after a broker hiccup).
 * Every packet carries an id: a message sent over several brokers is delivered only once.
 * `onMsg` returns false for a sender it turns away: that one does not choose the broker in use.
 * `onDead` is called when the MQTT library itself can't be loaded (e.g. offline).
 * `onBlink` is called when the connection to the broker in use drops, and again once it is back:
 * the other side may have got our last will meanwhile, and its messages to us may be lost.
 */
function relay(
  code: string,
  inbox: 'host' | 'guest',
  onMsg: (m: NetMsg, from: string, main: boolean) => void | false,
  onDead?: () => void,
  onBlink?: () => void,
  me = newId(),
): Relay {
  const outbox = inbox === 'host' ? 'guest' : 'host';
  const all: MqttClient[] = [];
  const ready = new Set<MqttClient>();
  let preferred: MqttClient | null = null;
  let closed = false;
  // packed (already serialised) messages waiting for the first broker
  const queue: string[] = [];
  // ids of recently seen packets, oldest first (a small LRU)
  const seen = new Set<string>();
  const pack = (m: NetMsg, to?: string) => JSON.stringify({ from: me, to, id: newId(), m });
  const publish = (c: MqttClient, p: string) => c.publish(topic(code, outbox), p, { qos: 1 });
  const targets = () => (preferred && ready.has(preferred) ? [preferred] : [...ready]);
  // the MQTT library is only downloaded when the relay is actually needed
  const lib = import('mqtt').then((x) => x.default);
  lib.catch(() => !closed && onDead?.());
  const connect = async (i: number) => {
    if (closed) return;
    const url = BROKERS[i % BROKERS.length];
    const mqtt = await lib;
    if (closed) return;
    const c = mqtt.connect(url, {
      clientId: `runefall_${me}_${i}`,
      connectTimeout: 6000,
      reconnectPeriod: 2000,
      clean: true,
      // tell the other side when this tab disappears without saying goodbye
      will: { topic: topic(code, outbox), payload: pack({ k: 'bye' }), qos: 1, retain: false },
    });
    all.push(c);
    let wasReady = false;
    c.on('connect', () => {
      c.subscribe(topic(code, inbox), { qos: 1 }, (err) => {
        if (err || closed) return;
        ready.add(c);
        while (queue.length) publish(c, queue.shift()!);
        if (wasReady && c === preferred) onBlink?.();
        wasReady = true;
      });
    });
    c.on('close', () => {
      // 'close' also comes after every failed retry: only the first one is a drop
      if (ready.delete(c) && c === preferred) onBlink?.();
    });
    c.on('message', (_t, buf) => {
      if (closed) return;
      let from: unknown, to: unknown, id: unknown, m: unknown;
      try {
        ({ from, to, id, m } = JSON.parse(buf.toString()) as Record<string, unknown>);
      } catch {
        return; // not ours
      }
      if (typeof from !== 'string' || from === me || !isNetMsg(m)) return;
      // guests of one room share a topic: this one is for somebody else
      if (typeof to === 'string' && to !== me) return;
      // the same packet over a second broker (or a QoS 1 redelivery): drop it. Goodbyes are
      // exempt: a broker re-sends the same last-will packet after each of its own blinks.
      if (typeof id === 'string' && m.k !== 'bye') {
        const key = `${from}:${id}`;
        if (seen.has(key)) return;
        seen.add(key);
        if (seen.size > SEEN_MAX) seen.delete(seen.values().next().value as string);
      }
      const main = !preferred || preferred === c;
      const was = preferred;
      if (m.k !== 'bye') preferred = c;
      if (onMsg(m, from, main) === false) preferred = was;
    });
    // an unreachable broker keeps retrying quietly in the background (reconnectPeriod)
    c.on('error', () => undefined);
  };
  BROKERS.forEach((_, i) => void connect(i).catch(() => undefined));
  return {
    forget() {
      preferred = null;
    },
    send(m, to, everywhere) {
      if (closed) return;
      const p = pack(m, to);
      const t = everywhere ? [...ready] : targets();
      if (t.length) t.forEach((c) => publish(c, p));
      else queue.push(p);
    },
    close() {
      if (closed) return;
      const p = pack({ k: 'bye' });
      targets().forEach((c) => publish(c, p));
      closed = true;
      const cs = [...all];
      setTimeout(() => cs.forEach((c) => c.end(true)), 300);
    },
  };
}

type PeerCtor = typeof Peer;
let peerLib: Promise<PeerCtor> | null = null;
/** PeerJS is only needed for online play: load it on demand so it stays out of the main bundle. */
const loadPeer = () => {
  peerLib ??= import('peerjs').then((m) => m.default);
  // a failed download (e.g. offline) may succeed on the next attempt
  peerLib.catch(() => (peerLib = null));
  return peerLib;
};
const noLib = () => t('net.noLib');

export interface Link {
  send(m: NetMsg): void;
  close(): void;
}

export interface HostHandlers {
  onOpen(code: string): void;
  onGuest(name: string): void;
  onMsg(m: NetMsg): void;
  onGuestLeft(): void;
  onError(e: string): void;
}

/** How long a silent guest keeps its seat once somebody else asks for it. */
const SEAT_CHECK = 5000;
/** How long a guest whose direct link dropped keeps asking for its game back. */
const REJOIN_FOR = 120000;

/** A direct link silent for this long is dead. The host waits longer: the guest is the one who comes back. */
const GUEST_SILENCE = 5000;
const HOST_SILENCE = 12000;

/**
 * Calls `onDead` when a direct link stays cut. PeerJS waits for the browser to give the link up, which can
 * take over a minute ('disconnected' all that time); a short blink heals by itself.
 */
function watchLink(c: DataConnection, silence: number, onDead: () => void) {
  const pc = (c as { peerConnection?: RTCPeerConnection }).peerConnection;
  let timer: ReturnType<typeof setTimeout> | undefined;
  pc?.addEventListener('iceconnectionstatechange', () => {
    clearTimeout(timer);
    if (pc.iceConnectionState === 'disconnected') timer = setTimeout(onDead, silence);
  });
}

/** Somebody at the host's table, or asking for the seat. `conn` is null over the relay. */
interface Guest {
  id: string;
  name: string;
  conn: DataConnection | null;
}

export function host(h: HostHandlers, wantedCode?: string): Link {
  let code = wantedCode ?? makeCode();
  let Ctor: PeerCtor;
  let peer: Peer | undefined;
  let closed = false;
  let rel: Relay | null = null;
  let relCode = '';
  /** The last state sent over the relay, to repeat after a connection blink. */
  let lastState: NetMsg | null = null;
  /** The code already shown to the player (the room is open under it): it never changes after that. */
  let shown = false;
  /**
   * PeerJS lost this code to someone else after the room was shown: new guests come over the relay
   * only. A direct game already running on the old peer goes on; the peer is dropped when it ends.
   */
  let relayOnly = false;
  const dropPeer = (p: Peer) => {
    p.destroy();
    if (peer === p) peer = undefined;
  };

  const listenRelay = () => {
    // PeerJS re-emits 'open' after every reconnect to its broker: keep the relay that already
    // listens for this code (closing it would tell a relay guest that the host left)
    if (rel && relCode === code) return;
    rel?.close();
    relCode = code;
    rel = relay(code, 'host', onRelay, () => h.onError(noLib()), () => {
      // the guest may think the host is gone: any state tells it otherwise
      if (seat && !seat.conn && lastState) rel?.send(lastState, seat.id);
    });
  };
  /** Shows the code and listens on the relay. Also used when PeerJS can't reach its broker. */
  const openRoom = () => {
    if (closed) return;
    clearTimeout(peerTimer);
    listenRelay();
    shown = true;
    h.onOpen(code);
  };
  // the PeerJS broker normally answers in a second or two; if it doesn't, a relay guest can still join
  const peerTimer = setTimeout(() => !peer?.open && openRoom(), 8000);
  /** The guest who plays. Nobody else gets the seat while this one answers. */
  let seat: Guest | null = null;
  /** The last guest seated: one that comes back after a false goodbye is let in again. */
  let lastGuest: Guest | null = null;
  /** Somebody else asked for the seat; they get it if the seated guest stays silent. */
  let asking: Guest | null = null;
  let seatTimer: ReturnType<typeof setTimeout> | undefined;

  const tell = (g: Guest, m: NetMsg, everywhere = false) => {
    if (!g.conn) rel?.send(m, g.id, everywhere);
    else if (g.conn.open) g.conn.send(m);
  };
  const stopAsking = () => {
    clearTimeout(seatTimer);
    asking = null;
  };
  const refuse = (g: Guest) => {
    tell(g, { k: 'full' }, true);
    // let the answer out first
    if (g.conn) setTimeout(() => g.conn?.close(), 1000);
  };
  const seatGuest = (g: Guest) => {
    if (asking?.id === g.id) stopAsking();
    const old = seat;
    seat = lastGuest = g;
    if (old?.conn && old.conn !== g.conn) old.conn.close();
    h.onGuest(g.name);
  };
  /** The one asking takes over. It may be on another broker than the previous guest. */
  const seatAsking = () => {
    const g = asking!;
    rel?.forget();
    seatGuest(g);
  };
  /** Somebody says hello. False when the seat is not theirs (yet). */
  const claim = (g: Guest): boolean => {
    if (!seat || seat.id === g.id) {
      seatGuest(g);
      return true;
    }
    // the seated guest may be long gone without a goodbye (e.g. the page was reloaded): ask it.
    // After a second reload the latest one asking counts.
    const checking = !!asking;
    asking = g;
    if (!checking) {
      tell(seat, { k: 'ping' }, true);
      seatTimer = setTimeout(() => !closed && seatAsking(), SEAT_CHECK);
    }
    return false;
  };
  /** The seated guest spoke: whoever asked for the seat is turned away. */
  const seatAlive = () => {
    if (!asking) return;
    const g = asking;
    stopAsking();
    refuse(g);
  };
  const guestLeft = () => {
    seat = null;
    if (asking) seatAsking();
    else h.onGuestLeft();
  };

  const onRelay = (m: NetMsg, from: string, main: boolean): void | false => {
    if (closed) return;
    if (m.k === 'hello') return claim({ id: from, name: m.name, conn: null }) ? undefined : false;
    // the same guest still talking after a false goodbye (its broker connection blinked): take it back
    if (!seat && m.k === 'action' && lastGuest?.id === from) seatGuest({ ...lastGuest, conn: null });
    if (!seat || seat.id !== from || seat.conn) {
      // lost the seat while it was silent, and does not know yet
      if (seat && seat.id !== from && m.k === 'action') rel?.send({ k: 'full' }, from, true);
      return false;
    }
    if (m.k === 'bye') {
      if (main) guestLeft();
      return;
    }
    seatAlive();
    if (m.k !== 'pong') h.onMsg(m);
  };

  // `p` is the peer these handlers belong to: events from a replaced peer are ignored
  const wire = (p: Peer) => {
    p.on('open', () => {
      if (p !== peer) return;
      openRoom();
    });
    p.on('connection', (c) => {
      if (p !== peer || closed) return;
      const id = newId();
      // sent right after hello, so it may come before the seat is given
      let looks: NetMsg | null = null;
      // closing it runs the 'close' handler below
      c.on('open', () => watchLink(c, HOST_SILENCE, () => c.close()));
      c.on('data', (m) => {
        if (closed || !isNetMsg(m)) return;
        if (m.k === 'hello') {
          claim({ id: m.id ?? id, name: m.name, conn: c });
          return;
        }
        if (seat?.conn !== c) {
          if (m.k === 'looks') looks = m;
          return;
        }
        if (m.k === 'bye') return guestLeft();
        seatAlive();
        if (looks && m.k !== 'looks') h.onMsg(looks);
        looks = null;
        if (m.k !== 'pong') h.onMsg(m);
      });
      c.on('close', () => {
        if (asking?.conn === c) stopAsking();
        if (seat?.conn === c && !closed) guestLeft();
        // relay-only host: the direct game that kept this peer alive is over
        if (relayOnly && !seat?.conn) dropPeer(p);
      });
    });
    p.on('error', (e) => {
      if (p !== peer || closed) return;
      if (e.type === 'unavailable-id') {
        if (wantedCode) return h.onError(describe(e.type, e.message));
        if (shown) {
          // the room already opened over the relay under this code (the broker was slow, or the
          // code was lost on a reconnect) and the guest may have it: keep the code and take new
          // guests over the relay only. A direct game in progress keeps its peer until it ends.
          relayOnly = true;
          if (!seat?.conn?.open) dropPeer(p);
          return;
        }
        // someone already uses this code: quietly pick another one
        p.destroy();
        code = makeCode();
        peer = new Ctor(PREFIX + code, PEER_OPTS);
        wire(peer);
      } else if (e.type !== 'peer-unavailable') {
        // broker or WebRTC trouble (network, server/socket errors, no WebRTC): the room still
        // works over the relay, so open it there instead of failing
        openRoom();
      }
    });
    p.on('disconnected', () => {
      if (p === peer && !p.destroyed && !closed && !relayOnly) p.reconnect();
    });
  };
  loadPeer().then(
    (P) => {
      if (closed) return;
      Ctor = P;
      peer = new Ctor(PREFIX + code, PEER_OPTS);
      wire(peer);
    },
    // no PeerJS (e.g. the chunk failed to download): the relay alone may still work
    () => openRoom(),
  );
  return {
    send(m) {
      if (!seat) return;
      if (m.k === 'state') lastState = m;
      tell(seat, m);
    },
    close() {
      closed = true;
      clearTimeout(peerTimer);
      clearTimeout(seatTimer);
      if (seat?.conn) tell(seat, { k: 'bye' });
      rel?.close();
      // let the goodbye (and a resign just before it) out first
      setTimeout(() => peer?.destroy(), 300);
    },
  };
}

function describe(type: string, message: string) {
  switch (type) {
    case 'peer-unavailable':
      return t('net.noRoom');
    case 'network':
    case 'server-error':
    case 'socket-error':
    case 'socket-closed':
      return t('net.noServer');
    case 'browser-incompatible':
      return t('net.noWebrtc');
    case 'webrtc':
      return t('net.noDirect');
    default:
      return message;
  }
}

export interface GuestHandlers {
  onOpen(): void;
  onStatus?(text: string): void;
  onMsg(m: NetMsg): void;
  onClose(): void;
  onError(e: string): void;
}

export function join(code: string, name: string, h: GuestHandlers): Link {
  code = normalizeCode(code);
  let peer: Peer | null = null;
  let conn: DataConnection | null = null;
  let via: 'rtc' | 'relay' | null = null;
  let rel: Relay | null = null;
  let done = false;
  /** Who we are for the host, the same over a direct link and over the relay. */
  const me = newId();
  let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
  // relay handshake: hello repeats until the host answers, then gives up after a while
  let hello: ReturnType<typeof setInterval> | undefined;
  let noAnswer: ReturnType<typeof setTimeout> | undefined;

  // Direct link failed or is too slow: go through the relay instead. `silent` is the error shown
  // when the host never answers there either. `rejoin`: a running direct game lost its link.
  const useRelay = (silent = t('net.hostSilent'), rejoin = false) => {
    if (done || (rejoin ? via !== 'rtc' : via)) return;
    clearTimeout(fallbackTimer);
    via = 'relay';
    try {
      conn?.close();
    } catch {
      /* ignore */
    }
    peer?.destroy();
    if (rejoin) h.onClose();
    h.onStatus?.(t(rejoin ? 'net.rejoining' : 'net.viaServer'));
    let opened = false;
    // the host may not be listening yet: say hello again until it answers
    hello = setInterval(() => !opened && !done && rel?.send({ k: 'hello', name }), 2500);
    noAnswer = setTimeout(() => {
      clearInterval(hello);
      if (opened || done) return;
      if (rejoin) h.onStatus?.(t('net.hostLost'));
      else h.onError(silent);
    }, rejoin ? REJOIN_FOR : 20000);
    rel = relay(code, 'guest', (m, _from, main) => {
      if (done) return;
      if (m.k === 'bye') return main ? h.onClose() : undefined;
      if (m.k === 'ping') return rel?.send({ k: 'pong' });
      if (m.k === 'full') return turnedAway();
      if (!opened) {
        opened = true;
        clearInterval(hello);
        clearTimeout(noAnswer);
        h.onOpen();
      }
      h.onMsg(m);
    }, () => {
      if (done) return;
      done = true;
      clearInterval(hello);
      clearTimeout(noAnswer);
      h.onError(noLib());
    }, () => {
      // the host may have let this guest go: join again, it answers with the current state
      if (opened && !done) rel?.send({ k: 'hello', name });
    }, me);
    rel.send({ k: 'hello', name });
  };

  /** Somebody else has the seat. */
  const turnedAway = () => {
    close();
    h.onError(t('net.full'));
  };
  const close = () => {
    if (done) return;
    done = true;
    clearTimeout(fallbackTimer);
    clearInterval(hello);
    clearTimeout(noAnswer);
    if (via === 'rtc' && conn?.open) conn.send({ k: 'bye' } satisfies NetMsg);
    rel?.close();
    // let the goodbye (and a resign just before it) out first
    setTimeout(() => peer?.destroy(), 300);
  };

  const wire = (peer: Peer) => {
    // the host said goodbye: the link closing after that is no accident
    let bye = false;
    peer.on('open', () => {
      h.onStatus?.(t('net.searching'));
      conn = peer.connect(PREFIX + code, { reliable: true });
      conn.on('open', () => {
        if (via) return;
        via = 'rtc';
        clearTimeout(fallbackTimer);
        conn!.send({ k: 'hello', name, id: me } satisfies NetMsg);
        h.onOpen();
        watchLink(conn!, GUEST_SILENCE, () => !bye && useRelay(undefined, true));
      });
      conn.on('data', (d) => {
        if (via !== 'rtc' || done || !isNetMsg(d)) return;
        if (d.k === 'ping') conn?.send({ k: 'pong' } satisfies NetMsg);
        else if (d.k === 'full') turnedAway();
        else if (d.k === 'bye') {
          bye = true;
          h.onClose();
        } else h.onMsg(d);
      });
      conn.on('close', () => {
        // the same game goes on over the relay, if the host is still there
        if (via === 'rtc' && !done && !bye) useRelay(undefined, true);
      });
      conn.on('error', () => useRelay());
      const pc = (conn as unknown as { peerConnection?: RTCPeerConnection }).peerConnection;
      pc?.addEventListener('iceconnectionstatechange', () => {
        if (pc.iceConnectionState === 'checking' && !via) h.onStatus?.(t('net.found'));
        if (pc.iceConnectionState === 'failed') useRelay();
      });
      // a direct link normally opens in a second or two
      clearTimeout(fallbackTimer);
      fallbackTimer = setTimeout(() => useRelay(), 6000);
    });
    peer.on('error', (e) => {
      if (via === 'relay') return;
      // no such peer: the host may still be there over the relay only (its code was taken on the
      // PeerJS broker after the room opened), so ask there before saying the room does not exist
      if (e.type === 'peer-unavailable') useRelay(describe(e.type, e.message));
      else useRelay(); // broker or WebRTC trouble: the relay may still work
    });
  };
  loadPeer().then(
    (P) => {
      if (via || done) return;
      peer = new P(PEER_OPTS);
      wire(peer);
    },
    () => useRelay(),
  );
  // the PeerJS broker itself may be unreachable
  fallbackTimer = setTimeout(() => useRelay(), 8000);
  // ?relay in the address skips the direct attempt (handy for testing)
  if (new URLSearchParams(location.search).has('relay')) useRelay();
  return {
    send(m) {
      if (via === 'rtc' && conn?.open) conn.send(m);
      else if (via === 'relay') rel?.send(m);
    },
    close,
  };
}
