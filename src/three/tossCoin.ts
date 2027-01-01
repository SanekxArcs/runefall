import * as THREE from 'three';
import { sfx } from '../ui/sound';
import type { CoinId } from './coinLooks';
import { COIN_H, COIN_R, buildCoin } from './coins';
import { COIN_SCALE as S } from './layout';
import { contactShadowTexture } from './props';
import { disposeTree } from './textures';
import { ease } from './tween';

// The coin that decides who goes first. It is tossed over the middle of the match table in a close-up:
// flicked into the air, spinning end over end, then bouncing and rattling flat. After a moment to read
// the result it is laid on the side of whoever won, while the camera pulls back to the whole table,
// and it stays there for the rest of the game.

/** Which face is up. 0: the bust, 1: the cross. */
export type CoinFace = 0 | 1;

// the toss, in seconds
const DELAY = 0.35;
const AIR = 1.25;
const PEAK = 3.1;
const BOUNCE = 0.32;
const WOBBLE = 1.5;
/** From the coin lying on the table to the moment it has come to rest. */
export const TOSS_S = DELAY + AIR + BOUNCE + WOBBLE;
/** How long the result is read before the coin is taken to its side. */
export const HOLD_S = 1;
/** The camera pulls back to the whole table. */
export const PULL_S = 1.5;
/** The coin lands as the camera arrives, and then settles for a moment. */
const FLY_S = 1.4;
const SETTLE_S = 0.3;
/** About how many times wider the view gets on the way. */
const WIDENS = 4;
/** With reduced motion: the coin just lies there with the result up, then the whole table shows. */
const STILL_S = 0.5;
const STILL_HOLD_S = 1.6;

/** When the coin is handed over, in ms after the toss began. */
export const handOverMs = (reduced: boolean) => (reduced ? STILL_S + STILL_HOLD_S : TOSS_S + HOLD_S) * 1000;

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const H = COIN_H;
const R = COIN_R;

export interface Pose {
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
}

const turnedOver = (halfTurns: number) => new THREE.Quaternion().setFromAxisAngle(X, Math.PI * halfTurns);
// the art of the bust points to +x; turning the coin over (around x) leaves the cross pointing to -x
const upright = (up: CoinFace) => (up === 0 ? Math.PI / 2 : -Math.PI / 2);

/**
 * The toss `t` seconds in, for a coin of radius 1 over the origin, seen from +z. At TOSS_S it lies
 * flat with `up` on top.
 */
export function tossPose(t: number, up: CoinFace): Pose {
  const halfTurns = up === 0 ? 10 : 9;
  let flip = new THREE.Quaternion();
  const tilt = new THREE.Quaternion();
  const pos = new THREE.Vector3(0, H / 2, 0);
  // the coin turns a little as it flies and ends almost upright for the viewer
  const end = upright(up) - 0.27;
  let yaw = end - 0.9;
  if (t < DELAY) {
    // resting on the cloth, waiting for the flick
    pos.set(-0.25, H / 2, 1.1);
  } else if (t < DELAY + AIR) {
    const u = (t - DELAY) / AIR;
    pos.set(-0.25 + u * 0.35, H / 2 + 4 * PEAK * u * (1 - u), 1.1 - u * 1.05);
    flip = turnedOver(halfTurns * u);
    yaw += u * 0.9;
  } else {
    flip = turnedOver(halfTurns);
    yaw = end;
    const b = t - DELAY - AIR;
    pos.set(0.1, H / 2, 0.05);
    if (b < BOUNCE) {
      const u = b / BOUNCE;
      pos.y += 0.38 * 4 * u * (1 - u);
      tilt.setFromAxisAngle(Z, 0.35 * Math.sin(u * Math.PI));
    } else {
      // the rattle: the tilt dies away while the wobble spins faster and faster
      const w = Math.min(1, (b - BOUNCE) / WOBBLE);
      const a = 0.28 * Math.pow(1 - w, 1.6);
      const phase = 6 * Math.pow(w, 0.5) * Math.PI * 2;
      tilt.setFromAxisAngle(new THREE.Vector3(Math.cos(phase), 0, Math.sin(phase)), a);
      pos.y = H / 2 + Math.sin(a) * R;
    }
  }
  const q = new THREE.Quaternion().setFromAxisAngle(Y, yaw);
  return { pos, quat: tilt.multiply(q).multiply(flip) };
}

