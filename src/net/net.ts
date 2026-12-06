import type { MqttClient } from 'mqtt';
import Peer, { DataConnection } from 'peerjs';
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

/** Listens on `inbox`, publishes to `outbox`. Tries the brokers in turn until one answers. */
function relay(
  code: string,
  inbox: 'host' | 'guest',
  onMsg: (m: NetMsg, from: string) => void,
  onReady?: () => void,
): Relay {
  const me = newId();
  const outbox = inbox === 'host' ? 'guest' : 'host';
  let client: MqttClient | null = null;
  let closed = false;
  let ready = false;
  const queue: NetMsg[] = [];
  const pack = (m: NetMsg) => JSON.stringify({ from: me, m });
  // the MQTT library is only downloaded when the relay is actually needed
  const lib = import('mqtt').then((x) => x.default);
  const start = async (i: number) => {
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
    client = c;
    let connected = false;
    const giveUp = setTimeout(() => {
      if (!connected && !closed) {
        c.end(true);
        void start(i + 1);
      }
    }, 7000);
    c.on('connect', () => {
      connected = true;
      clearTimeout(giveUp);
      c.subscribe(topic(code, inbox), { qos: 1 }, () => {
        ready = true;
        while (queue.length) c.publish(topic(code, outbox), pack(queue.shift()!), { qos: 1 });
        onReady?.();
      });
    });
    c.on('message', (_t, buf) => {
      try {
        const { from, m } = JSON.parse(buf.toString()) as { from: string; m: NetMsg };
        if (from !== me) onMsg(m, from);
      } catch {
        /* not ours */
      }
    });
  };
  void start(0);
  return {
    send(m) {
      if (ready && client) client.publish(topic(code, outbox), pack(m), { qos: 1 });
      else queue.push(m);
    },
    close() {
      if (closed) return;
      if (ready && client) client.publish(topic(code, outbox), pack({ k: 'bye' }), { qos: 1 });
      closed = true;
      const c = client;
      setTimeout(() => c?.end(true), 300);
    },
  };
}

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
  let peer = new Peer(PREFIX + code, PEER_OPTS);
  let closed = false;
  let conn: DataConnection | null = null;
  // which transport the current guest uses
  let via: 'rtc' | 'relay' | null = null;
  let relayGuest: string | null = null;
  let rel: Relay | null = null;

  const listenRelay = () => {
    rel?.close();
    rel = relay(code, 'host', (m, from) => {
      if (m.k === 'hello') {
        if (via === 'rtc' && conn?.open) return; // already playing over a direct link
        via = 'relay';
        relayGuest = from;
        h.onGuest(m.name);
      } else if (from !== relayGuest) return;
      else if (m.k === 'bye') {
        if (via === 'relay') {
          via = null;
          relayGuest = null;
          h.onGuestLeft();
        }
      } else h.onMsg(m);
    });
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
      c.on('data', (d) => {
        const m = d as NetMsg;
        if (m.k === 'hello') {
          via = 'rtc';
          h.onGuest(m.name);
        } else h.onMsg(m);
      });
      c.on('close', () => {
        if (conn === c) conn = null;
        if (via === 'rtc') {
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
        peer = new Peer(PREFIX + code, PEER_OPTS);
        wire();
      } else if (e.type === 'peer-unavailable' || e.type === 'network' || e.type === 'disconnected') {
        // broker hiccups: the room still works over the relay
      } else h.onError(describe(e.type, e.message));
    });
    peer.on('disconnected', () => {
      if (!peer.destroyed && !closed) peer.reconnect();
    });
  };
  wire();
  return {
    send(m) {
      if (via === 'rtc' && conn?.open) conn.send(m);
      else if (via === 'relay') rel?.send(m);
    },
    close() {
      closed = true;
      rel?.close();
      peer.destroy();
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
  const peer = new Peer(PEER_OPTS);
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
    peer.destroy();
    h.onStatus?.('Напряму не вийшло, підключаюсь через сервер…');
    let opened = false;
    // the host may not be listening yet: say hello again until it answers
    const hello = setInterval(() => !opened && !done && rel?.send({ k: 'hello', name }), 2500);
    const noAnswer = setTimeout(() => {
      clearInterval(hello);
      if (!opened && !done) h.onError('Господар не відповідає. Перевір, що він ще на екрані з кодом, і спробуй ще раз.');
    }, 20000);
    rel = relay(code, 'guest', (m) => {
      if (m.k === 'bye') return h.onClose();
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
      if (via === 'rtc') h.onMsg(d as NetMsg);
    });
    conn.on('close', () => {
      if (via === 'rtc') h.onClose();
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
      peer.destroy();
    },
  };
}
