import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { DICE, FaceKind, MAX_HP, POWERS, PowerId } from '../engine/data';
import { t as tr } from '../i18n';
import { HP_LIMIT, maxHpOf, type GameState, type ResolveEvent, type RollAnim, type Seat } from '../engine/engine';
import { clearFloats, floatText } from '../ui/fx';
import { cancelSfx, sfx, withoutSfx } from '../ui/sound';
import { BOWL_INNER_R, DIE, FACE_NORMALS, FLOOR_Y } from './physics';
import {
  DICE_SKINS,
  DiceSkinId,
  TableKind,
  applySurface,
  clearFaceCache,
  dieFaceMaps,
  disposeTree,
  glowTexture,
  runeSprite,
  tableSurface,
  tokenMaps,
} from './textures';
import {
  Motes,
  RUNE_CAST,
  RUNE_CHOSEN,
  RUNE_IDLE,
  contactShadowTexture,
  hallEnvironment,
  tableShade,
  wovenBand,
} from './props';
import { Tweens, ease } from './tween';
import {
  type Closeup,
  type Look,
  type TapMark,
  ZERO_LOOK,
  classifyGesture,
  dragLook,
  easeInOutCubic,
  easeMs,
  isDoubleTap,
  lookPan,
  lookPitch,
  lookSettled,
  stepLook,
  tapCloseup,
  toggleCloseup,
} from './cameraCtl';
import { type Looks, getGfx, getLooks, onGfx, onLooks } from '../ui/prefs';
import { GFX_PLAN, pixelRatio } from './gfx';
import { auroraTime, setAurora } from './aurora';
import { type BowlKit, bowlKit, buildBowl } from './bowls';
import { type GemKit, disposeGems, dressGem, gemKit } from './gems';
import { GEM_LOOKS, type GemId } from './gemLooks';
import { type StoneKit, buildRuneStone, disposeRuneStone, disposeStoneKit, stoneKit } from './stones';
import { type Layout, LOW_H, STACK, TALL, WIDE, coinSpot, extent, gemRows, gemSpot, tokenSpot } from './layout';
import { type CoinFace, type TossEvents, TossCoin, tossShot } from './tossCoin';

export type Focus = { kind: 'all' } | { kind: 'bowl'; seat: Seat } | { kind: 'rows' } | { kind: 'dice' };
/** Screen space (px) covered by the HUD, which the framed part of the table should avoid. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const UP = new THREE.Vector3(0, 1, 0);
/** Light positions for the seat-0 view; they rotate with the camera. */
const KEY_POS = new THREE.Vector3(-2.6, 12, 3.4);
const FILL_POS = new THREE.Vector3(5, 6, -6);
const FIRE_POS = new THREE.Vector3(-6, 3, 1);
const TOKEN_H = 0.055;
const MAX_TOKENS = 90;
/** Your side is marked warm gold, the opponent's cool steel. */

/** Phones and tablets. */
export function isSmallScreen() {
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  return Math.min(window.innerWidth, window.innerHeight) < 700 || coarse;
}

export type Mark = 'attack' | 'block' | 'gold' | 'steal' | 'target' | 'selected' | 'cursor' | null;

export interface SceneHandlers {
  onDieClick: (seat: Seat, i: number) => void;
  onTabletClick: (seat: Seat, id: PowerId) => void;
  isDieClickable: (seat: Seat, i: number) => boolean;
  /** A tap on the viewer's own bowl; true when it meant something (a throw), so no close-up. */
  onBowlTap?: () => boolean;
}

/** What the online opponent's side of the table looks like. */
export interface FoeLooks {
  seat: Seat;
  looks: Looks;
}

export interface SyncInfo {
  hp: [number, number];
  tokens: [number, number];
  marks: (seat: Seat, i: number) => Mark;
  banned: (seat: Seat, i: number) => boolean;
  chosen: (seat: Seat) => { power: PowerId; level: number } | null;
}

interface DieObj {
  mesh: THREE.Mesh;
  halo: THREE.Mesh;
  ban: THREE.Group;
  busy: number; // >0 while a scripted animation owns the die
  rollingUntil: number;
  targetPos: THREE.Vector3;
  targetQuat: THREE.Quaternion;
  visible: boolean;
  lastKey: string;
}

interface Particle {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  life: number;
  age: number;
  grow: number;
  spin: number;
}

/** A kind of spark, or the sparks of a seat's life stones. */
type Spark = 'spark' | 'blood' | 'gold' | 'steal' | 'bolt' | { gemsOf: Seat };

const faceMaterials = new Map<string, THREE.MeshStandardMaterial>();
function faceMat(kind: FaceKind, gold: boolean, skinId: DiceSkinId) {
  const key = `${skinId}:${kind}${gold}`;
  let m = faceMaterials.get(key);
  if (!m) {
    const skin = DICE_SKINS[skinId] ?? DICE_SKINS.bone;
    const { map, normalMap, orm } = dieFaceMaps(kind, gold, skinId);
    m = new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1 });
    if (skin.glow) {
      m.emissive.set('#ffffff');
      m.emissiveMap = map;
      m.emissiveIntensity = skin.glow;
    }
    if (skin.aurora) setAurora(m, { glow: 0.2, freq: 0.42, fall: 5, self: 0.5 });
    faceMaterials.set(key, m);
  }
  return m;
}
/** The six materials of die `i` (by box group) in a skin. */
export const dieMats = (i: number, skin: DiceSkinId) => GROUP_TO_FACE.map((f) => faceMat(DICE[i][f].kind, DICE[i][f].gold, skin));
/** The die materials are cached per module: drop them once their scene has freed them. */
export function resetDieMats() {
  faceMaterials.forEach((m) => m.dispose());
  faceMaterials.clear();
  clearFaceCache();
}
// Box geometry groups: +x, -x, +y, -y, +z, -z. DICE face order: front(+z), back(-z), right(+x), left(-x), top(+y), bottom(-y).
const GROUP_TO_FACE = [2, 3, 4, 5, 0, 1];

// Battle timings (ms at 1x speed) shared by playEvent and sceneLandMs().
const GOLD_COIN = { delay: 200, dur: 560, step: 150 };
const STEAL = { lunge: 1200, contactAt: 0.4, back: 600, dur: 520, step: 160 };
const EFFECT_GO = 800;
const POWER_GO = 900;
const HEAL_DUR = 520;
const COIN_DUR = 480;
/** Gap between the coins of one effect / power payout, and the most coins that fly. */
const EFFECT_COIN_STEP = 90;
const POWER_COIN_STEP = 100;
const DRAIN = { step: 90, dur: 420 };
const BOLT = { step: 90, dur: 360 };
const TRICK = { step: 160, dur: 420 };
const MAX_COINS = 8;

/**
 * When (ms after playEvent, at 1x) the first projectile of an event reaches the gems/tokens it
 * changes, i.e. when Board should show the new numbers (Board's timing().land) so the gems grow /
 * tokens drop exactly as the projectile lands. Divide by speed like the rest of timing().
 * null: the scene has no such landing (clash and failed powers use Board's own timings).
 */
export function sceneLandMs(e: ResolveEvent): number | null {
  switch (e.t) {
    case 'gold':
      return GOLD_COIN.delay + GOLD_COIN.dur; // 760
    case 'steal':
      return STEAL.lunge * STEAL.contactAt + STEAL.back + STEAL.dur; // 1600
    case 'effect':
      return EFFECT_GO + (e.kind === 'heal' ? HEAL_DUR : COIN_DUR); // 1320 heal, 1280 coins
    case 'power':
      if (!e.ok) return null;
      if (e.power === 'apple') return POWER_GO + HEAL_DUR; // 1420
      if (e.power === 'skald' || e.power === 'offering') return POWER_GO + COIN_DUR; // 1380
      return null;
    default:
      return null;
  }
}

/**
 * When (ms after playEvent, at 1x) the LAST projectile of an event lands, counting every die /
 * coin in it (gold and steal with 5-6 dice run well past their first landing). Board should not
 * start the next beat before this (plus a short tail for the landing sound), or the last coins
 * clink during the next beat. Divide by speed like sceneLandMs(). null: no projectile.
 */
export function sceneEndMs(e: ResolveEvent): number | null {
  const last = (n: number, step: number) => Math.max(0, n - 1) * step;
  switch (e.t) {
    case 'gold':
      return e.dice.length ? GOLD_COIN.delay + last(e.dice.length, GOLD_COIN.step) + GOLD_COIN.dur : null;
    case 'steal': {
      const n = e.dice.length;
      if (!n) return null;
      const contact = STEAL.lunge * STEAL.contactAt;
      const coins = Math.min(n, e.amount);
      // no coins to take: the last die still lunges and hits (grab sound at contact)
      if (!coins) return last(n, STEAL.step) + contact;
      return last(coins, STEAL.step) + contact + STEAL.back + STEAL.dur;
    }
    case 'effect':
      return e.kind === 'heal'
        ? EFFECT_GO + HEAL_DUR
        : EFFECT_GO + last(Math.min(MAX_COINS, e.amount), EFFECT_COIN_STEP) + COIN_DUR;
    case 'power': {
      if (!e.ok) return null;
      const amt = e.amount ?? 0;
      switch (e.power) {
        case 'apple':
          return POWER_GO + HEAL_DUR;
        case 'skald':
        case 'offering':
          return amt ? POWER_GO + last(Math.min(MAX_COINS, amt), POWER_COIN_STEP) + COIN_DUR : null;
        case 'doom':
        case 'bloodpledge':
          return amt ? POWER_GO + last(Math.min(MAX_COINS, amt), DRAIN.step) + DRAIN.dur : null;
        case 'thunder':
          return amt ? POWER_GO + last(amt, BOLT.step) + BOLT.dur : null;
        case 'trick': {
          const n = e.targets?.length ?? 0;
          return n ? POWER_GO + last(n, TRICK.step) + TRICK.dur : null;
        }
        case 'thief':
        case 'might':
          return POWER_GO + 420;
        default:
          return null;
      }
    }
    default:
      return null;
  }
}

export class Scene3D {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  private tweens = new Tweens();
  private layout: Layout = WIDE;
  private azimuth = 0;
  private viewSeat: Seat = 0;
  private raf = 0;
  private disposed = false;
  /**
   * Animation speed multiplier, 1 = normal. The scene runs on its own clock that advances
   * `speed` times faster than real time, so every tween, delay, roll replay and camera glide
   * started by playEvent/playRoll is sped up by the same factor (matching Board's timing()/speed).
   */
  speed = 1;
  /** No flashes, no flicker, no pulsing glow, shorter camera and dice moves. */
  reducedMotion = false;
  setSpeed(mult: number) {
    this.speed = Math.max(0.25, Math.min(4, Number.isFinite(mult) ? mult : 1));
    this.dirty = true;
  }
  /**
   * Skips every pending animation (battle tweens, delayed calls, projectiles, roll replays) to its
   * end state without a sound, cuts effect sounds that are scheduled or still ringing, and clears
   * particles and floating numbers. Board calls it on "Skip" and when the tab gets hidden.
   */
  flushEffects() {
    if (this.disposed) return;
    this.flushing = true;
    try {
      withoutSfx(() => {
        // callbacks may start new tweens (a hit spawns a coin throw): run a few rounds of jumps
        for (let i = 0; i < 8 && (this.tweens.active || this.rollPlays.length); i++) {
          this.clock += 60_000;
          this.tweens.tick(this.clock);
          this.stepRolls();
        }
      });
    } finally {
      this.flushing = false;
    }
    for (const p of this.particles) {
      this.scene.remove(p.sprite);
      p.sprite.material.dispose();
    }
    this.particles = [];
    for (const s of [0, 1] as Seat[])
      for (const o of this.dice[s]) {
        o.busy = 0;
        o.rollingUntil = 0;
        o.mesh.position.copy(o.targetPos);
        o.mesh.quaternion.copy(o.targetQuat);
      }
    cancelSfx();
    clearFloats();
    // Board jumps to the final numbers right after a skip: snap those too instead of animating
    this.snapUntil = performance.now() + 600;
    this.dirty = true;
  }
  /** Until then (wall clock) gem/token changes snap without animation or sound. */
  private snapUntil = 0;
  /** True while flushEffects() fast-forwards: no new particles or floating text. */
  private flushing = false;
  /** Scene-clock deadlines per seat: gem/token changes until then are voiced by a battle projectile. */
  private quietUntil = { gem: [0, 0], token: [0, 0] };
  private quiet(kind: 'gem' | 'token', seat: Seat, ms = 3000) {
    this.quietUntil[kind][seat] = Math.max(this.quietUntil[kind][seat], this.clock + ms);
  }
  private plan = GFX_PLAN[getGfx()];
  /** Edge smoothing stays as it was: it comes with the next table. */
  private unGfx = onGfx((g) => {
    this.plan = GFX_PLAN[g];
    const { shadow } = this.key;
    shadow.mapSize.setScalar(this.plan.shadow);
    shadow.map?.dispose();
    shadow.map = null;
    this.sharpen();
    this.dirty = true;
  });
  private sharpen() {
    this.renderer.setPixelRatio(pixelRatio(getGfx(), this.host.clientWidth, this.host.clientHeight, window.devicePixelRatio));
  }
  setReducedMotion(on: boolean) {
    this.reducedMotion = on;
    this.dirty = true;
  }
  /** Scene clock in ms (advances speed× real time); the tweens run on it. */
  private clock = 0;
  /** Something changed that needs a fresh frame even if nothing is animating. */
  private dirty = true;
  private lastRender = 0;
  private sfxGate = new Map<string, number>();
  private last = 0;
  private resizeObs: ResizeObserver;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();