/** Flat with `up` on top and the art upright for a viewer at `azimuth`, a touch askew as if laid by hand. */
export function restQuat(up: CoinFace, azimuth: number) {
  return new THREE.Quaternion().setFromAxisAngle(Y, azimuth + upright(up) - 0.1).multiply(turnedOver(up));
}

/** From `from` to `to` (world units), `t` seconds after it was picked up. */
export function carryPose(t: number, from: Pose, to: Pose): Pose {
  const u = Math.min(1, t / FLY_S);
  // it moves off as the view widens, so it never leaves a narrow phone screen
  const k = (Math.pow(WIDENS, ease.inOutCubic(u)) - 1) / (WIDENS - 1);
  const pos = from.pos.clone().lerp(to.pos, k);
  // up in no hurry, down with its weight
  pos.y += 0.7 * Math.sin(Math.PI * Math.pow(u, 1.25));
  const quat = from.quat.clone().slerp(to.quat, k);
  // it leans the way it goes, and the near edge touches down first
  const dir = to.pos.clone().sub(from.pos).setY(0);
  if (dir.lengthSq() > 1e-6) {
    const axis = new THREE.Vector3().crossVectors(Y, dir.normalize());
    const s = Math.min(1, Math.max(0, (t - FLY_S) / SETTLE_S));
    const lean = u < 1 ? 0.34 * Math.sin(Math.PI * u) + 0.1 * u * u : 0.1 * (1 - s) * Math.cos(s * Math.PI * 1.5);
    quat.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, lean));
    if (u >= 1) pos.y += Math.abs(Math.sin(lean)) * S;
    else pos.y += Math.sin(0.1 * u * u) * S;
  }
  return { pos, quat };
}

/** The close-up of the toss, for the middle of the table: what it looks at, how steeply and from how far. */
export function tossShot(aspect: number) {
  // keep the coin a sensible size on narrow phones
  const pull = Math.max(1, 0.75 / aspect);
  const y = 8.2 * pull - 0.9;
  const z = 5.6 * pull;
  return { lookY: 0.9 * S, dist: Math.hypot(y, z) * S, elev: Math.atan2(y, z), fov: 34 };
}

export interface TossEvents {
  /** The coin lies still: the result may be told. */
  onLand: () => void;
  /** It is picked up and the camera starts to pull back. */
  onCarry: () => void;
  /** It lies at its place and the camera is there too. */
  onRest: () => void;
}

/** What the scene knows about the table, asked every frame. */
export interface CoinPlace {
  /** World place on the cloth on the winner's side. */
  spot: THREE.Vector3;
  azimuth: number;
}

export class TossCoin {
  /** The coin at table size; the mesh inside keeps the shape it was built with. */
  private body = new THREE.Group();
  private shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private mode: 'off' | 'toss' | 'carry' | 'rest' = 'off';
  private t = 0;
  private up: CoinFace = 0;
  private reduced = false;
  private from: Pose | null = null;
  private events: TossEvents | null = null;
  private fired = new Set<string>();

  constructor(scene: THREE.Scene, look: CoinId) {
    this.body.scale.setScalar(S);
    this.body.add(buildCoin(look));
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 1;
    this.body.visible = this.shadow.visible = false;
    scene.add(this.body, this.shadow);
  }

  /** Swaps the coin for another look, wherever it is right now. */
  setLook(look: CoinId) {
    const old = this.body.children[0];
    this.body.remove(old);
    disposeTree(old);
    this.body.add(buildCoin(look));
  }

  /** 0: the close-up of the toss, 1: the usual framing. */
  get pull() {
    if (this.all) return 1;
    if (this.mode === 'rest') return 1;
    if (this.mode !== 'carry') return this.closeup ? 0 : 1;
    return this.reduced ? 1 : ease.inOutCubic(Math.min(1, this.t / PULL_S));
  }
  private closeup = false;
  private all = false;
  /** For one unseen frame: the coin and the whole table in view, whatever is going on. */
  showAll(on: boolean) {
    this.all = on;
    this.body.visible = this.shadow.visible = on || this.mode !== 'off';
  }

