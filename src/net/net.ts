import Peer, { DataConnection } from 'peerjs';
import type { Action, GameState } from '../engine/engine';

// Online play is peer-to-peer (WebRTC). The PeerJS public broker is only used
// to introduce the two browsers; game traffic goes directly between them.

const PREFIX = 'runefall-duel-';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const makeCode = () =>
  Array.from({ length: 5 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');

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
  const code = wantedCode ?? makeCode();
  const peer = new Peer(PREFIX + code, { debug: 0 });
  let conn: DataConnection | null = null;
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
    if (e.type === 'unavailable-id') h.onError('This room code is taken, try again.');
    else h.onError(e.message);
  });
  peer.on('disconnected', () => {
    if (!peer.destroyed) peer.reconnect();
  });
  return {
    send(m) {
      if (conn?.open) conn.send(m);
    },
    close() {
      peer.destroy();
    },
  };
}

export interface GuestHandlers {
  onOpen(): void;
  onMsg(m: NetMsg): void;
  onClose(): void;
  onError(e: string): void;
}

export function join(code: string, name: string, h: GuestHandlers): Link {
  const peer = new Peer({ debug: 0 });
  let conn: DataConnection | null = null;
  peer.on('open', () => {
    conn = peer.connect(PREFIX + code.trim().toUpperCase(), { reliable: true });
    conn.on('open', () => {
      conn!.send({ k: 'hello', name } satisfies NetMsg);
      h.onOpen();
    });
    conn.on('data', (d) => h.onMsg(d as NetMsg));
    conn.on('close', () => h.onClose());
  });
  peer.on('error', (e) => {
    if (e.type === 'peer-unavailable') h.onError('No game with this code. Check the code and that the host is waiting.');
    else h.onError(e.message);
  });
  return {
    send(m) {
      if (conn?.open) conn.send(m);
    },
    close() {
      peer.destroy();
    },
  };
}