  private bowls: THREE.Group[] = [];
  private dice: DieObj[][] = [[], []];
  private gems: THREE.Mesh[][] = [[], []];
  private gemShown: [number, number] = [MAX_HP, MAX_HP];
  /** Full health of the current game: how many gem places the pile has (up to HP_LIMIT gems exist). */
  private gemCap = MAX_HP;
  private tokens: THREE.Mesh[][] = [[], []];
  private tokenShown: [number, number] = [0, 0];
  private tablets: Map<string, THREE.Mesh> = new Map();
  private tabletIds: [PowerId[], PowerId[]] = [[], []];
  private particles: Particle[] = [];
  private rollPlays: { anim: RollAnim; start: number; dur: number; entry: THREE.Vector3[] }[] = [];
  private played = new Set<string>();
  private state: GameState | null = null;
  private fire: THREE.PointLight;
  private key!: THREE.DirectionalLight;
  private fill!: THREE.DirectionalLight;
  private env: THREE.WebGLRenderTarget;
  private motes: Motes;
  private coin: TossCoin;
  /** Whose side the toss coin lies on. */
  private coinSeat: Seat = 0;

  private geo = {
    die: new RoundedBoxGeometry(DIE, DIE, DIE, 4, 0.055),
    halo: new RoundedBoxGeometry(DIE * 1.2, DIE * 1.2, DIE * 1.2, 4, 0.1),
    token: new RoundedBoxGeometry(0.34, TOKEN_H, 0.34, 2, 0.014),
  };
  private mat = {
    gold: new THREE.MeshStandardMaterial({ color: '#d9a441', metalness: 0.62, roughness: 0.36, envMapIntensity: 1.8 }),
    tokenTop: new THREE.MeshStandardMaterial({ ...tokenMaps(), metalness: 0.62, roughness: 0.34, envMapIntensity: 2.2 }),
  };
  private sprites: Record<'spark' | 'blood' | 'gold' | 'steal' | 'bolt', THREE.Texture> = {
    spark: glowTexture('rgba(255,255,255,1)', 'rgba(140,200,255,.8)'),
    blood: glowTexture('rgba(255,200,180,1)', 'rgba(200,40,30,.8)'),
    gold: glowTexture('rgba(255,250,210,1)', 'rgba(240,170,50,.8)'),
    steal: glowTexture('rgba(240,230,255,1)', 'rgba(140,90,255,.8)'),
    bolt: glowTexture('rgba(255,255,230,1)', 'rgba(255,220,90,.9)'),
  };
  /** Sparks in the colours of the life stones on the table, painted when first needed. */
  private gemSparks = new Map<GemId, THREE.Texture>();
  private spriteOf(kind: Spark) {
    if (typeof kind === 'string') return this.sprites[kind];
    const id = this.looks[kind.gemsOf].gem;
    let t = this.gemSparks.get(id);
    if (!t) this.gemSparks.set(id, (t = glowTexture(...GEM_LOOKS[id].spark)));
    return t;
  }

