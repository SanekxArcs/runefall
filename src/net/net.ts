import Peer, { DataConnection } from 'peerjs';
import type { Action, GameState } from '../engine/engine';

// Online play is peer-to-peer (WebRTC). The PeerJS public broker is only used
// to introduce the two browsers; game traffic goes directly between them.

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
  | { k: 'action'; action: Action };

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
  const wire = () => {
    peer.on('open', () => h.onOpen(code));
    peer.on('connection', (c) => {
      if (conn && conn.open) {
        c.on('open', () => c.close());
        return;
      }
      conn = c;
      c.on('data', (d) => {
        const m = d as NetMsg;
        if (m.k === 'hello') h.onGuest(m.name);
        else h.onMsg(m);
      });
      c.on('close', () => {
        if (conn === c) conn = null;
        h.onGuestLeft();
      });
    });
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id' && !wantedCode) {
        // someone already uses this code: quietly pick another one
        peer.destroy();
        code = makeCode();
        peer = new Peer(PREFIX + code, PEER_OPTS);
        wire();
      } else h.onError(describe(e.type, e.message));
    });
    peer.on('disconnected', () => {
      if (!peer.destroyed && !closed) peer.reconnect();
    });
  };
  wire();
  return {
    send(m) {
      if (conn?.open) conn.send(m);
    },
    close() {
      closed = true;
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
  const peer = new Peer(PEER_OPTS);
  let conn: DataConnection | null = null;
  let opened = false;
  // a link that never opens usually means the two networks can't reach each other
  const timer = setTimeout(() => {
    if (!opened && !peer.destroyed)
      h.onError(
        'Кімнату знайдено, але браузери не можуть зʼєднатися напряму (так буває, коли ви в різних мережах, напр. мобільний інтернет). Спробуйте обоє підключитися до однієї Wi-Fi мережі.',
      );
  }, 20000);
  peer.on('open', () => {
    h.onStatus?.('Шукаю кімнату…');
    conn = peer.connect(PREFIX + normalizeCode(code), { reliable: true });
    conn.on('open', () => {
      opened = true;
      clearTimeout(timer);
      conn!.send({ k: 'hello', name } satisfies NetMsg);
      h.onOpen();
    });
    conn.on('data', (d) => h.onMsg(d as NetMsg));
    conn.on('close', () => h.onClose());
    conn.on('error', (e) => h.onError(describe('webrtc', String(e))));
    // ICE progress: lets the lobby say what is happening
    const pc = (conn as unknown as { peerConnection?: RTCPeerConnection }).peerConnection;
    pc?.addEventListener('iceconnectionstatechange', () => {
      if (pc.iceConnectionState === 'checking') h.onStatus?.('Кімнату знайдено, зʼєдную браузери…');
      if (pc.iceConnectionState === 'failed') {
        clearTimeout(timer);
        h.onError(describe('webrtc', ''));
      }
    });
  });
  peer.on('error', (e) => {
    clearTimeout(timer);
    h.onError(describe(e.type, e.message));
  });
  return {
    send(m) {
      if (conn?.open) conn.send(m);
    },
    close() {
      clearTimeout(timer);
      peer.destroy();
    },
  };
}