  /** The camera waits over the middle of the table; no coin yet (the player is calling a side). */
  aim() {
    this.mode = 'off';
    this.closeup = true;
    this.body.visible = this.shadow.visible = false;
  }

  toss(up: CoinFace, reduced: boolean, events: TossEvents) {
    this.up = up;
    this.reduced = reduced;
    this.events = events;
    this.fired.clear();
    this.t = 0;
    this.closeup = true;
    this.mode = 'toss';
    this.body.visible = this.shadow.visible = true;
  }

  /** Ends a toss early: the coin goes to its place from wherever it is. */
  hurry() {
    if (this.mode !== 'toss') return;
    this.once('land', () => this.events?.onLand());
    this.carry();
  }

  /** Simply there (a game already under way). */
  rest(up: CoinFace) {
    this.up = up;
    this.mode = 'rest';
    this.events = null;
    this.body.visible = this.shadow.visible = true;
  }

  private carry() {
    this.from = { pos: this.body.position.clone(), quat: this.body.quaternion.clone() };
    this.mode = 'carry';
    this.t = 0;
    this.events?.onCarry();
  }

  private once(id: string, fn: () => void) {
    if (this.fired.has(id)) return;
    this.fired.add(id);
    fn();
  }

  /** Moves on by `ms` of real time; true while it is moving. */
  step(ms: number, place: CoinPlace) {
    if (this.mode === 'off') return false;
    const flat: Pose = { pos: place.spot.clone().setY((H / 2) * S), quat: restQuat(this.up, place.azimuth) };
    if (this.mode === 'rest') {
      this.put(flat);
      return false;
    }
    this.t += ms / 1000;
    if (this.mode === 'toss') this.stepToss(place.azimuth);
    else this.stepCarry(flat);
    return true;
  }

  private stepToss(azimuth: number) {
    const { t, up } = this;
    const p = tossPose(this.reduced ? TOSS_S : t, up);
    const turn = new THREE.Quaternion().setFromAxisAngle(Y, azimuth);
    this.put({ pos: p.pos.multiplyScalar(S).applyQuaternion(turn), quat: turn.clone().multiply(p.quat) });
    if (!this.reduced) {
      if (t >= DELAY) this.once('flick', () => sfx.coinFlick());
      if (t >= DELAY + AIR) this.once('land1', () => sfx.coinLand());
      if (t >= DELAY + AIR + BOUNCE) this.once('land2', () => sfx.coinLand());
      if (t >= DELAY + AIR + BOUNCE + WOBBLE * 0.55) this.once('rattle', () => sfx.coinFlick());
    }
    if (t >= (this.reduced ? STILL_S : TOSS_S))
      this.once('land', () => {
        if (this.reduced) sfx.coinLand();
        this.events?.onLand();
      });
    if (t * 1000 >= handOverMs(this.reduced)) this.carry();
  }

  private stepCarry(flat: Pose) {
    const { t } = this;
    if (this.reduced) this.put(flat);
    else {
      this.put(carryPose(t, this.from!, flat));
      if (t >= FLY_S) this.once('down', () => sfx.coinLand());
    }
    if (this.reduced || t >= Math.max(PULL_S, FLY_S + SETTLE_S)) {
      this.mode = 'rest';
      this.put(flat);
      this.events?.onRest();
      this.events = null;
    }
  }

  private put(p: Pose) {
    this.body.position.copy(p.pos);
    this.body.quaternion.copy(p.quat);
    // the higher the coin, the wider and fainter the shadow right under it
    const h = Math.max(0, p.pos.y / S - H / 2);
    this.shadow.position.set(p.pos.x, 0.016, p.pos.z);
    this.shadow.scale.setScalar(S * (2.34 + h * 0.5));
    this.shadow.material.opacity = 0.6 / (1 + h * 1.8);
  }
}
