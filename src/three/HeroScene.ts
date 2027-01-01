import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { POWERS, type PowerId } from '../engine/data';
import { getBowl, getDice, getGem, getGfx, getStone, getTable, onBowl, onDice, onGem, onGfx, onStone, onTable } from '../ui/prefs';
import { sfx } from '../ui/sound';
import { DIE, simulateRoll, type RollAnim } from './physics';
import type { BowlId } from './bowlLooks';
import { auroraTime } from './aurora';
import { bowlKit, buildBowl } from './bowls';
import { type GemKit, disposeGems, dressGem, gemKit } from './gems';
import { type StoneKit, buildRuneStone, disposeRuneStone, disposeStoneKit, stoneKit } from './stones';
import { Motes, contactShadowTexture, hallEnvironment, tableShade } from './props';
import { GFX_PLAN, pixelRatio } from './gfx';
import { dieMats, isSmallScreen, resetDieMats } from './Scene3D';
import { applySurface, disposeTree, glowTexture, tableSurface, tokenMaps } from './textures';
import { rng } from './paint';

// The table behind the main menu: the player's own table, dice and stones by firelight. The dice are
// thrown once when it appears (the real physics) and again whenever someone taps the bowl.

/** Where the camera stands: each step of the menu looks at its own corner of the table. */
export type Shot = 'menu' | 'saga' | 'bot' | 'local' | 'net';
/** Camera place, look-at point, field of view, and the picture's shift in parts of the screen. */
type Pose = [px: number, py: number, pz: number, lx: number, ly: number, lz: number, fov: number, ox: number, oy: number];
const TALL: Record<Shot, Pose> = {
  // the bowl sits in the gap between the logo and the menu
  menu: [0.6, 9.4, 9.6, 0, 0, 0.35, 38, 0, 0.105],
  // down by the rim, face to face with the dice
  bot: [1.5, 4.3, 7.4, 0, 0.25, 0, 40, 0, 0.2],
  // straight down: two people share this table
  local: [0, 12.6, 1.6, 0, 0, 0.1, 38, 0, 0.2],
  // the rune stones: a sign sent to someone far away
  net: [-1.5, 6.6, 7.4, -0.85, 0, 1.75, 38, 0, 0.13],
  saga: [2.6, 6.4, 8.4, 0.8, 0, 0.6, 38, 0, 0.1],
};
const WIDE: Record<Shot, Pose> = {
  menu: [-1.2, 5.6, 7.4, 0, 0.1, 0.35, 30, -0.2, 0],
  bot: [1.7, 3.1, 5.6, 0, 0.2, 0.1, 30, -0.2, 0],
  local: [0, 9.6, 1.4, 0, 0, 0.1, 30, -0.2, 0],
  net: [-3.2, 4, 5.6, -0.6, 0, 1.3, 30, -0.2, 0],
  saga: [2.6, 4.4, 6.6, 0.6, 0, 0.5, 30, 0, 0],
};
const MOVE_MS = 1050;
const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

const STONES: PowerId[] = ['thunder', 'apple', 'might'];

