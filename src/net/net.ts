import type { MqttClient } from 'mqtt';
import type Peer from 'peerjs';
import type { DataConnection } from 'peerjs';
import type { Action, GameState } from '../engine/engine';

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

export type NetMsg =
  | { k: 'hello'; name: string }
  | { k: 'state'; state: GameState }
  | { k: 'action'; action: Action }
  | { k: 'bye' };

// ---------- relay (fallback transport) ----------

const BROKERS = ['wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt', 'wss://test.mosquitto.org:8081/mqtt'];
const topic = (code: string, box: 'host' | 'guest') => `runefall-duel/v1/${code}/${box}`;
const newId = () => Math.random().toString(36).slice(2, 10);

interface Relay {
  send(m: NetMsg): void;
  close(): void;
}

/** Checks the shape of a message from the other side before anything trusts it. */
export function isNetMsg(x: unknown): x is NetMsg {
  if (!x || typeof x !== 'object') return false;
  const m = x as Record<string, unknown>;
  switch (m.k) {
    case 'hello':
      return typeof m.name === 'string';
    case 'bye':
      return true;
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
 */
function relay(code: string, inbox: 'host' | 'guest', onMsg: (m: NetMsg, from: string, main: boolean) => void): Relay {
  const me = newId();
  const outbox = inbox === 'host' ? 'guest' : 'host';
  const all: MqttClient[] = [];
  const ready = new Set<MqttClient>();
  let preferred: MqttClient | null = null;
  let closed = false;
  const queue: NetMsg[] = [];
  const pack = (m: NetMsg) => JSON.stringify({ from: me, m });
  const publish = (c: MqttClient, m: NetMsg) => c.publish(topic(code, outbox), pack(m), { qos: 1 });
  const targets = () => (preferred && ready.has(preferred) ? [preferred] : [...ready]);
  // the MQTT library is only downloaded when the relay is actually needed
  const lib = import('mqtt').then((x) => x.default);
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
    c.on('connect', () => {
      c.subscribe(topic(code, inbox), { qos: 1 }, (err) => {
        if (err || closed) return;
        ready.add(c);
        while (queue.length) publish(c, queue.shift()!);
      });
    });
    c.on('close', () => ready.delete(c));
    c.on('message', (_t, buf) => {
      if (closed) return;
      let from: unknown, m: unknown;
      try {
        ({ from, m } = JSON.parse(buf.toString()) as { from: unknown; m: unknown });
      } catch {
        return; // not ours
      }
      if (typeof from !== 'string' || from === me || !isNetMsg(m)) return;
      const main = !preferred || preferred === c;
      if (m.k !== 'bye') preferred = c;
      onMsg(m, from, main);
    });
    // an unreachable broker keeps retrying quietly in the background (reconnectPeriod)
    c.on('error', () => undefined);
  };
  BROKERS.forEach((_, i) => void connect(i));
  return {
    send(m) {
      if (closed) return;
      const t = targets();
      if (t.length) t.forEach((c) => publish(c, m));
      else queue.push(m);
    },
    close() {
      if (closed) return;
      targets().forEach((c) => publish(c, { k: 'bye' }));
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
const NO_LIB = 'Не вдалося завантажити модуль мережевої гри. Перевір інтернет і спробуй ще раз.';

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

export function host(h: HostHandlers, wantedCode?: string): Link {
  let code = wantedCode ?? makeCode();
  let Ctor: PeerCtor;
  let peer: Peer;
  let closed = false;
  let conn: DataConnection | null = null;
  // which transport the current guest uses
  let via: 'rtc' | 'relay' | null = null;
  let relayGuest: string | null = null;
  let rel: Relay | null = null;
  let relCode = '';

  const listenRelay = () => {
    // PeerJS re-emits 'open' after every reconnect to its broker: keep the relay that already
    // listens for this code (closing it would tell a relay guest that the host left)
    if (rel && relCode === code) return;
    rel?.close();
    relCode = code;
    rel = relay(code, 'host', onRelay);
  };
  let lastGuest: { id: string; name: string } | null = null;
  const onRelay = (m: NetMsg, from: string, main: boolean) => {
    if (closed) return;
    if (m.k === 'hello') {
      if (via === 'rtc' && conn?.open) return; // already playing over a direct link
      via = 'relay';
      relayGuest = from;
      lastGuest = { id: from, name: m.name };
      h.onGuest(m.name);
      return;
    }
    // the same guest still talking after a false goodbye (its broker connection blinked): take it back
    if (!via && m.k === 'action' && lastGuest?.id === from) {
      via = 'relay';
      relayGuest = from;
      h.onGuest(lastGuest.name);
    }
    if (from !== relayGuest) return;
    if (m.k === 'bye') {
      if (!main) return;
      if (via === 'relay') {
        via = null;
        relayGuest = null;
        h.onGuestLeft();
      }
    } else h.onMsg(m);
  };

  const wire = () => {
    peer.on('open', () => {
      listenRelay();
      h.onOpen(code);
    });
    peer.on('connection', (c) => {
      if (conn && conn.open) {
        c.on('open', () => c.close());
        return;
      }
      conn = c;
      c.on('data', (m) => {
        if (closed || !isNetMsg(m)) return;
        if (m.k === 'hello') {
          via = 'rtc';
          h.onGuest(m.name);
        } else h.onMsg(m);
      });
      c.on('close', () => {
        if (conn === c) conn = null;
        if (via === 'rtc' && !closed) {
          via = null;
          h.onGuestLeft();
        }
      });
    });
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id' && !wantedCode) {
        // someone already uses this code: quietly pick another one
        peer.destroy();
        code = makeCode();
        peer = new Ctor(PREFIX + code, PEER_OPTS);
        wire();
      } else if (e.type === 'peer-unavailable' || e.type === 'network' || e.type === 'disconnected') {
        // broker hiccups: the room still works over the relay
      } else h.onError(describe(e.type, e.message));
    });
    peer.on('disconnected', () => {
      if (!peer.destroyed && !closed) peer.reconnect();
    });
  };
  loadPeer().then(
    (P) => {
      if (closed) return;
      Ctor = P;
      peer = new Ctor(PREFIX + code, PEER_OPTS);
      wire();
    },
    () => !closed && h.onError(NO_LIB),
  );
  return {
    send(m) {
      if (via === 'rtc' && conn?.open) conn.send(m);
      else if (via === 'relay') rel?.send(m);
    },
    close() {
      closed = true;
      rel?.close();
      peer?.destroy();
    },
  };
}

function describe(type: string, message: string) {
  switch (type) {
    case 'peer-unavailable':
      return 'Кімнати з таким кодом немає. Перевір код і чи господар ще чекає на екрані з кодом.';
    case 'network':
    case 'server-error':
    case 'socket-error':
    case 'socket-closed':
      return 'Немає звʼязку з сервером знайомств. Перевір інтернет і спробуй ще раз.';
    case 'browser-incompatible':
      return 'Цей браузер не підтримує гру по мережі. Спробуй Chrome, Edge, Firefox або Safari.';
    case 'webrtc':
      return 'Не вдалося зʼєднати браузери напряму. Спробуйте обоє одну Wi-Fi мережу.';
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
  let fallbackTimer: ReturnType<typeof setTimeout> | undefined;

  // Direct link failed or is too slow: go through the relay instead.
  const useRelay = () => {
    if (via || done) return;
    clearTimeout(fallbackTimer);
    via = 'relay';
    try {
      conn?.close();
    } catch {
      /* ignore */
    }
    peer?.destroy();
    h.onStatus?.('Напряму не вийшло, підключаюсь через сервер…');
    let opened = false;
    // the host may not be listening yet: say hello again until it answers
    const hello = setInterval(() => !opened && !done && rel?.send({ k: 'hello', name }), 2500);
    const noAnswer = setTimeout(() => {
      clearInterval(hello);
      if (!opened && !done) h.onError('Господар не відповідає. Перевір, що він ще на екрані з кодом, і спробуй ще раз.');
    }, 20000);
    rel = relay(code, 'guest', (m, _from, main) => {
      if (done) return;
      if (m.k === 'bye') return main ? h.onClose() : undefined;
      if (!opened) {
        opened = true;
        clearInterval(hello);
        clearTimeout(noAnswer);
        h.onOpen();
      }
      h.onMsg(m);
    });
    rel.send({ k: 'hello', name });
  };

  const wire = (peer: Peer) => {
    peer.on('open', () => {
      h.onStatus?.('Шукаю кімнату…');
      conn = peer.connect(PREFIX + code, { reliable: true });
      conn.on('open', () => {
        if (via) return;
        via = 'rtc';
        clearTimeout(fallbackTimer);
        conn!.send({ k: 'hello', name } satisfies NetMsg);
        h.onOpen();
      });
      conn.on('data', (d) => {
        if (via === 'rtc' && !done && isNetMsg(d)) h.onMsg(d);
      });
      conn.on('close', () => {
        if (via === 'rtc' && !done) h.onClose();
      });
      conn.on('error', () => useRelay());
      const pc = (conn as unknown as { peerConnection?: RTCPeerConnection }).peerConnection;
      pc?.addEventListener('iceconnectionstatechange', () => {
        if (pc.iceConnectionState === 'checking' && !via) h.onStatus?.('Кімнату знайдено, зʼєдную браузери…');
        if (pc.iceConnectionState === 'failed') useRelay();
      });
      // a direct link normally opens in a second or two
      clearTimeout(fallbackTimer);
      fallbackTimer = setTimeout(useRelay, 6000);
    });
    peer.on('error', (e) => {
      if (via === 'relay') return;
      if (e.type === 'peer-unavailable') {
        clearTimeout(fallbackTimer);
        done = true;
        h.onError(describe(e.type, e.message));
      } else useRelay(); // broker or WebRTC trouble: the relay may still work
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
  fallbackTimer = setTimeout(useRelay, 8000);
  // ?relay in the address skips the direct attempt (handy for testing)
  if (new URLSearchParams(location.search).has('relay')) useRelay();
  return {
    send(m) {
      if (via === 'rtc' && conn?.open) conn.send(m);
      else if (via === 'relay') rel?.send(m);
    },
    close() {
      done = true;
      clearTimeout(fallbackTimer);
      rel?.close();
      peer?.destroy();
    },
  };
}
