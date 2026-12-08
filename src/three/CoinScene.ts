import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { sfx } from '../ui/sound';
import { getTable } from '../ui/prefs';
import { coinEdgeTexture, coinFaceTextures, disposeTree, tableSurface } from './textures';
import { isSmallScreen } from './Scene3D';

// The coin toss that decides who goes first: a silver penny flicked into the air,
// spinning end over end, then bouncing and rattling flat on the cloth.
// The bust side up means seat 0 starts, the cross side up means seat 1 starts.

const R = 1;
const H = 0.09;
const DELAY = 0.35;
const AIR = 1.25;
const PEAK = 3.1;
const BOUNCE = 0.32;
const WOBBLE = 1.5;

export const COIN_TOTAL_MS = (DELAY + AIR + BOUNCE + WOBBLE) * 1000;

export class CoinScene {
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(34, 1, 0.1, 60);
  private coin: THREE.Mesh;
  private raf = 0;
  private t0 = performance.now();
  private obs: ResizeObserver;
  private sounds = new Set<string>();
  private pmrem: THREE.PMREMGenerator;
  private disposed = false;
  private hiddenAt = 0;

  constructor(
    private host: HTMLElement,
    private result: 0 | 1,
    private onLand: () => void,
  ) {
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio, isSmallScreen() ? 1.5 : 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.domElement.className = 'scene-canvas';
    host.appendChild(r.domElement);

    const pmrem = (this.pmrem = new THREE.PMREMGenerator(r));
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    this.scene.background = new THREE.Color('#0b0806');
    this.scene.fog = new THREE.Fog('#0b0806', 10, 22);

    const surf = tableSurface(getTable());
    const cloth = new THREE.Mesh(
      new THREE.PlaneGeometry(30, 30),
      new THREE.MeshStandardMaterial({ map: surf.map, bumpMap: surf.bump ?? null, bumpScale: surf.bumpScale ?? 1, roughness: surf.roughness, color: surf.color }),
    );
    cloth.rotation.x = -Math.PI / 2;
    cloth.receiveShadow = true;
    this.scene.add(cloth);

    this.scene.add(new THREE.HemisphereLight('#ffe6c4', '#2a1d12', 0.6));
    const key = new THREE.DirectionalLight('#ffe2bc', 2.6);
    key.position.set(-2.5, 10, 3.5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4 });
    key.shadow.radius = 4;
    key.shadow.bias = -0.0008;
    this.scene.add(key);
    const warm = new THREE.PointLight('#ff9a4a', 6, 12, 1.6);
    warm.position.set(-4, 2.5, 1);
    this.scene.add(warm);

    const bust = coinFaceTextures('bust');
    const cross = coinFaceTextures('cross');
    const metal = { metalness: 0.85, roughness: 0.42, bumpScale: 3 };
    const geo = new THREE.CylinderGeometry(R, R * 0.99, H, 96, 1);
    this.coin = new THREE.Mesh(geo, [
      new THREE.MeshStandardMaterial({ map: coinEdgeTexture(), metalness: 0.9, roughness: 0.45 }),
      new THREE.MeshStandardMaterial({ map: bust.map, bumpMap: bust.bump, ...metal }),
      new THREE.MeshStandardMaterial({ map: cross.map, bumpMap: cross.bump, ...metal }),
    ]);
    // hammered coins are never perfectly round
    this.coin.scale.set(1, 1, 0.97);
    this.coin.castShadow = true;
    this.coin.receiveShadow = true;
    this.scene.add(this.coin);

    this.obs = new ResizeObserver(() => this.resize());
    this.obs.observe(host);
    this.resize();
    document.addEventListener('visibilitychange', this.onVisibility);
    this.raf = requestAnimationFrame(this.loop);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.obs.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    disposeTree(this.scene, [this.scene.environment]);
    this.scene.environment = null;
    this.scene.clear();
    this.pmrem.dispose();
    this.renderer.renderLists.dispose();
    this.renderer.forceContextLoss();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /** Pause while the tab is hidden and carry on from the same moment of the toss afterwards. */
  private onVisibility = () => {
    if (this.disposed) return;
    if (document.hidden) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.hiddenAt = performance.now();
    } else if (!this.raf) {
      if (this.hiddenAt) this.t0 += performance.now() - this.hiddenAt;
      this.hiddenAt = 0;
      this.raf = requestAnimationFrame(this.loop);
    }
  };

  private resize() {
    this.dirty = true;
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // keep the coin a sensible size on narrow phones
    const pull = Math.max(1, 0.75 / this.camera.aspect);
    this.camera.position.set(0, 8.2 * pull, 5.6 * pull);
    this.scene.fog = new THREE.Fog('#0b0806', 10 * pull, 22 * pull);
    this.camera.lookAt(0, 0.9, 0);
    this.camera.updateProjectionMatrix();
  }

  private once(id: string, fn: () => void) {
    if (this.sounds.has(id)) return;
    this.sounds.add(id);
    fn();
  }

  private pose(t: number) {
    const halfTurns = this.result === 0 ? 10 : 9;
    const flip = new THREE.Quaternion();
    const tilt = new THREE.Quaternion();
    const pos = new THREE.Vector3(0, H / 2, 0);
    let yaw = 0.4;
    if (t < DELAY) {
      // resting on the cloth, waiting for the flick
      pos.set(-0.25, H / 2, 1.1);
    } else if (t < DELAY + AIR) {
      const u = (t - DELAY) / AIR;
      pos.set(-0.25 + u * 0.35, H / 2 + 4 * PEAK * u * (1 - u), 1.1 - u * 1.05);
      flip.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI * halfTurns * u);
      yaw = 0.4 + u * 0.9;
      this.once('flick', () => sfx.coinFlick());
    } else {
      flip.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI * halfTurns);
      yaw = 1.3;
      const b = t - DELAY - AIR;
      pos.set(0.1, H / 2, 0.05);
      if (b < BOUNCE) {
        const u = b / BOUNCE;
        pos.y += 0.38 * 4 * u * (1 - u);
        tilt.setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.35 * Math.sin(u * Math.PI));
        this.once('land1', () => sfx.coinLand());
      } else {
        // the rattle: the tilt dies away while the wobble spins faster and faster
        const w = Math.min(1, (b - BOUNCE) / WOBBLE);
        const a = 0.28 * Math.pow(1 - w, 1.6);
        const phase = 6 * Math.pow(w, 0.5) * Math.PI * 2;
        tilt.setFromAxisAngle(new THREE.Vector3(Math.cos(phase), 0, Math.sin(phase)), a);
        pos.y = H / 2 + Math.sin(a) * R;
        this.once('land2', () => sfx.coinLand());
        if (w > 0.55) this.once('rattle', () => sfx.coinFlick());
        if (w >= 1) this.once('done', () => this.onLand());
      }
    }
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.coin.quaternion.copy(tilt.multiply(q).multiply(flip));
    this.coin.position.copy(pos);
  }

  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const t = (now - this.t0) / 1000;
    // once the coin has settled, only redraw when the canvas changed size
    const still = this.sounds.has('done') && t > COIN_TOTAL_MS / 1000 + 0.2;
    if (still && !this.dirty) return;
    this.dirty = false;
    this.pose(t);
    this.renderer.render(this.scene, this.camera);
  };
  private dirty = true;
}