export class HeroScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);
  private env: THREE.WebGLRenderTarget;
  private dice: THREE.Mesh[] = [];
  private motes: Motes;
  private fire: THREE.PointLight;
  private roll: { anim: RollAnim; start: number } | null = null;
  private obs: ResizeObserver;
  private raf = 0;
  private lastRender = 0;
  private dirty = true;
  private disposed = false;
  private plan = GFX_PLAN[getGfx()];
  private off: (() => void)[] = [];
  private gemKit: GemKit | null = null;
  private stoneKit: StoneKit | null = null;
  /** In front (main menu) or dimmed behind another screen: then it holds still. */
  private front = true;
  private shot: Shot = 'menu';
  private pose: Pose = TALL.menu;
  private move: { from: Pose; start: number } | null = null;

  constructor(
    private host: HTMLElement,
    private still: boolean,
  ) {
    const small = isSmallScreen();
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: this.plan.antialias, powerPreference: 'high-performance' }));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.domElement.className = 'scene-canvas';
    host.appendChild(r.domElement);

    const s = this.scene;
    s.background = new THREE.Color('#0b0806');
    s.fog = new THREE.Fog('#0b0806', 9, 17);
    this.env = hallEnvironment(r);
    s.environment = this.env.texture;
    s.environmentIntensity = 0.8;
    s.add(new THREE.HemisphereLight('#ffe9cf', '#1c1a20', 0.3));
    const key = new THREE.DirectionalLight('#ffd9ab', 2.6);
    key.position.set(-5, 8, 1.5);
    key.castShadow = true;
    key.shadow.mapSize.setScalar(this.plan.shadow);
    Object.assign(key.shadow.camera, { left: -4.5, right: 4.5, top: 4.5, bottom: -4.5 });
    key.shadow.radius = 5;
    key.shadow.bias = -0.0006;
    s.add(key);
    const cold = new THREE.DirectionalLight('#86a8ff', 0.5);
    cold.position.set(6, 5, -6);
    s.add(cold);
    this.fire = new THREE.PointLight('#ff8f3c', 14, 12, 1.7);
    this.fire.position.set(-3.6, 1.7, -1.6);
    s.add(this.fire);

    const table = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial());
    table.rotation.x = -Math.PI / 2;
    table.receiveShadow = true;
    const surface = () => {
      applySurface(table.material as THREE.MeshStandardMaterial, tableSurface(getTable()));
      this.dirty = true;
    };
    surface();
    s.add(table);
    const shade = tableShade();
    shade.scale.setScalar(0.62);
    s.add(shade);

    const put = (o: THREE.Object3D, x: number, y: number, z: number) => {
      o.position.set(x, y, z);
      o.traverse((m) => (m.castShadow = m.receiveShadow = true));
      s.add(o);
      return o;
    };
    let bowl = put(buildBowl(bowlKit(getBowl()), 1), 0, 0, 0);
    const setBowl = (id: BowlId) => {
      s.remove(bowl);
      disposeTree(bowl);
      bowl = put(buildBowl(bowlKit(id), 1), 0, 0, 0);
      this.dirty = true;
    };
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.7, 3.7),
      new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.006;
    s.add(shadow);

    let runes: THREE.Mesh[] = [];
    const setStones = () => {
      for (const m of runes) {
        s.remove(m);
        disposeRuneStone(m);
      }
      if (this.stoneKit) disposeStoneKit(this.stoneKit);
      const kit = (this.stoneKit = stoneKit(getStone()));
      runes = STONES.map((id, k) => {
        const m = buildRuneStone(kit, k + 2, POWERS[id].rune, POWERS[id].hue);
        m.rotation.set(-Math.PI / 2, 0, [0.5, 0.12, -0.32][k]);
        put(m, [-2.15, -0.98, 0.35][k], 0.03, [0.98, 1.98, 2.12][k]);
        return m;
      });
      this.dirty = true;
    };
    setStones();
    const r0 = rng(5);
    const gems: THREE.Mesh[] = [];
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh();
      m.rotation.y = r0() * 6;
      put(m, 1.72 + (i % 3) * 0.37 + r0() * 0.14, 0.08, 0.75 + Math.floor(i / 3) * 0.36 + r0() * 0.12);
      gems.push(m);
    }
    const setGems = () => {
      if (this.gemKit) disposeGems(this.gemKit);
      const kit = (this.gemKit = gemKit(getGem()));
      gems.forEach((m, i) => dressGem(m, kit, i));
      this.dirty = true;
    };
    setGems();
    const coin = new RoundedBoxGeometry(0.34, 0.055, 0.34, 2, 0.014);
    const gold = new THREE.MeshStandardMaterial({ color: '#d9a441', metalness: 0.62, roughness: 0.36, envMapIntensity: 1.8 });
    const top = new THREE.MeshStandardMaterial({ ...tokenMaps(), metalness: 0.62, roughness: 0.34, envMapIntensity: 2.2 });
    const face = [gold, gold, top, gold, gold, gold];
    for (const [x, z, n] of [
      [1.75, -0.62, 5],
      [2.16, -0.42, 3],
      [2.02, -0.98, 4],
      [2.5, 0.05, 1],
    ])
      for (let i = 0; i < n; i++) {
        const m = new THREE.Mesh(coin, face);
        m.rotation.y = 0.3 + (r0() - 0.5) * 0.35;
        put(m, x + (r0() - 0.5) * 0.03, 0.028 + i * 0.055, z + (r0() - 0.5) * 0.03);
      }

    const die = new RoundedBoxGeometry(DIE, DIE, DIE, 4, 0.055);
    for (let i = 0; i < 6; i++) this.dice.push(put(new THREE.Mesh(die, dieMats(i, getDice())), 0, -5, 0) as THREE.Mesh);
    const glow = glowTexture('rgba(255,250,210,1)', 'rgba(240,170,50,.8)');
    this.motes = new Motes(small ? 18 : 36, new THREE.Vector3(9, 3.6, 7), glow);
    s.add(this.motes.points);

    this.off = [
      onGfx((g) => {
        this.plan = GFX_PLAN[g];
        key.shadow.mapSize.setScalar(this.plan.shadow);
        key.shadow.map?.dispose();
        key.shadow.map = null;
        this.resize();
      }),
      onTable(surface),
      onBowl(setBowl),
      onGem(setGems),
      onStone(setStones),
      onDice((d) => {
        this.dice.forEach((m, i) => (m.material = dieMats(i, d)));
        this.dirty = true;
      }),
    ];
    this.obs = new ResizeObserver(() => this.resize());
    this.obs.observe(host);
    this.resize();
    document.addEventListener('visibilitychange', this.onVisibility);
    this.throwDice(false);
    this.start();
  }

  /** Moves the camera to a menu step's place; mid-move it turns from wherever it is. */
  setShot(shot: Shot, glide = true) {
    this.front = shot !== 'saga';
    this.dirty = true;
    if (shot === this.shot && glide) return;
    this.shot = shot;
    if (glide && !this.still) this.move = { from: [...this.pose] as Pose, start: performance.now() };
    else this.resize();
  }
  /** The current shot for this window's shape. */
  private target(): Pose {
    const { aspect } = this.camera;
    if (aspect < 0.9) return TALL[this.shot];
    const pull = Math.max(1, 1.55 / aspect);
    return WIDE[this.shot].map((v, i) => (i < 3 ? v * pull : v)) as Pose;
  }
  private place(p: Pose) {
    this.pose = p;
    const cam = this.camera;
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    cam.position.set(p[0], p[1], p[2]);
    cam.lookAt(p[3], p[4], p[5]);
    cam.fov = p[6];
    cam.setViewOffset(w, h, p[7] * w, p[8] * h, w, h);
    cam.updateProjectionMatrix();
    this.dirty = true;
  }
  private stepMove(now: number) {
    if (!this.move) return;
    const u = Math.min(1, Math.max(0, (now - this.move.start) / MOVE_MS));
    const to = this.target();
    const k = ease(u);
    this.place(this.move.from.map((v, i) => v + (to[i] - v) * k) as Pose);
    if (u >= 1) this.move = null;
  }
  setStill(on: boolean) {
    this.still = on;
    this.dirty = true;
  }

  /** Throws the six dice into the bowl. Reduced motion shows only how they landed. */
  throwDice(loud = true) {
    if (this.roll && loud) return;
    const { anim } = simulateRoll(0, [0, 1, 2, 3, 4, 5]);
    this.roll = { anim, start: this.still ? -1e9 : performance.now() + (loud ? 0 : 350) };
    if (loud) sfx.roll(6);
  }

  private stepRoll(now: number) {
    if (!this.roll) return;
    const { anim, start } = this.roll;
    const t = Math.max(0, ((now - start) / 1000) * anim.fps);
    const a = Math.min(anim.frames.length - 1, Math.floor(t));
    const b = Math.min(anim.frames.length - 1, a + 1);
    const u = Math.min(1, t - a);
    const qa = new THREE.Quaternion();
    const qb = new THREE.Quaternion();
    this.dice.forEach((m, k) => {
      const A = anim.frames[a].slice(k * 7, k * 7 + 7);
      const B = anim.frames[b].slice(k * 7, k * 7 + 7);
      m.position.set(A[0] + (B[0] - A[0]) * u, A[1] + (B[1] - A[1]) * u, A[2] + (B[2] - A[2]) * u);
      m.quaternion.copy(qa.set(A[3], A[4], A[5], A[6]).normalize().slerp(qb.set(B[3], B[4], B[5], B[6]).normalize(), u));
    });
    this.dirty = true;
    if (a >= anim.frames.length - 1) this.roll = null;
  }

  private resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setPixelRatio(pixelRatio(getGfx(), w, h, window.devicePixelRatio));
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.move = null;
    this.place(this.target());
  }

  private onVisibility = () => {
    if (document.hidden) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    } else if (!this.raf) this.start();
  };
  private start() {
    if (!this.disposed) this.raf = requestAnimationFrame(this.loop);
  }

  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    if (now - this.lastRender < this.plan.moveMs) return;
    this.stepRoll(now);
    this.stepMove(now);
    const alive = this.front && !this.still && this.plan.alive;
    // idle: only firelight and motes, nothing at all behind other screens
    if (!this.dirty && (!alive || now - this.lastRender < this.plan.idleMs)) return;
    this.dirty = false;
    this.lastRender = now;
    this.motes.points.visible = !this.still && this.plan.alive;
    if (alive) {
      this.motes.update(now / 1000);
      auroraTime.value = now / 1000;
      this.fire.intensity = 13 + Math.sin(now * 0.011) * 1.5 + Math.sin(now * 0.027);
    }
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.off.forEach((f) => f());
    this.obs.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    disposeTree(this.scene);
    if (this.gemKit) disposeGems(this.gemKit);
    resetDieMats();
    this.scene.environment = null;
    this.env.dispose();
    this.scene.clear();
    this.renderer.renderLists.dispose();
    this.renderer.forceContextLoss();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