  constructor(
    private host: HTMLElement,
    private handlers: SceneHandlers,
    foe: FoeLooks | null = null,
  ) {
    this.foe = foe;
    this.looks = [this.looksOf(0), this.looksOf(1)];
    this.renderer = new THREE.WebGLRenderer({ antialias: this.plan.antialias, powerPreference: 'high-performance' });
    const small = isSmallScreen();
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.className = 'scene-canvas';

    this.scene.background = new THREE.Color('#0b0806');
    this.scene.fog = new THREE.Fog('#0b0806', 16, 30);
    this.env = hallEnvironment(this.renderer);
    this.scene.environment = this.env.texture;
    this.scene.environmentIntensity = 0.75;

    // lights: a warm lamp from above, the hearth low on one side, cold night light on the other
    this.scene.add(new THREE.HemisphereLight('#ffe9cf', '#1c1a20', 0.45));
    const key = (this.key = new THREE.DirectionalLight('#ffe0ba', 2.7));
    key.position.copy(KEY_POS);
    key.castShadow = true;
    key.shadow.mapSize.setScalar(this.plan.shadow);
    key.shadow.camera.left = -9;
    key.shadow.camera.right = 9;
    key.shadow.camera.top = 9;
    key.shadow.camera.bottom = -9;
    key.shadow.bias = -0.0006;
    key.shadow.radius = 5;
    key.shadow.blurSamples = 16;
    this.scene.add(key);
    const fill = (this.fill = new THREE.DirectionalLight('#86a8ff', 0.3));
    fill.position.copy(FILL_POS);
    this.scene.add(fill);
    this.fire = new THREE.PointLight('#ff9a4a', 9, 14, 1.6);
    this.fire.position.copy(FIRE_POS);
    this.scene.add(this.fire);

    this.buildTable();
    for (const s of [0, 1] as Seat[]) {
      this.buildBowl(s);
      this.buildDice(s);
      this.buildGems(s);
      this.buildTokens(s);
    }

    this.coin = new TossCoin(this.scene, this.looks[0].coin);
    this.motes = new Motes(small ? 22 : 44, new THREE.Vector3(12, 4.5, 11), this.sprites.gold);
    this.scene.add(this.motes.points);
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(host);
    this.resize();
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.addEventListener('pointerdown', this.onPointer);
    this.renderer.domElement.addEventListener('pointermove', this.onHover);
    this.renderer.domElement.addEventListener('pointerup', this.onUp);
    this.renderer.domElement.addEventListener('pointercancel', this.onCancel);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.unLooks?.();
    this.unGfx();
    this.resizeObs.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointer);
    this.renderer.domElement.removeEventListener('pointermove', this.onHover);
    this.renderer.domElement.removeEventListener('pointerup', this.onUp);
    this.renderer.domElement.removeEventListener('pointercancel', this.onCancel);
    this.tweens.clear();
    this.rollPlays = [];
    this.particles = [];
    // everything still in the scene (dice, gems, tablets with their own canvas textures, live
    // projectiles and particles), plus shared resources that might not be attached right now
    disposeTree(this.scene, [
      ...Object.values(this.geo),
      ...Object.values(this.mat),
      ...Object.values(this.sprites),
      ...this.gemSparks.values(),
      ...faceMaterials.values(),
    ]);
    // parts of a look that are not on the table at this moment
    this.gemKits.forEach(disposeGems);
    this.stoneKits.forEach(disposeStoneKit);
    resetDieMats();
    this.scene.environment = null;
    this.env.dispose();
    this.scene.clear();
    this.tablets.clear();
    this.renderer.renderLists.dispose();
    this.renderer.forceContextLoss();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /** Stop the loop while the tab is hidden; pick up without a time jump when it comes back. */
  private onVisibility = () => {
    if (this.disposed) return;
    if (document.hidden) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      // queued tweens would otherwise all fire (with their sounds) the moment the tab returns
      if (this.tweens.active || this.rollPlays.length) this.flushEffects();
    } else if (!this.raf) {
      this.last = performance.now();
      this.dirty = true;
      this.raf = requestAnimationFrame(this.loop);
    }
  };

  // ---------- building ----------

  // Each seat has its own half of the table, dice, bowl, life stones and rune stones. All of it wears this device's looks,
  // except the side of an online opponent whose looks are known.
  private looks!: [Looks, Looks];
  private foe: FoeLooks | null = null;
  private unLooks?: () => void;
  private looksOf(seat: Seat): Looks {
    return this.foe?.seat === seat ? this.foe.looks : getLooks();
  }
  /** Null: no online opponent, or one who did not say. */
  setFoeLooks(foe: FoeLooks | null) {
    this.foe = foe;
    this.dress();
  }
  /** Swaps live whatever differs from the looks in effect. */
  private dress() {
    for (const s of [0, 1] as Seat[]) {
      const was = this.looks[s];
      const now = this.looksOf(s);
      this.looks[s] = now;
      if (now.table !== was.table) this.setSurface(s);
      if (now.dice !== was.dice) this.dice[s].forEach((d, i) => (d.mesh.material = dieMats(i, now.dice)));
      if (now.bowl !== was.bowl) this.swapBowl(s);
      if (now.gem !== was.gem) this.swapGems(s);
      if (now.stone !== was.stone) this.swapTablets(s);
      // one coin for the table: the one of seat 0
      if (s === 0 && now.coin !== was.coin) this.coin.setLook(now.coin);
    }
    this.dirty = true;
  }

  private tables: THREE.Mesh[] = [];
  private buildTable() {
    for (const s of [0, 1] as Seat[]) {
      const geo = new THREE.PlaneGeometry(40, 20);
      // half of one big sheet: with the same look on both sides the pattern runs on under the band
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setY(i, (uv.getY(i) + s) / 2);
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial());
      m.rotation.x = -Math.PI / 2;
      m.position.z = s === 0 ? 10 : -10;
      m.receiveShadow = true;
      this.scene.add(m);
      this.tables[s] = m;
      this.setSurface(s);
    }
    this.unLooks = onLooks(() => this.dress());
    this.scene.add(tableShade());
    this.scene.add(wovenBand(30, 0.5));
  }
  private setSurface(seat: Seat) {
    applySurface(this.tables[seat].material as THREE.MeshStandardMaterial, tableSurface(this.looks[seat].table));
  }

  // a soft contact shadow under each bowl; placed per seat, follows the layout
  private bowlShadows: THREE.Mesh[] = [];
  /** The painted materials of each seat's bowl; two bowls of one kind share them. */
  private kits: BowlKit[] = [];
  private kitFor(seat: Seat) {
    const id = this.looks[seat].bowl;
    return (this.kits[seat] = this.kits.find((k) => k?.id === id) ?? bowlKit(id));
  }
  /** Replaces a bowl live; the old one frees its shapes, and its materials unless the other bowl uses them. */
  private swapBowl(seat: Seat) {
    const old = this.bowls[seat];
    const kit = this.kits[seat];
    const g = buildBowl(this.kitFor(seat), seat);
    g.position.copy(old.position);
    g.quaternion.copy(old.quaternion);
    this.scene.remove(old);
    if (this.kits.includes(kit)) old.children.forEach((m) => (m as THREE.Mesh).geometry.dispose());
    else disposeTree(old);
    this.scene.add(g);
    this.bowls[seat] = g;
  }
  private buildBowl(seat: Seat) {
    const g = buildBowl(this.kitFor(seat), seat);
    this.scene.add(g);
    this.bowls[seat] = g;
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.7, 3.7),
      new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.renderOrder = 1;
    this.scene.add(shadow);
    this.bowlShadows[seat] = shadow;
  }

  private buildDice(seat: Seat) {
    for (let i = 0; i < 6; i++) {
      const mesh = new THREE.Mesh(this.geo.die, dieMats(i, this.looks[seat].dice));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { kind: 'die', seat, i };
      const halo = new THREE.Mesh(
        this.geo.halo,
        new THREE.MeshBasicMaterial({ color: '#ffb35c', transparent: true, opacity: 0.95, side: THREE.BackSide, depthWrite: false, toneMapped: false }),
      );
      halo.visible = false;
      mesh.add(halo);
      const ban = new THREE.Group();
      const shade = new THREE.Mesh(
        new THREE.BoxGeometry(DIE * 1.02, DIE * 1.02, DIE * 1.02),
        new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.55, depthWrite: false }),
      );
      ban.add(shade);
      const xMat = new THREE.MeshBasicMaterial({ color: '#e03a2a' });
      for (const a of [Math.PI / 4, -Math.PI / 4]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(DIE * 1.2, 0.04, 0.07), xMat);
        bar.position.y = DIE * 0.55;
        bar.rotation.y = a;
        ban.add(bar);
      }
      ban.visible = false;
      mesh.add(ban);
      mesh.visible = false;
      this.scene.add(mesh);
      this.dice[seat].push({
        mesh,
        halo,
        ban,
        busy: 0,
        rollingUntil: 0,
        targetPos: new THREE.Vector3(),
        targetQuat: new THREE.Quaternion(),
        visible: false,
        lastKey: '',
      });
    }
  }

  /** Shapes and materials of each seat's life stones; two seats with the same ones share them. */
  private gemKits: GemKit[] = [];
  private gemKitFor(seat: Seat) {
    const id = this.looks[seat].gem;
    return (this.gemKits[seat] = this.gemKits.find((k) => k?.id === id) ?? gemKit(id));
  }
  private buildGems(seat: Seat) {
    const kit = this.gemKitFor(seat);
    for (let j = 0; j < HP_LIMIT; j++) {
      const m = new THREE.Mesh();
      dressGem(m, kit, j);
      m.castShadow = true;
      m.receiveShadow = true;
      m.rotation.y = Math.random() * Math.PI * 2;
      m.userData = { jx: (Math.random() - 0.5) * 0.08, jz: (Math.random() - 0.5) * 0.08, s: 0.9 + Math.random() * 0.25 };
      m.scale.setScalar(m.userData.s);
      this.scene.add(m);
      this.gems[seat].push(m);
    }
  }
  /** Other stones in the same places; the old ones are freed unless the other seat wears them. */
  private swapGems(seat: Seat) {
    const old = this.gemKits[seat];
    const kit = this.gemKitFor(seat);
    this.gems[seat].forEach((g, j) => dressGem(g, kit, j));
    if (!this.gemKits.includes(old)) disposeGems(old);
  }

  private buildTokens(seat: Seat) {
    const mats = [this.mat.gold, this.mat.gold, this.mat.tokenTop, this.mat.gold, this.mat.gold, this.mat.gold];
    for (let k = 0; k < MAX_TOKENS; k++) {
      const m = new THREE.Mesh(this.geo.token, mats);
      m.castShadow = true;
      m.receiveShadow = true;
      m.visible = false;
      m.rotation.y = (Math.random() - 0.5) * 0.12;
      this.scene.add(m);
      this.tokens[seat].push(m);
    }
  }

  /** What the rune stones of each seat share; two seats with the same look share it too. */
  private stoneKits: StoneKit[] = [];
  private stoneKitFor(seat: Seat) {
    const id = this.looks[seat].stone;
    return (this.stoneKits[seat] = this.stoneKits.find((k) => k?.id === id) ?? stoneKit(id));
  }
  private ensureTablets(seat: Seat, ids: PowerId[]) {
    if (this.tabletIds[seat].join() === ids.join()) return;
    for (const id of this.tabletIds[seat]) {
      const t = this.tablets.get(`${seat}:${id}`);
      if (t) {
        this.scene.remove(t);
        disposeRuneStone(t);
      }
      this.tablets.delete(`${seat}:${id}`);
    }
    this.tabletIds[seat] = ids.slice();
    const kit = this.stoneKitFor(seat);
    ids.forEach((id, k) => {
      const m = buildRuneStone(kit, seat * 3 + k + 1, POWERS[id].rune, POWERS[id].hue);
      m.userData = { kind: 'tablet', seat, id };
      this.scene.add(m);
      this.tablets.set(`${seat}:${id}`, m);
    });
    this.placeStatics();
  }
  /** Re-cuts a seat's rune stones in the look in effect, each where it lies (or flies: a cast goes on). */
  private swapTablets(seat: Seat) {
    const old = this.stoneKits[seat];
    const kit = this.stoneKitFor(seat);
    this.tabletIds[seat].forEach((id, k) => {
      const m = this.tablets.get(`${seat}:${id}`);
      if (!m) return;
      const was = (m.material as THREE.Material[])[0] as THREE.MeshStandardMaterial;
      const made = buildRuneStone(kit, seat * 3 + k + 1, POWERS[id].rune, POWERS[id].hue);
      const front = (made.material as THREE.Material[])[0] as THREE.MeshStandardMaterial;
      front.emissiveIntensity = was.emissiveIntensity;
      front.color.copy(was.color);
      disposeRuneStone(m);
      m.geometry = made.geometry;
      m.material = made.material;
    });
    if (old && !this.stoneKits.includes(old)) disposeStoneKit(old);
  }

  // ---------- coordinates ----------

  /** Maps a seat-0 layout point to the world for the given seat. */
  private P(seat: Seat, x: number, y: number, z: number) {
    return seat === 0 ? new THREE.Vector3(x, y, z) : new THREE.Vector3(-x, y, -z);
  }
  private yaw(seat: Seat) {
    return new THREE.Quaternion().setFromAxisAngle(UP, seat === 0 ? 0 : Math.PI);
  }
  private bowlCenter(seat: Seat) {
    return this.P(seat, this.layout.bowl[0], 0, this.layout.bowl[1]);
  }
  private bowlToWorld(seat: Seat, x: number, y: number, z: number) {
    // the bowl frame is rotated with the seat so throws come from the owner's side
    const v = new THREE.Vector3(x, y, z).applyQuaternion(this.yaw(seat));
    return v.add(this.bowlCenter(seat));
  }
  private slotPos(seat: Seat, i: number) {
    const r = this.layout.row;
    return this.P(seat, r.x0 + i * r.step, DIE / 2, r.z);
  }
  private faceUpQuat(seat: Seat, face: number) {
    const n = new THREE.Vector3(...FACE_NORMALS[face]);
    const q = new THREE.Quaternion().setFromUnitVectors(n, UP);
    // put the glyph upright for the owner
    return this.yaw(seat).multiply(q);
  }
  private gemPos(seat: Seat, j: number) {
    const [x, z] = gemSpot(this.layout, this.gemCap, j);
    const m = this.gems[seat][j].userData;
    return this.P(seat, x + m.jx, 0.08, z + m.jz);
  }
  private tokenPos(seat: Seat, k: number) {
    const [x, z] = tokenSpot(this.layout, k);
    return this.P(seat, x, TOKEN_H / 2 + (k % STACK) * TOKEN_H, z);
  }

  private placeStatics() {
    for (const s of [0, 1] as Seat[]) {
      this.bowls[s].position.copy(this.bowlCenter(s));
      this.bowls[s].quaternion.copy(this.yaw(s));
      this.bowlShadows[s].position.copy(this.bowlCenter(s)).setY(0.006);
      this.gems[s].forEach((g, j) => g.position.copy(this.gemPos(s, j)));
      this.tokens[s].forEach((t, k) => t.position.copy(this.tokenPos(s, k)));
      this.tabletIds[s].forEach((id, k) => {
        const m = this.tablets.get(`${s}:${id}`);
        if (!m) return;
        const tl = this.layout.tablets;
        m.userData.home = this.P(s, tl.x + (k - 1) * tl.dx, 0.03, tl.z + (k - 1) * tl.dz);
        m.position.copy(m.userData.home);
        m.userData.homeQ = this.tabletQ();
        if (!m.userData.casting) m.quaternion.copy(m.userData.homeQ);
      });
    }
    this.dirty = true;
  }

  /** Tablets lie flat, turned to whoever is looking (they follow the camera), so no rune is ever upside down. */
  private tabletQ() {
    return new THREE.Quaternion()
      .setFromAxisAngle(UP, this.azimuth)
      .multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)));
  }
  private tabletAz = NaN;
  private turnTablets() {
    if (this.tabletAz === this.azimuth) return;
    this.tabletAz = this.azimuth;
    const q = this.tabletQ();
    for (const m of this.tablets.values()) {
      m.userData.homeQ = q.clone();
      if (!m.userData.casting) m.quaternion.copy(q);
    }
  }

  // ---------- the toss coin ----------

  /** Close-up of the middle of the table, before the toss. */
  aimCoin() {
    this.coin.aim();
    this.coldView = true;
    this.dirty = true;
  }
  /** The whole table has not been drawn yet, only the close-up. */
  private coldView = false;
  /**
   * Draws the whole table once, unseen (the close-up goes over it in the same frame), so that nothing
   * is compiled or uploaded for the first time while the camera pulls back.
   */
  private warmView() {
    this.coldView = false;
    this.coin.showAll(true);
    this.updateCamera(0, 0, true);
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
    this.coin.showAll(false);
    this.updateCamera(0, 0, true);
  }
  /** Tosses the coin and then lays it on `seat`'s side while the camera pulls back. */
  tossCoin(seat: Seat, up: CoinFace, events: TossEvents) {
    this.coinSeat = seat;
    this.coin.toss(up, this.reducedMotion, events);
    this.dirty = true;
  }
  /** The game has moved on: no more waiting for the toss. */
  hurryCoin() {
    this.coin.hurry();
    this.dirty = true;
  }
  /** The coin is already on `seat`'s side (a game under way). */
  restCoin(seat: Seat, up: CoinFace) {
    this.coinSeat = seat;
    this.coin.rest(up);
    this.dirty = true;
  }
  private coinPlace() {
    const [x, z] = coinSpot(this.layout, this.gemCap, this.host.clientHeight < LOW_H);
    return { spot: this.P(this.coinSeat, x, 0, z), azimuth: this.azimuth };
  }

  // ---------- view ----------

  setView(seat: Seat, animate = true) {
    if (seat === this.viewSeat && animate) return;
    this.viewSeat = seat;
    this.resetCamera(!animate);
    const target = seat === 0 ? 0 : Math.PI;
    if (!animate) {
      this.azimuth = target;
      this.dirty = true;
      return;
    }
    const from = this.azimuth;
    let to = target;
    // always turn the same way round
    if (Math.abs(to - from) > Math.PI) to += to < from ? Math.PI * 2 : -Math.PI * 2;
    this.tweens.add(this.reducedMotion ? 450 : 1300, (k) => (this.azimuth = from + (to - from) * k), {
      ease: ease.inOutCubic,
      done: () => (this.azimuth = ((target % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)),
    });
  }

  private resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.sharpen();
    this.renderer.setSize(w, h);
    const aspect = w / h;
    const next = aspect < 0.9 ? TALL : WIDE;
    if (next !== this.layout) {
      this.layout = next;
      this.placeStatics();
      if (this.state) this.sync(this.state, this.lastInfo!, true);
    }
    this.camera.aspect = aspect;
    this.camera.fov = next.cam.fov;
    this.camera.updateProjectionMatrix();
    this.fitCache.clear();
    this.placeStatics();
    // a new screen shape: drop any look-around or close-up instead of keeping a stale angle
    this.resetCamera(true);
    this.dirty = true;
  }

  // ---------- camera framing ----------
  // The camera always looks down the same slope; what changes is the point it looks at,
  // how far back it stands and a screen-space shift (view offset) that keeps the framed
  // part of the table clear of the HUD. Current values glide toward the target every frame.

  private focus: Focus = { kind: 'all' };
  private hud: Partial<Insets> = {};
  private cam = { look: new THREE.Vector3(), dist: 0, offX: 0, offY: 0 };
  private fitCache = new Map<string, { look: THREE.Vector3; dist: number; offX: number; offY: number }>();
  private fitCam = new THREE.PerspectiveCamera();

  /** What the camera should frame. `hud` overrides the default HUD insets (e.g. an open panel). */
  setFocus(focus: Focus, hud: Partial<Insets> = {}) {
    this.focus = focus;
    this.hud = hud;
    this.dirty = true;
  }

  private insets(): Insets {
    const w = this.host.clientWidth || 1;
    const base: Insets =
      this.layout === TALL
        ? // phones: the top row (round pill, settings) and the foe's plate take ~166px
          { top: 166, right: 6, bottom: 212, left: 6 }
        : { top: 20, right: Math.round(w * 0.4), bottom: 20, left: Math.round(w * 0.04) };
    return { ...base, ...this.hud };
  }

  /** Seat-0 style box [x0, x1, z0, z1, top] in world coordinates for the current focus. */
  private focusBox(): number[][] {
    const l = this.layout;
    const pts: THREE.Vector3[] = [];
    const box = (seat: Seat, x0: number, x1: number, z0: number, z1: number, y1: number) => {
      for (const x of [x0, x1]) for (const z of [z0, z1]) for (const y of [0, y1]) pts.push(this.P(seat, x, y, z));
    };
    const R = BOWL_INNER_R + 0.32;
    const r = l.row;
    const rowX0 = r.x0 - 0.3;
    const rowX1 = r.x0 + 5 * r.step + 0.3;
    if (this.closeup) {
      const own = this.viewSeat;
      const foe: Seat = own === 0 ? 1 : 0;
      if (this.closeup === 'foe') {
        const e = extent(l);
        box(foe, e.x0, e.x1, r.z - 0.45, e.z1, 0.62);
      } else {
        const b = this.closeup === 'hp' ? this.gemArea(own) : this.tokenArea(own);
        // padded, and never smaller than ~3.4 x 3.4 so the close-up keeps some table round it
        const c = b.getCenter(new THREE.Vector3());
        const hx = Math.max(1.7, (b.max.x - b.min.x) / 2 + 0.6);
        const hz = Math.max(1.7, (b.max.z - b.min.z) / 2 + 0.6);
        for (const x of [c.x - hx, c.x + hx])
          for (const z of [c.z - hz, c.z + hz]) for (const y of [0, b.max.y + 0.2]) pts.push(new THREE.Vector3(x, y, z));
      }
    } else if (this.focus.kind === 'bowl') {
      const [bx, bz] = l.bowl;
      box(this.focus.seat, Math.min(bx - R, rowX0), Math.max(bx + R, rowX1), r.z - 0.3, bz + R, 0.62);
    } else if (this.focus.kind === 'dice') {
      // choosing a rune: just the two rows of rolled dice, as large as the free band allows
      for (const s of [0, 1] as Seat[]) box(s, rowX0, rowX1, r.z - 0.42, r.z + 0.42, 0.5);
    } else if (this.focus.kind === 'rows' && this.layout !== TALL) {
      // (phones in portrait frame the whole table instead: zoomed on the rows, the rune
      // pillars and gem piles were cut at the edges and under the plates)
      // both kept rows, large, plus the gem piles so hits read (token changes get floating numbers).
      // Phones are width-bound in portrait, so there only the inner half of the gem pile is
      // required to be in view; the tall screen has room to reach the gems' far edge anyway.
      const g = l.gems;
      const gemFar = g.z + ((Math.ceil(MAX_HP / g.cols) - 1) / 2) * g.d + 0.2;
      const tall = l === TALL;
      const gx0 = tall ? g.x - g.d * 0.5 : g.x - (g.cols / 2) * g.d;
      const zFar = Math.max(r.z + 0.3, gemFar);
      for (const s of [0, 1] as Seat[]) box(s, Math.min(rowX0, gx0), rowX1, r.z - 0.3, zFar, 0.45);
    } else {
      const e = extent(l);
      box(0, e.x0, e.x1, -e.z1, e.z1, 0.62);
      box(1, e.x0, e.x1, -e.z1, e.z1, 0.62);
    }
    return pts.map((p) => [p.x, p.y, p.z]);
  }

  private frame() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    const c = this.layout.cam;
    const dir = new THREE.Vector3(0, c.y, c.z).normalize().applyAxisAngle(UP, this.azimuth);
    // desktop overview: the hand-tuned camera
    if (this.layout === WIDE && this.focus.kind === 'all' && !this.closeup) {
      const zoom = Math.max(1, 16 / 9 / (w / h));
      return {
        look: new THREE.Vector3(0, 0, c.look).applyAxisAngle(UP, this.azimuth),
        dist: Math.hypot(c.y, c.z) * zoom,
        offX: 0,
        offY: 0,
      };
    }
    const ins = this.insets();
    const key = `${JSON.stringify(this.focus)}|${this.closeup ?? ''}${this.closeup ? `${this.viewSeat}${this.gemCap}` : ''}|${JSON.stringify(ins)}|${this.azimuth.toFixed(3)}|${w}x${h}`;
    const hit = this.fitCache.get(key);
    if (hit) return hit;

    const pts = this.focusBox().map((p) => new THREE.Vector3(p[0], p[1], p[2]));
    const look = new THREE.Vector3();
    for (const p of pts) look.add(p);
    look.divideScalar(pts.length).setY(0);
    const fc = this.fitCam;
    fc.fov = c.fov;
    fc.aspect = w / h;
    fc.updateProjectionMatrix();
    const span = (dist: number) => {
      fc.position.copy(look).addScaledVector(dir, dist);
      fc.lookAt(look);
      fc.updateMatrixWorld();
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      const v = new THREE.Vector3();
      for (const p of pts) {
        v.copy(p).project(fc);
        x0 = Math.min(x0, v.x);
        x1 = Math.max(x1, v.x);
        y0 = Math.min(y0, v.y);
        y1 = Math.max(y1, v.y);
      }
      return { x0, x1, y0, y1 };
    };
    // the room left between the HUD, in normalised device units
    const hx = Math.max(0.2, (w - ins.left - ins.right) / w) * 2 * 0.96;
    const hy = Math.max(0.2, (h - ins.top - ins.bottom) / h) * 2 * 0.96;
    let lo = 2;
    let hi = 90;
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      const s = span(mid);
      if (s.x1 - s.x0 <= hx && s.y1 - s.y0 <= hy) hi = mid;
      else lo = mid;
    }
    // big screens: a gentle zoom is enough, the dice are already large there
    if (this.layout === WIDE && !this.closeup) hi = Math.max(hi, Math.hypot(c.y, c.z) * Math.max(1, 16 / 9 / (w / h)) * 0.68);
    const s = span(hi);
    // shift the picture so the framed box sits in the middle of the free area
    const cx = (ins.left + w - ins.right) / 2;
    const cy = (ins.top + h - ins.bottom) / 2;
    const res = {
      look,
      dist: hi,
      offX: w / 2 - cx + ((s.x0 + s.x1) / 2) * (w / 2),
      offY: h / 2 - cy - ((s.y0 + s.y1) / 2) * (h / 2),
    };
    if (this.fitCache.size > 64) this.fitCache.clear();
    this.fitCache.set(key, res);
    return res;
  }

  /** Glides the camera toward its framing; returns true while it is still visibly moving. */
  private updateCamera(dt: number, realDt: number, snap = false) {
    const t = this.frame();
    // look-around offset: follows the finger closely while dragging, eases home otherwise
    const lookMoving = !lookSettled(this.look, this.lookTarget);
    if (lookMoving) {
      if (this.gest?.drag) this.look = stepLook(this.look, this.lookTarget, realDt, 20);
      else if (snap || this.reducedMotion) this.look = { ...this.lookTarget };
      else this.look = stepLook(this.look, this.lookTarget, dt, 9);
    }
    const tr = this.trans;
    const pull = this.coin.pull;
    // under the close-up of the toss the usual camera goes straight to its place
    if (pull < 0.02) snap = true;
    const moving =
      pull !== this.camPull ||
      this.cam.look.distanceToSquared(t.look) > 1e-6 ||
      Math.abs(t.dist - this.cam.dist) > 1e-3 ||
      Math.abs(t.offX - this.cam.offX) > 0.05 ||
      Math.abs(t.offY - this.cam.offY) > 0.05;
    if (!moving && !lookMoving && !tr && !snap && this.camAz === this.azimuth && !this.dirty) return false;
    this.camAz = this.azimuth;
    this.camPull = pull;
    if (tr && !snap && this.cam.dist !== 0) {
      // close-up ease: a fixed-length glide (scene clock, so it follows the speed setting)
      tr.t += dt * 1000;
      const p = tr.dur > 0 ? tr.t / tr.dur : 1;
      const e = easeInOutCubic(p);
      this.cam.look.lerpVectors(tr.from.look, t.look, e);
      this.cam.dist = tr.from.dist + (t.dist - tr.from.dist) * e;
      this.cam.offX = tr.from.offX + (t.offX - tr.from.offX) * e;
      this.cam.offY = tr.from.offY + (t.offY - tr.from.offY) * e;
      if (p >= 1) this.trans = null;
    } else {
      this.trans = null;
      const k = snap || this.cam.dist === 0 ? 1 : 1 - Math.exp(-dt * (this.reducedMotion ? 9 : 3.2));
      this.cam.look.lerp(t.look, k);
      this.cam.dist += (t.dist - this.cam.dist) * k;
      this.cam.offX += (t.offX - this.cam.offX) * k;
      this.cam.offY += (t.offY - this.cam.offY) * k;
    }

    const c = this.layout.cam;
    let elev = Math.max(0.17, Math.min(1.48, Math.atan2(c.y, c.z) - lookPitch(this.look)));
    const dir = new THREE.Vector3(0, Math.sin(elev), Math.cos(elev)).applyAxisAngle(UP, this.azimuth + this.look.yaw);
    // a little slide toward the opponent's side when tilting that way
    const at = new THREE.Vector3(0, 0, -1).applyAxisAngle(UP, this.azimuth).multiplyScalar(lookPan(this.look) * this.cam.dist).add(this.cam.look);
    let { dist, offX, offY } = this.cam;
    this.camera.fov = c.fov;
    if (pull < 1) {
      // from the close-up of the toss to the usual framing
      const shot = tossShot(this.camera.aspect);
      at.lerpVectors(new THREE.Vector3(0, shot.lookY, 0), at, pull);
      // by ratio, so the table shrinks at an even pace
      dist = shot.dist * Math.pow(dist / shot.dist, pull);
      elev = shot.elev + (elev - shot.elev) * pull;
      offX *= pull;
      offY *= pull;
      this.camera.fov = shot.fov + (c.fov - shot.fov) * pull;
      dir.set(0, Math.sin(elev), Math.cos(elev)).applyAxisAngle(UP, this.azimuth + this.look.yaw);
    }
    this.camera.position.copy(at).addScaledVector(dir, dist);
    this.camera.lookAt(at);
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    if (Math.abs(offX) > 0.5 || Math.abs(offY) > 0.5) this.camera.setViewOffset(w, h, offX, offY, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    const fog = this.scene.fog as THREE.Fog;
    fog.near = dist * 0.95 + 4;
    fog.far = dist * 1.5 + 12;
    // the lights turn with the table view, so shadows always fall away from the player
    this.key.position.copy(KEY_POS).applyAxisAngle(UP, this.azimuth);
    this.fill.position.copy(FILL_POS).applyAxisAngle(UP, this.azimuth);
    this.fire.position.copy(FIRE_POS).applyAxisAngle(UP, this.azimuth);
    this.scene.environmentRotation.y = this.azimuth;
    return moving || lookMoving || !!tr;
  }
  private camAz = NaN;
  private camPull = NaN;

  // ---------- input ----------

  private pick(ev: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const targets: THREE.Object3D[] = [...this.dice[0].map((d) => d.mesh), ...this.dice[1].map((d) => d.mesh), ...this.tablets.values()];
    const hit = this.raycaster.intersectObjects(targets, false).find((h) => h.object.visible && h.object.userData.kind);
    return hit?.object.userData as { kind: 'die' | 'tablet'; seat: Seat; i?: number; id?: PowerId } | undefined;
  }
  private onPointer = (ev: PointerEvent) => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    if (this.gest) return; // a second finger: ignore it
    const u = this.pick(ev);
    if (u?.kind === 'die' && this.handlers.isDieClickable(u.seat, u.i!)) return this.handlers.onDieClick(u.seat, u.i!);
    if (u?.kind === 'tablet') return this.handlers.onTabletClick(u.seat, u.id!);
    // empty table (or a die that can't be taken): a tap or a look-around drag
    this.gest = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, start: { ...this.lookTarget }, drag: false, onDie: !!u };
  };
  private onHover = (ev: PointerEvent) => {
    const g = this.gest;
    if (g && g.id === ev.pointerId) {
      const dx = ev.clientX - g.x;
      const dy = ev.clientY - g.y;
      if (!g.drag && this.lookOn && classifyGesture(dx, dy) === 'drag') {
        g.drag = true;
        // pick up from wherever the view is now, without a jump
        g.start = { ...this.look };
        g.x = ev.clientX;
        g.y = ev.clientY;
        this.setCloseup(null);
        try {
          this.renderer.domElement.setPointerCapture(ev.pointerId);
        } catch {
          /* pointer already gone */
        }
      }
      if (g.drag) {
        const r = this.renderer.domElement.getBoundingClientRect();
        this.lookTarget = dragLook(g.start, ev.clientX - g.x, ev.clientY - g.y, r.width, r.height);
        this.renderer.domElement.style.cursor = 'grabbing';
        this.dirty = true;
        return;
      }
    }
    if (ev.pointerType !== 'mouse') return;
    const u = this.pick(ev);
    const can = !!u && (u.kind === 'tablet' || (u.kind === 'die' && this.handlers.isDieClickable(u.seat, u.i!)));
    this.renderer.domElement.style.cursor = can ? 'pointer' : this.lookOn ? 'grab' : '';
  };
  private onUp = (ev: PointerEvent) => {
    const g = this.gest;
    if (!g || g.id !== ev.pointerId) return;
    this.gest = null;
    if (g.drag) {
      this.renderer.domElement.style.cursor = this.lookOn ? 'grab' : '';
      try {
        this.renderer.domElement.releasePointerCapture(ev.pointerId);
      } catch {
        /* not captured */
      }
      return;
    }
    if (classifyGesture(ev.clientX - g.x, ev.clientY - g.y) === 'tap') this.onTap(ev, g.onDie);
  };
  private onCancel = (ev: PointerEvent) => {
    if (this.gest?.id === ev.pointerId) this.gest = null;
  };
  private onTap(ev: PointerEvent, onDie: boolean) {
    const mark: TapMark = { t: performance.now(), x: ev.clientX, y: ev.clientY };
    if (isDoubleTap(this.lastTap, mark)) {
      this.lastTap = null;
      this.resetCamera();
      return;
    }
    this.lastTap = mark;
    if (!onDie && this.ownBowlTap(ev) && this.handlers.onBowlTap?.()) return;
    if (!this.closeupOn) return;
    const want = tapCloseup({ die: onDie, ...this.tableTap(ev) });
    if (want !== undefined) this.setCloseup(toggleCloseup(this.closeup, want));
  }
  private ownBowlTap(ev: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const p = this.raycaster.ray.intersectPlane(new THREE.Plane(UP, 0), new THREE.Vector3());
    return !!p && p.distanceTo(this.bowlCenter(this.viewSeat)) < 1.7;
  }
  /** What lies under a tap on the table: a gem or token pile (generously), and which half. */
  private tableTap(ev: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const p = this.raycaster.ray.intersectPlane(new THREE.Plane(UP, 0), new THREE.Vector3());
    if (!p) return { piece: null, half: null };
    const zView = this.viewSeat === 0 ? p.z : -p.z;
    const half: 'own' | 'foe' = zView >= 0 ? 'own' : 'foe';
    const own = this.viewSeat;
    const foe: Seat = own === 0 ? 1 : 0;
    const near = (b: THREE.Box3) => b.expandByScalar(0.3).containsPoint(p.clone().setY(Math.min(b.max.y, Math.max(b.min.y, 0))));
    for (const s of [own, foe]) {
      if (near(this.gemArea(s))) return { piece: { own: s === own, kind: 'hp' as const }, half };
      if (near(this.tokenArea(s))) return { piece: { own: s === own, kind: 'tokens' as const }, half };
    }
    return { piece: null, half };
  }
  /** World box round a seat's gem pile (all of this game's health places). */
  private gemArea(seat: Seat) {
    const b = new THREE.Box3();
    const n = Math.min(this.gemCap, this.gems[seat].length);
    for (let j = 0; j < n; j++) b.expandByPoint(this.gemPos(seat, j));
    return b;
  }
  /** World box round where a seat's tokens stack (the first two rows of stacks, or more if used). */
  private tokenArea(seat: Seat) {
    const b = new THREE.Box3();
    const cols = this.layout.tokens.cols;
    const n = Math.max(cols * STACK * 2, this.tokenShown[seat]);
    for (let k = 0; k < Math.min(n, MAX_TOKENS); k += STACK) b.expandByPoint(this.tokenPos(seat, k));
    b.max.y = TOKEN_H * STACK;
    const half = this.layout.tokens.d / 2;
    b.min.x -= half;
    b.max.x += half;
    b.min.z -= half;
    b.max.z += half;
    return b;
  }

  // ---------- player camera: look-around and close-ups ----------

  private gest: { id: number; x: number; y: number; start: Look; drag: boolean; onDie: boolean } | null = null;
  private lastTap: TapMark | null = null;
  private look: Look = { ...ZERO_LOOK };
  private lookTarget: Look = { ...ZERO_LOOK };
  private lookOn = false;
  private closeupOn = false;
  private closeup: Closeup | null = null;
  private trans: { from: { look: THREE.Vector3; dist: number; offX: number; offY: number }; t: number; dur: number } | null = null;

  /** Drag-to-look is allowed (the player's own turn). Turning it off eases the view back. */
  setLookEnabled(on: boolean) {
    if (on === this.lookOn) return;
    this.lookOn = on;
    if (!on) {
      if (this.gest?.drag) this.gest = null;
      this.lookTarget = { ...ZERO_LOOK };
      if (this.renderer.domElement.style.cursor === 'grab' || this.renderer.domElement.style.cursor === 'grabbing')
        this.renderer.domElement.style.cursor = '';
    }
    this.dirty = true;
  }
  /** Tap close-ups are allowed (not during battle playback). Turning it off goes back to the framing. */
  setCloseupEnabled(on: boolean) {
    this.closeupOn = on;
    if (!on) this.setCloseup(null);
  }
  /** HUD taps: own HP plate, own token counter, opponent's plate. Same target again goes back. */
  toggleCloseup(which: Closeup) {
    if (!this.closeupOn) return;
    this.setCloseup(toggleCloseup(this.closeup, which));
  }
  private setCloseup(c: Closeup | null) {
    if (c === this.closeup) return;
    this.closeup = c;
    // the look-around is relative to the framing; a close-up starts straight on
    this.lookTarget = { ...ZERO_LOOK };
    this.startTrans();
  }
  private startTrans() {
    if (this.cam.dist === 0) return;
    this.trans = {
      from: { look: this.cam.look.clone(), dist: this.cam.dist, offX: this.cam.offX, offY: this.cam.offY },
      t: 0,
      dur: easeMs(this.reducedMotion),
    };
    this.dirty = true;
  }
  /** Back to the automatic framing: no close-up, no look-around. `snap` skips the ease. */
  resetCamera(snap = false) {
    this.gest = null;
    this.lookTarget = { ...ZERO_LOOK };
    if (snap) {
      this.look = { ...ZERO_LOOK };
      this.closeup = null;
      this.trans = null;
    } else this.setCloseup(null);
    this.dirty = true;
  }
  /** Camera state (for tests and tooling). */
  cameraState() {
    return { look: { ...this.look }, lookTarget: { ...this.lookTarget }, closeup: this.closeup, dragging: !!this.gest?.drag, lookOn: this.lookOn, closeupOn: this.closeupOn, easing: !!this.trans };
  }

  // ---------- state sync ----------

  private lastInfo: SyncInfo | null = null;

  sync(state: GameState, info: SyncInfo, force = false) {
    this.state = state;
    const cap = maxHpOf(state);
    if (cap !== this.gemCap) {
      // another game length: lay the pile out again (setGems below snaps the gems into place)
      this.gemCap = cap;
      force = true;
    }
    this.lastInfo = info;
    this.dirty = true;
    for (const s of [0, 1] as Seat[]) {
      const p = state.players[s];
      this.ensureTablets(s, p.powers);
      p.dice.forEach((d, i) => {
        const o = this.dice[s][i];
        const rolling = o.rollingUntil > this.tweens.now;
        if (d.face < 0) {
          if (!rolling) {
            o.mesh.visible = false;
            o.visible = false;
          }
        } else {
          const key = `${d.kept}-${d.rollId}-${d.face}-${this.layout === WIDE}`;
          let pos: THREE.Vector3;
          let quat: THREE.Quaternion;
          if (d.kept) {
            pos = this.slotPos(s, p.dice.filter((x, j) => x.kept && j < i).length);
            quat = this.faceUpQuat(s, d.face);
          } else if (d.pose) {
            pos = this.bowlToWorld(s, d.pose[0], d.pose[1], d.pose[2]);
            quat = this.yaw(s).multiply(new THREE.Quaternion(d.pose[3], d.pose[4], d.pose[5], d.pose[6]).normalize());
          } else {
            const a = i * (Math.PI / 3) + d.rollId;
            pos = this.bowlToWorld(s, Math.cos(a) * 0.62, FLOOR_Y + DIE / 2, Math.sin(a) * 0.62);
            quat = this.faceUpQuat(s, d.face);
          }
          if (d.selected && !d.kept) pos = pos.clone().add(new THREE.Vector3(0, 0.32, 0));
          o.targetPos.copy(pos);
          o.targetQuat.copy(quat);
          if (!o.visible && !rolling) {
            o.mesh.position.copy(pos);
            o.mesh.quaternion.copy(quat);
          }
          if (o.lastKey && o.lastKey !== key && !rolling && o.visible && o.busy === 0 && d.kept) this.arcTo(o, pos, quat);
          o.lastKey = key;
          if (!rolling) {
            o.mesh.visible = true;
            o.visible = true;
          }
        }
        // highlight
        const given = info.marks(s, i);
        const mark = given === 'cursor' ? given : d.selected && !d.kept ? 'selected' : given;
        const colors: Record<string, string> = {
          selected: '#ffb35c',
          attack: '#ff4a30',
          block: '#5ab8ff',
          gold: '#ffd060',
          steal: '#a070ff',
          target: '#e050ff',
          cursor: '#ffffff',
        };
        o.halo.visible = !!mark;
        if (mark) (o.halo.material as THREE.MeshBasicMaterial).color.set(colors[mark]);
        o.ban.visible = info.banned(s, i);
      });
      this.setGems(s, info.hp[s], force);
      this.setTokens(s, info.tokens[s], force);
      // tablets: chosen one glows
      const ch = info.chosen(s);
      this.tabletIds[s].forEach((id) => {
        const m = this.tablets.get(`${s}:${id}`)!;
        const front = (m.material as THREE.Material[])[0] as THREE.MeshStandardMaterial;
        const on = ch?.power === id;
        front.emissiveIntensity = on ? RUNE_CHOSEN : ch ? RUNE_IDLE * 0.4 : RUNE_IDLE;
        if (!m.userData.casting) m.position.y = on ? 0.12 : 0.03;
        front.color.set(ch && !on ? '#777' : '#fff');
      });
    }
    // play any new recorded roll
    if (state.rollAnim && !this.played.has(state.rollAnim.id)) {
      this.played.add(state.rollAnim.id);
      this.playRoll(state.rollAnim);
    }
  }

  private arcTo(o: DieObj, pos: THREE.Vector3, quat: THREE.Quaternion, dur = this.reducedMotion ? 300 : 650) {
    const p0 = o.mesh.position.clone();
    const q0 = o.mesh.quaternion.clone();
    const h = 0.6 + p0.distanceTo(pos) * 0.15;
    o.busy++;
    this.tweens.add(
      dur,
      (k) => {
        o.mesh.position.lerpVectors(p0, pos, k);
        o.mesh.position.y += Math.sin(k * Math.PI) * h;
        o.mesh.quaternion.slerpQuaternions(q0, quat, k);
      },
      { done: () => o.busy--, ease: ease.inOutCubic },
    );
  }

  private setGems(seat: Seat, hp: number, force: boolean) {
    // nothing animates while hidden: snap instead of queueing tweens for the return
    force = force || document.hidden || performance.now() < this.snapUntil;
    const prev = this.gemShown[seat];
    if (hp === prev && !force) return;
    this.gemShown[seat] = hp;
    this.gems[seat].forEach((g, j) => {
      const alive = j < hp;
      const was = j < prev;
      if (force || alive === was) {
        if (force) g.userData.anim = (g.userData.anim ?? 0) + 1;
        if (force || !g.userData.anim) g.visible = alive;
        if (force) g.scale.setScalar(g.userData.s);
        g.position.copy(this.gemPos(seat, j));
        return;
      }
      if (!alive) this.breakGem(seat, j);
      else this.growGem(seat, j);
    });
  }

  private breakGem(seat: Seat, j: number) {
    const g = this.gems[seat][j];
    const home = this.gemPos(seat, j);
    const s0 = g.userData.s;
    const dir = new THREE.Vector3((Math.random() - 0.5) * 0.8, 1, (Math.random() - 0.5) * 0.8);
    const id = (g.userData.anim = (g.userData.anim ?? 0) + 1);
    this.burst(home.clone().add(new THREE.Vector3(0, 0.15, 0)), { gemsOf: seat }, 10, 0.5);
    this.sound('gem', 140, () => sfx.gem());
    this.tweens.add(
      750,
      (k) => {
        if (g.userData.anim !== id) return;
        // lit from inside for a moment (read live: the look may change meanwhile)
        if (k < 0.3) g.material = this.gemKits[seat].hit;
        else dressGem(g, this.gemKits[seat], j);
        g.position.copy(home).addScaledVector(dir, k * 1.1);
        g.position.y += Math.sin(k * Math.PI) * 0.4;
        g.rotation.x += 0.2;
        g.scale.setScalar(s0 * (k < 0.2 ? 1 + k * 2.5 : 1.5 * (1 - k)));
      },
      {
        ease: ease.linear,
        done: () => {
          dressGem(g, this.gemKits[seat], j);
          if (g.userData.anim !== id) return;
          g.userData.anim = 0;
          g.visible = false;
          g.position.copy(home);
          g.rotation.x = 0;
          g.scale.setScalar(s0);
        },
      },
    );
  }

  private growGem(seat: Seat, j: number) {
    const g = this.gems[seat][j];
    const s0 = g.userData.s;
    const id = (g.userData.anim = (g.userData.anim ?? 0) + 1);
    g.visible = true;
    g.position.copy(this.gemPos(seat, j));
    g.scale.setScalar(0.001);
    this.burst(g.position.clone().add(new THREE.Vector3(0, 0.1, 0)), { gemsOf: seat }, 6, 0.4);
    // during a battle the healing projectile's landing is the sound; this is only the fallback
    if (j % 3 === 0 && this.clock >= this.quietUntil.gem[seat]) this.sound('heal', 200, () => sfx.heal());
    this.tweens.add(600, (k) => g.userData.anim === id && g.scale.setScalar(Math.max(0.001, s0 * k)), {
      ease: ease.outBack,
      delay: (j % 3) * 60,
      done: () => {
        if (g.userData.anim === id) g.userData.anim = 0;
      },
    });
  }

  private setTokens(seat: Seat, n: number, force: boolean) {
    force = force || document.hidden || performance.now() < this.snapUntil;
    const prev = this.tokenShown[seat];
    if (n === prev && !force) return;
    this.tokenShown[seat] = Math.min(n, MAX_TOKENS);
    this.tokens[seat].forEach((t, k) => {
      const home = this.tokenPos(seat, k);
      const on = k < n;
      const was = k < prev;
      if (force || on === was) {
        if (force || !t.userData.anim) {
          t.userData.anim = (t.userData.anim ?? 0) + 1;
          t.visible = on;
          t.position.copy(home);
          t.scale.setScalar(1);
          t.userData.anim = 0;
        }
        return;
      }
      const id = (t.userData.anim = (t.userData.anim ?? 0) + 1);
      if (on) {
        t.visible = true;
        const delay = (k - prev) * 70;
        t.position.copy(home).add(new THREE.Vector3(0, 1.2, 0));
        t.scale.setScalar(1);
        this.tweens.add(
          420,
          (e) => {
            if (t.userData.anim !== id) return;
            t.position.copy(home);
            t.position.y += (1 - e) * 1.2;
          },
          {
            delay,
            ease: ease.outCubic,
            done: () => {
              if (t.userData.anim !== id) return;
              t.userData.anim = 0;
              if (this.clock >= this.quietUntil.token[seat]) this.sound('coin', 80, () => sfx.coin());
            },
          },
        );
      } else {
        const delay = (prev - 1 - k) * 60;
        this.tweens.add(
          380,
          (e) => {
            if (t.userData.anim !== id) return;
            t.position.copy(home);
            t.position.y += e * 0.8;
            t.scale.setScalar(Math.max(0.001, 1 - e));
          },
          {
            delay,
            ease: ease.inQuad,
            done: () => {
              if (t.userData.anim !== id) return;
              t.userData.anim = 0;
              t.visible = false;
              t.scale.setScalar(1);
              t.position.copy(home);
            },
          },
        );
      }
    });
  }

  // ---------- rolling ----------

  /** Screen position of a die (for tests and tooling). */
  dieScreen(seat: Seat, i: number) {
    const v = this.dice[seat][i].mesh.position.clone().project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height, visible: this.dice[seat][i].mesh.visible };
  }

  /** Screen position of a power tablet (for tests and tooling). */
  tabletScreen(seat: Seat, k: number) {
    const m = this.tablets.get(`${seat}:${this.tabletIds[seat][k]}`);
    if (!m) return null;
    const v = m.position.clone().add(new THREE.Vector3(0, 0, 0)).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  /** Marks a recorded roll as already seen, so a freshly mounted scene doesn't replay it. */
  skipRoll(id: string | undefined) {
    if (id) this.played.add(id);
  }

  playRoll(anim: RollAnim) {
    const seat = anim.seat;
    const dur = (anim.frames.length / anim.fps) * 1000;
    const entry = anim.dice.map(() => new THREE.Vector3());
    const pre = 280;
    anim.dice.forEach((i, k) => {
      const o = this.dice[seat][i];
      o.rollingUntil = this.tweens.now + dur + pre + 50;
      o.mesh.visible = true;
      o.visible = true;
      o.halo.visible = false;
      o.ban.visible = false;
      // dice fly in from the owner's hand
      entry[k] = this.bowlToWorld(seat, (k - 2.5) * 0.3, 2.6, 3.2);
      o.mesh.position.copy(entry[k]);
    });
    this.rollPlays.push({ anim, start: this.tweens.now, dur: dur + pre, entry });
    sfx.roll(anim.dice.length);
    this.tweens.after(pre + 250, () => sfx.roll(Math.max(2, anim.dice.length - 2)));
  }

  private stepRolls() {
    const now = this.tweens.now;
    const pre = 280;
    this.rollPlays = this.rollPlays.filter((r) => {
      const t = now - r.start;
      const { anim } = r;
      anim.dice.forEach((i, k) => {
        const o = this.dice[anim.seat][i];
        const f0 = anim.frames[0];
        if (t < pre) {
          const e = ease.inQuad(t / pre);
          const p = this.bowlToWorld(anim.seat, f0[k * 7], f0[k * 7 + 1], f0[k * 7 + 2]);
          o.mesh.position.lerpVectors(r.entry[k], p, e);
          o.mesh.rotation.x += 0.3;
          o.mesh.rotation.z += 0.25;
          return;
        }
        const ft = ((t - pre) / 1000) * anim.fps;
        const a = Math.min(anim.frames.length - 1, Math.floor(ft));
        const b = Math.min(anim.frames.length - 1, a + 1);
        const u = Math.min(1, ft - a);
        const A = anim.frames[a];
        const B = anim.frames[b];
        const j = k * 7;
        const pos = new THREE.Vector3(
          A[j] + (B[j] - A[j]) * u,
          A[j + 1] + (B[j + 1] - A[j + 1]) * u,
          A[j + 2] + (B[j + 2] - A[j + 2]) * u,
        );
        const qa = new THREE.Quaternion(A[j + 3], A[j + 4], A[j + 5], A[j + 6]).normalize();
        const qb = new THREE.Quaternion(B[j + 3], B[j + 4], B[j + 5], B[j + 6]).normalize();
        o.mesh.position.copy(this.bowlToWorld(anim.seat, pos.x, pos.y, pos.z));
        o.mesh.quaternion.copy(this.yaw(anim.seat).multiply(qa.slerp(qb, u)));
      });
      if (t >= r.dur) {
        sfx.clack();
        anim.dice.forEach((i) => {
          const o = this.dice[anim.seat][i];
          o.rollingUntil = 0;
        });
        if (this.state && this.lastInfo) this.sync(this.state, this.lastInfo);
        return false;
      }
      return true;
    });
  }

  // ---------- loop ----------

  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    if (now - this.last < this.plan.moveMs) return;
    // real time since the last frame (capped, so a stalled tab doesn't jump), scaled by speed
    const realMs = Math.min(100, Math.max(0, now - this.last));
    this.last = now;
    this.clock += realMs * this.speed;
    const dt = Math.min(0.05, realMs / 1000) * this.speed;
    let busy = this.tweens.active || this.rollPlays.length > 0 || this.particles.length > 0;
    this.tweens.tick(this.clock);
    this.stepRolls();
    this.turnTablets();
    // on real time: the battle speed does not hurry the toss
    if (this.coin.step(realMs, this.coinPlace())) busy = true;
    // dice ease toward their targets unless scripted
    const k = 1 - Math.exp(-dt * 12);
    for (const s of [0, 1] as Seat[])
      for (const o of this.dice[s]) {
        if (o.busy > 0 || o.rollingUntil > this.clock || !o.visible) continue;
        if (o.mesh.position.distanceToSquared(o.targetPos) < 1e-8 && Math.abs(o.mesh.quaternion.dot(o.targetQuat)) > 1 - 1e-9) continue;
        o.mesh.position.lerp(o.targetPos, k);
        o.mesh.quaternion.slerp(o.targetQuat, k);
        busy = true;
      }
    // particles
    this.particles = this.particles.filter((p) => {
      p.age += dt;
      const u = p.age / p.life;
      if (u >= 1) {
        this.scene.remove(p.sprite);
        p.sprite.material.dispose();
        return false;
      }
      p.sprite.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(0.92);
      p.sprite.scale.setScalar(p.sprite.scale.x + p.grow * dt);
      p.sprite.material.opacity = 1 - u;
      p.sprite.material.rotation += p.spin * dt;
      return true;
    });
    if (this.updateCamera(dt, Math.min(0.05, realMs / 1000))) busy = true;
    // Render on demand: every frame while something moves; when idle as often as the graphics level
    // allows for the firelight flicker, and not at all without it (the light is steady then).
    const flicker = !this.reducedMotion && this.plan.alive;
    if (!busy && !this.dirty && (!flicker || now - this.lastRender < this.plan.idleMs)) return;
    this.fire.intensity = flicker ? 8 + Math.sin(now * 0.011) * 1.2 + Math.sin(now * 0.027) * 0.8 + Math.random() * 0.6 : 8.6;
    const moved = busy || this.dirty;
    this.dirty = false;
    this.lastRender = now;
    this.motes.points.visible = flicker;
    if (flicker) {
      this.motes.update(now / 1000);
      auroraTime.value = now / 1000;
    }
    // the shadows only change when something moved, not with the flicker of the fire
    if (this.coldView) this.warmView();
    this.renderer.shadowMap.needsUpdate = moved;
    this.renderer.render(this.scene, this.camera);
  };

  // ---------- effects ----------

  private burst(at: THREE.Vector3, kind: Spark, n = 12, size = 0.35) {
    if (this.flushing) return;
    for (let k = 0; k < n; k++) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: this.spriteOf(kind), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
      );
      s.position.copy(at);
      s.scale.setScalar(size * (0.5 + Math.random()));
      this.scene.add(s);
      this.particles.push({
        sprite: s,
        vel: new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4),
        life: 0.45 + Math.random() * 0.35,
        age: 0,
        grow: 0.4,
        spin: (Math.random() - 0.5) * 6,
      });
    }
  }

  private flash(at: THREE.Vector3, kind: Spark, size = 1.4, life = 0.5) {
    if (this.reducedMotion || this.flushing) return;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.spriteOf(kind), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    s.position.copy(at);
    s.scale.setScalar(size * 0.4);
    this.scene.add(s);
    this.particles.push({ sprite: s, vel: new THREE.Vector3(), life, age: 0, grow: size * 3, spin: 0 });
  }

  /** Projects a world point to a temporary screen anchor for DOM floating text. */
  private anchor(at: THREE.Vector3) {
    const v = at.clone().project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    const el = document.createElement('div');
    el.style.cssText = `position:fixed;left:${r.left + ((v.x + 1) / 2) * r.width}px;top:${r.top + ((1 - v.y) / 2) * r.height}px;width:1px;height:1px;pointer-events:none`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3000);
    return el;
  }

  private float(at: THREE.Vector3, text: string, cls: string, delay = 0, color?: string) {
    // the delay runs on the scene clock; the DOM animation is shortened by the same speed
    this.tweens.after(delay, () => {
      if (this.flushing || document.hidden) return;
      floatText(this.anchor(at), text, cls, 0, { duration: 1400 / this.speed, reduced: this.reducedMotion, color });
    });
  }
  /** "+3" over a healed pile, in the colour of its stones. */
  private floatHeal(seat: Seat, n: number, delay: number) {
    this.float(this.gemLabel(seat), `+${n}`, 'heal', delay, GEM_LOOKS[this.looks[seat].gem].text);
  }

  /**
   * Plays a sound at most once per `gap` ms of wall-clock time, whatever the animation speed
   * (at 3x a hit chain comes 3x denser, but the ear still needs the same spacing).
   */
  private sound(key: string, gap: number, play: () => void) {
    const t = performance.now();
    if (t - (this.sfxGate.get(key) ?? -Infinity) < Math.max(gap, 40)) return;
    this.sfxGate.set(key, t);
    play();
  }

  /** Something flying along an arc; returns nothing, calls onLand at the end. */
  private projectile(
    kind: 'arrow' | 'axe' | 'coin' | 'bolt' | 'heal',
    from: THREE.Vector3,
    to: THREE.Vector3,
    opts: { delay?: number; dur?: number; arc?: number; seat?: Seat; onLand?: () => void; onLaunch?: () => void } = {},
  ) {
    const { delay = 0, dur = 520, arc = 0.8, seat = 0, onLand, onLaunch } = opts;
    let obj: THREE.Object3D;
    if (kind === 'coin') {
      obj = new THREE.Mesh(this.geo.token, [this.mat.gold, this.mat.gold, this.mat.tokenTop, this.mat.gold, this.mat.gold, this.mat.gold]);
    } else if (kind === 'arrow') {
      const g = new THREE.Group();
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.7, 6), new THREE.MeshStandardMaterial({ color: '#c9a56a' }));
      shaft.rotation.x = Math.PI / 2;
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 8), new THREE.MeshStandardMaterial({ color: '#9aa4ad', metalness: 0.8, roughness: 0.3 }));
      tip.rotation.x = Math.PI / 2;
      tip.position.z = 0.4;
      const fl = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.005, 0.14), new THREE.MeshStandardMaterial({ color: '#b23a2a' }));
      fl.position.z = -0.3;
      g.add(shaft, tip, fl);
      obj = g;
    } else if (kind === 'axe') {
      const g = new THREE.Group();
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.55, 6), new THREE.MeshStandardMaterial({ color: '#7a5030' }));
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.02), new THREE.MeshStandardMaterial({ color: '#b8c0c8', metalness: 0.9, roughness: 0.25 }));
      blade.position.set(0.1, 0.2, 0);
      g.add(handle, blade);
      obj = g;
    } else {
      obj = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.spriteOf(kind === 'bolt' ? 'bolt' : { gemsOf: seat }), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      obj.scale.setScalar(0.7);
    }
    obj.visible = false;
    this.scene.add(obj);
    const p = new THREE.Vector3();
    const prev = from.clone();
    this.tweens.add(
      dur,
      (k) => {
        obj.visible = true;
        p.lerpVectors(from, to, k);
        p.y += Math.sin(k * Math.PI) * arc;
        if (kind === 'arrow') {
          obj.position.copy(p);
          if (p.distanceToSquared(prev) > 1e-6) obj.lookAt(p.clone().add(p.clone().sub(prev)));
        } else {
          obj.position.copy(p);
          if (kind === 'axe') obj.rotation.z -= 0.45;
          if (kind === 'coin') obj.rotation.x += 0.35;
        }
        // the crackling trail is a flicker: left out with reduced motion
        if (kind === 'bolt' && !this.reducedMotion && Math.random() < 0.6) this.burst(p, 'bolt', 1, 0.25);
        prev.copy(p);
      },
      {
        delay,
        ease: kind === 'arrow' ? ease.linear : ease.inOutCubic,
        onStart: () => {
          if (kind === 'arrow') this.sound('arrow', 70, () => sfx.arrow());
          onLaunch?.();
        },
        done: () => {
          this.scene.remove(obj);
          // coins reuse the shared token geometry/materials; everything else was made for this throw
          if (kind !== 'coin')
            obj.traverse((c) => {
              const m = c as THREE.Mesh;
              if (m.geometry) m.geometry.dispose();
              if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x.dispose());
            });
          onLand?.();
        },
      },
    );
  }

  /** Moves a die toward a point, strikes it and returns. */
  private lunge(o: DieObj, to: THREE.Vector3, opts: { delay?: number; dur?: number; contactAt?: number; stopShort?: number; lift?: number; onContact?: () => void }) {
    const { delay = 0, dur = 900, contactAt = 0.45, stopShort = 0, lift = 0.5, onContact } = opts;
    const home = o.targetPos.clone();
    const q0 = o.targetQuat.clone();
    const dir = to.clone().sub(home);
    dir.y = 0;
    const len = dir.length() || 1;
    const hit = home.clone().addScaledVector(dir, Math.max(0, len - stopShort) / len);
    hit.y = to.y > 0.3 ? to.y : DIE / 2 + 0.05;
    const back = home.clone().addScaledVector(dir, -0.18 / len);
    const tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(dir.z, 0, -dir.x).normalize(), 0.5);
    o.busy++;
    let fired = false;
    this.tweens.add(
      dur,
      (_k, raw) => {
        let pos: THREE.Vector3;
        let q = q0.clone();
        if (raw < 0.14) {
          const e = raw / 0.14;
          pos = home.clone().lerp(back, e);
          pos.y += e * 0.15;
        } else if (raw < contactAt) {
          const e = ease.inQuad((raw - 0.14) / (contactAt - 0.14));
          pos = back.clone().lerp(hit, e);
          pos.y = back.y + 0.15 + (hit.y - back.y - 0.15) * e + Math.sin(e * Math.PI) * lift;
          q = q0.clone().slerp(tilt.clone().multiply(q0), e);
        } else {
          if (!fired) {
            fired = true;
            onContact?.();
          }
          const e = ease.inOutCubic((raw - contactAt) / (1 - contactAt));
          const recoil = hit.clone().lerp(home, Math.min(1, e * 1.2));
          pos = recoil;
          pos.y = hit.y + (home.y - hit.y) * e + Math.sin(e * Math.PI) * 0.35;
          q = tilt.clone().multiply(q0).slerp(q0, e);
        }
        o.mesh.position.copy(pos);
        o.mesh.quaternion.copy(q);
      },
      {
        delay,
        ease: ease.linear,
        done: () => {
          o.busy--;
          if (!fired) onContact?.();
        },
      },
    );
  }

  private hop(o: DieObj, delay = 0, h = 0.35) {
    const home = o.targetPos.clone();
    o.busy++;
    this.tweens.add(
      520,
      (k) => {
        o.mesh.position.copy(home);
        o.mesh.position.y += Math.sin(k * Math.PI) * h;
        o.mesh.rotation.y += 0.02;
      },
      { delay, ease: ease.outCubic, done: () => o.busy-- },
    );
  }

  private gemsCenter(seat: Seat) {
    const g = this.layout.gems;
    return this.P(seat, g.x, 0.15, g.z);
  }
  private tokensTop(seat: Seat, n?: number) {
    const k = Math.max(0, (n ?? this.tokenShown[seat]) - 1);
    return this.tokenPos(seat, k).add(new THREE.Vector3(0, 0.08, 0));
  }
  private tabletPos(seat: Seat, id?: PowerId | null) {
    const m = id ? this.tablets.get(`${seat}:${id}`) : undefined;
    return m ? m.position.clone().add(new THREE.Vector3(0, 0.2, 0)) : this.gemsCenter(seat);
  }
  private centre() {
    return new THREE.Vector3(0, 1.3, 0);
  }
  /** Where damage/heal numbers go: just past the gem pile, toward the middle of the table (not on the gems). */
  private gemLabel(seat: Seat) {
    const g = this.layout.gems;
    const { base, extra } = gemRows(this.layout, this.gemCap);
    return this.P(seat, g.x, 0.5, g.z - (base / 2 + Math.max(0, extra)) * g.d - 0.25);
  }
  /** Over the middle of a seat's blocking dice (or its kept row when none are given). */
  private rowLabel(seat: Seat, dice: number[]) {
    const pts = dice.length ? dice.map((i) => this.dice[seat][i].targetPos) : [0, 5].map((i) => this.slotPos(seat, i));
    const c = new THREE.Vector3();
    pts.forEach((p) => c.add(p));
    return c.divideScalar(pts.length).setY(DIE + 0.45);
  }

  /** Raises a tablet, turns it toward the camera and lets the rune flare over the table. */
  private cast(seat: Seat, id: PowerId, ok: boolean) {
    const m = this.tablets.get(`${seat}:${id}`);
    const def = POWERS[id];
    if (!m) return;
    // read live: a resize during the cast moves the stone's place
    const home = (): THREE.Vector3 => m.userData.home;
    // so is the face: the look may be swapped while the stone is up
    const front = () => (m.material as THREE.Material[])[0] as THREE.MeshStandardMaterial;
    const up = home().clone().lerp(new THREE.Vector3(0, 0, 0), 0.25);
    up.y = 1.4;
    m.userData.casting = true;
    const camQ = new THREE.Quaternion();
    this.tweens.add(
      1600,
      (_k, raw) => {
        const a = raw < 0.35 ? ease.outCubic(raw / 0.35) : raw > 0.8 ? 1 - ease.inOutCubic((raw - 0.8) / 0.2) : 1;
        m.position.lerpVectors(home(), up, a);
        // face the camera while raised
        camQ.copy(this.camera.quaternion);
        m.quaternion.slerpQuaternions(m.userData.homeQ, camQ, a);
        front().emissiveIntensity = ok ? RUNE_IDLE + a * (RUNE_CAST - RUNE_IDLE) * (this.reducedMotion ? 0.85 : 0.85 + Math.sin(raw * 30) * 0.15) : RUNE_IDLE * (1 - a);
      },
      {
        ease: ease.linear,
        done: () => {
          m.position.copy(home());
          m.quaternion.copy(m.userData.homeQ);
          m.userData.casting = false;
          if (this.state && this.lastInfo) this.sync(this.state, this.lastInfo);
        },
      },
    );
    // the rune itself rises above the table
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: runeSprite(def.rune, def.hue), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    s.position.copy(up);
    s.scale.setScalar(0.1);
    this.scene.add(s);
    this.tweens.add(
      1400,
      (_k, raw) => {
        const t = this.centre();
        s.position.lerpVectors(up, t, ease.outCubic(Math.min(1, raw * 1.6)));
        const sc = ok ? (raw < 0.6 ? raw * 4 : 2.4 + (raw - 0.6) * 3) : raw * 1.5;
        s.scale.setScalar(sc);
        (s.material as THREE.SpriteMaterial).opacity = raw < 0.7 ? 1 : 1 - (raw - 0.7) / 0.3;
        if (!ok) (s.material as THREE.SpriteMaterial).color.set('#777');
      },
      {
        delay: 250,
        ease: ease.linear,
        done: () => {
          this.scene.remove(s);
          s.material.map?.dispose();
          s.material.dispose();
        },
      },
    );
    if (ok) this.tweens.after(750, () => this.flash(this.centre(), 'gold', 2.2, 0.6));
  }

  /** Plays the visuals for one resolution event. Timings match Board's timing(). */
  playEvent(e: ResolveEvent, state: GameState, hit: (seat: Seat) => void) {
    // a hidden tab doesn't render: Board's sync snaps the numbers, nothing should queue up
    if (document.hidden || this.disposed) return;
    const STAGGER = 280;
    const EXTRA = 110;
    const o = (e.p === 0 ? 1 : 0) as Seat;
    const dieOf = (s: Seat, i: number) => this.dice[s][i];
    switch (e.t) {
      case 'gold':
        e.dice.forEach((d, k) => {
          const die = dieOf(e.p, d);
          this.hop(die, k * GOLD_COIN.step, 0.45);
          this.tweens.after(k * GOLD_COIN.step + 150, () => this.flash(die.targetPos.clone().add(new THREE.Vector3(0, 0.3, 0)), 'gold', 0.9, 0.4));
          this.projectile('coin', die.targetPos.clone().add(new THREE.Vector3(0, 0.4, 0)), this.tokensTop(e.p, this.tokenShown[e.p] + k + 1), {
            delay: GOLD_COIN.delay + k * GOLD_COIN.step,
            dur: GOLD_COIN.dur,
            arc: 1.1,
            onLand: () => this.sound(`coin${e.p}`, 60, () => sfx.coin()),
          });
        });
        this.quiet('token', e.p);
        this.float(this.tokensTop(e.p), `+${e.amount}`, 'gain', 850);
        break;

      case 'steal': {
        e.dice.forEach((d, k) => {
          const die = dieOf(e.p, d);
          const target = this.tokensTop(o);
          this.lunge(die, target, {
            delay: k * STEAL.step,
            dur: STEAL.lunge,
            contactAt: STEAL.contactAt,
            stopShort: 0.25,
            lift: 0.8,
            onContact: () => {
              // the grab sound lands with the hit, once per die (a few at most)
              if (k < 3) this.sound('steal', 60, () => sfx.steal());
              this.burst(target, 'steal', 8, 0.35);
              if (k < e.amount) {
                this.projectile('coin', target, die.targetPos.clone().add(new THREE.Vector3(0, 0.45, 0)), { dur: 560, arc: 0.6 });
                this.projectile('coin', die.targetPos.clone().add(new THREE.Vector3(0, 0.45, 0)), this.tokensTop(e.p, this.tokenShown[e.p] + k + 1), {
                  delay: STEAL.back,
                  dur: STEAL.dur,
                  arc: 0.9,
                  onLand: () => this.sound(`coin${e.p}`, 60, () => sfx.coin()),
                });
              }
            },
          });
        });
        if (e.amount) this.quiet('token', e.p, 4000);
        if (!e.amount) this.float(this.tokensTop(o), tr('float.empty'), 'muted', 600);
        else {
          this.float(this.tokensTop(o), `-${e.amount}`, 'loss', 600);
          this.float(this.tokensTop(e.p), `+${e.amount}`, 'gain', 1300);
        }
        break;
      }

      case 'clash': {
        const melee = e.kind === 'melee';
        const gems = this.gemsCenter(o);
        const byDice = e.blockDice.length;
        const allHits = e.hitDice.length + Math.min(e.extraHits, 12);
        const blockedK = (k: number) => k < e.blocked && k < allHits;
        const strike = () => {
          this.sound('strike', 40, () => sfx.hit(melee ? 'axe' : 'arrow'));
          this.burst(gems, 'blood', 10, 0.45);
          hit(o);
        };
        // extra hits come in a fast chain: one light sound each, the full one every 3rd
        const chainStrike = (x: number) => {
          if (x % 3 === 0) this.sound('strike', 40, () => sfx.hit(melee ? 'axe' : 'arrow'));
          else this.sound('chain', 60, () => sfx.hit('bolt'));
          this.burst(gems, 'blood', 6, 0.4);
          hit(o);
        };
        e.hitDice.forEach((d, k) => {
          const a = dieOf(e.p, d);
          const delay = k * STAGGER;
          const blocked = blockedK(k);
          const def = blocked && byDice ? dieOf(o, e.blockDice[k % byDice]) : null;
          if (melee) {
            if (blocked) {
              const meet = def ? a.targetPos.clone().lerp(def.targetPos, 0.5) : a.targetPos.clone().lerp(new THREE.Vector3(a.targetPos.x, 0, 0), 0.9);
              meet.y = DIE / 2 + 0.25;
              this.lunge(a, meet, {
                delay,
                stopShort: DIE * 0.55,
                lift: 0.4,
                onContact: () => {
                  sfx.block('axe');
                  this.burst(meet, 'spark', 14, 0.4);
                  this.flash(meet, 'spark', 0.9, 0.3);
                },
              });
              if (def) this.lunge(def, meet, { delay, stopShort: DIE * 0.55, lift: 0.4 });
            } else {
              this.lunge(a, gems, { delay, stopShort: 0.2, lift: 1.0, onContact: strike });
            }
          } else {
            this.hop(a, delay, 0.25);
            const from = a.targetPos.clone().add(new THREE.Vector3(0, 0.35, 0));
            if (blocked) {
              const catchPt = def ? def.targetPos.clone().lerp(a.targetPos, 0.35) : a.targetPos.clone().lerp(new THREE.Vector3(a.targetPos.x, 0, 0), 0.8);
              catchPt.y = DIE / 2 + 0.3;
              if (def) this.lunge(def, catchPt, { delay: delay + 60, contactAt: 0.4, lift: 0.3 });
              this.projectile('arrow', from, catchPt, {
                delay: delay + 80,
                dur: 360,
                arc: 0.4,
                onLand: () => {
                  sfx.block('arrow');
                  this.burst(catchPt, 'spark', 12, 0.35);
                },
              });
            } else {
              this.projectile('arrow', from, gems, { delay: delay + 80, dur: 440, arc: 1.2, onLand: strike });
            }
          }
        });
        const extra = Math.min(e.extraHits, 12);
        const start = e.hitDice.length * STAGGER + 300;
        const src = this.tabletPos(e.p, state.players[e.p].pick?.power).add(new THREE.Vector3(0, 0.5, 0));
        if (extra) this.tweens.after(start - 200, () => this.flash(src, 'gold', 1.2, 0.4));
        for (let x = 0; x < extra; x++) {
          const k = e.hitDice.length + x;
          const blocked = blockedK(k);
          const tgt = blocked && byDice ? dieOf(o, e.blockDice[k % byDice]).targetPos.clone().add(new THREE.Vector3(0, 0.3, 0)) : gems;
          this.projectile(melee ? 'axe' : 'arrow', src, tgt, {
            delay: start + x * EXTRA,
            dur: 520,
            arc: melee ? 1 : 1.4,
            onLand: () => {
              if (blocked) {
                if (x % 3 === 0) this.sound('block', 40, () => sfx.block(melee ? 'axe' : 'arrow'));
                this.burst(tgt, 'spark', 8, 0.3);
              } else chainStrike(x);
            },
          });
        }
        const last = Math.max(0, e.hitDice.length - 1) * STAGGER + 400 + (extra ? e.hitDice.length * STAGGER + extra * EXTRA + 300 : 0);
        // damage beside the defender's gems, blocks over the defender's blocking dice
        const nBlocked = Math.min(e.blocked, allHits);
        if (e.dmg) this.float(this.gemLabel(o), `-${e.dmg}`, 'loss', last + 120);
        if (nBlocked) {
          const txt = e.dmg ? tr('float.blockedN', { n: nBlocked }) : tr('float.blocked');
          this.float(this.rowLabel(o, e.blockDice), txt, 'block', e.dmg ? last + 260 : last + 120);
        } else if (!e.dmg) this.float(this.rowLabel(o, e.blockDice), tr('float.blocked'), 'block', last + 120);
        break;
      }

      case 'effect': {
        this.cast(e.p, e.power, true);
        // one sound per landing projectile; the gems/tokens Board updates at the same moment stay silent
        if (e.kind === 'heal') {
          this.quiet('gem', e.p);
          this.projectile('heal', this.centre(), this.gemsCenter(e.p), { delay: EFFECT_GO, dur: HEAL_DUR, arc: 0.6, seat: e.p, onLand: () => this.sound('heal', 200, () => sfx.heal()) });
          this.floatHeal(e.p, e.amount, EFFECT_GO + HEAL_DUR);
        } else {
          this.quiet('token', e.p);
          for (let k = 0; k < Math.min(MAX_COINS, e.amount); k++)
            this.projectile('coin', this.centre(), this.tokensTop(e.p), { delay: EFFECT_GO + k * EFFECT_COIN_STEP, dur: COIN_DUR, onLand: () => this.sound(`coin${e.p}`, 80, () => sfx.coin()) });
          this.float(this.tokensTop(e.p), `+${e.amount}`, 'gain', EFFECT_GO + COIN_DUR);
        }
        break;
      }

      case 'power': {
        this.cast(e.p, e.power, e.ok);
        if (!e.ok) {
          this.tweens.after(700, () => sfx.fail());
          this.float(this.centre(), tr('float.noTokens'), 'muted', 800);
          break;
        }
        sfx.power();
        this.float(this.tokensTop(e.p), `-${e.cost}`, 'loss', 200);
        const c = this.centre();
        const amt = e.amount ?? 0;
        const go = POWER_GO;
        switch (e.power) {
          case 'thunder':
            for (let k = 0; k < amt; k++)
              this.projectile('bolt', c, this.gemsCenter(o), {
                delay: go + k * BOLT.step,
                dur: BOLT.dur,
                arc: 0.2,
                onLand: () => {
                  this.sound('thunder', 60, () => sfx.hit('bolt'));
                  this.flash(this.gemsCenter(o), 'bolt', 1.4, 0.3);
                  hit(o);
                },
              });
            if (amt) this.float(this.gemLabel(o), `-${amt}`, 'loss', go + 600);
            break;
          case 'apple':
            this.quiet('gem', e.p);
            this.projectile('heal', c, this.gemsCenter(e.p), { delay: go, dur: HEAL_DUR, seat: e.p, onLand: () => this.sound('heal', 200, () => sfx.heal()) });
            this.floatHeal(e.p, amt, go + 500);
            break;
          case 'skald':
          case 'offering':
            if (e.sacrificed) this.float(this.gemLabel(e.p), `-${e.sacrificed}`, 'loss', 300);
            if (amt) this.quiet('token', e.p);
            for (let k = 0; k < Math.min(MAX_COINS, amt); k++)
              this.projectile('coin', c, this.tokensTop(e.p), { delay: go + k * POWER_COIN_STEP, dur: COIN_DUR, onLand: () => this.sound(`coin${e.p}`, 80, () => sfx.coin()) });
            if (amt) this.float(this.tokensTop(e.p), `+${amt}`, 'gain', go + 500);
            break;
          case 'doom':
          case 'bloodpledge':
            if (e.sacrificed) this.float(this.gemLabel(e.p), `-${e.sacrificed}`, 'loss', 300);
            if (amt) this.tweens.after(go, () => sfx.steal());
            for (let k = 0; k < Math.min(MAX_COINS, amt); k++)
              this.projectile('coin', this.tokensTop(o), c, { delay: go + k * DRAIN.step, dur: DRAIN.dur, arc: 0.5, onLand: () => this.sound('coinc', 80, () => sfx.coin()) });
            if (amt) this.float(this.tokensTop(o), `-${amt}`, 'loss', go + 200);
            this.tweens.after(go + 500, () => this.burst(c, 'blood', 16, 0.5));
            break;
          case 'trick':
            (e.targets ?? []).forEach((d, k) => {
              const t = dieOf(o, d).targetPos.clone().add(new THREE.Vector3(0, 0.2, 0));
              this.projectile('bolt', c, t, { delay: go + k * TRICK.step, dur: TRICK.dur, arc: 0.3, onLand: () => (sfx.hit('bolt'), this.burst(t, 'steal', 10, 0.35)) });
            });
            break;
          case 'thief': {
            const t = this.tabletPos(o, state.players[o].pick?.power);
            this.projectile('bolt', c, t, { delay: go, dur: 420, onLand: () => (sfx.hit('bolt'), this.burst(t, 'spark', 14, 0.45)) });
            break;
          }
          case 'might':
            state.players[o].dice.forEach((d, i) => {
              if (d.face >= 0 && DICE[i][d.face].kind === 'helm') {
                const t = dieOf(o, i).targetPos.clone().add(new THREE.Vector3(0, 0.2, 0));
                this.projectile('bolt', c, t, {
                  delay: go,
                  dur: 420,
                  onLand: () => {
                    this.sound('might', 80, () => sfx.block('axe'));
                    this.burst(t, 'spark', 10, 0.3);
                  },
                });
              }
            });
            break;
          default:
            state.players[e.p].dice.forEach((d, i) => {
              if (d.face < 0) return;
              const k = DICE[i][d.face].kind;
              const on =
                (e.power === 'fury' && k === 'axe') ||
                ((e.power === 'hunt' || e.power === 'aim') && k === 'arrow') ||
                ((e.power === 'unbroken' || e.power === 'watch') && (k === 'helm' || k === 'shield')) ||
                (e.power === 'plenty' && k === e.face) ||
                (e.power === 'grip' && k === 'axe');
              if (on) {
                this.hop(dieOf(e.p, i), go + i * 60, 0.3);
                this.tweens.after(go + i * 60, () => {
                  this.sound('empower', 90, () => sfx.clack());
                  this.flash(dieOf(e.p, i).targetPos.clone(), 'gold', 0.9, 0.4);
                });
              }
            });
        }
        break;
      }
    }
  }
}
