import * as CANNON from 'cannon-es';

// Real dice physics: the dice are thrown into a bowl, collide with the bowl and each other,
// and the face that ends up on top is the result. A die that lands cocked (leaning on the
// wall or on another die) is picked up and flipped again, as players do at a real table.
// Everything is in the bowl's local frame; the renderer places the bowl in the world.

export const DIE = 0.42;
export const BOWL_INNER_R = 1.18;
export const FLOOR_Y = 0.14;
export const REC_FPS = 30;

/** Local face normals in the same order as DICE faces: front, back, right, left, top, bottom. */
export const FACE_NORMALS: [number, number, number][] = [
  [0, 0, 1],
  [0, 0, -1],
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
];

export interface RollAnim {
  id: string;
  seat: 0 | 1;
  dice: number[];
  /** Per frame: x,y,z,qx,qy,qz,qw for each rolled die (bowl-local). */
  frames: number[][];
  fps: number;
}

export interface RollOutcome {
  faces: number[];
  poses: number[][];
  anim: RollAnim;
}

function upFace(q: CANNON.Quaternion): { face: number; dot: number } {
  let best = 0;
  let dot = -2;
  const v = new CANNON.Vec3();
  FACE_NORMALS.forEach((n, i) => {
    q.vmult(new CANNON.Vec3(n[0], n[1], n[2]), v);
    if (v.y > dot) {
      dot = v.y;
      best = i;
    }
  });
  return { face: best, dot };
}

const r2 = (n: number) => Math.round(n * 1000) / 1000;

export function simulateRoll(seat: 0 | 1, dice: number[]): RollOutcome {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -30, 0) });
  world.allowSleep = true;
  (world.solver as CANNON.GSSolver).iterations = 14;
  world.broadphase = new CANNON.NaiveBroadphase();

  const diceMat = new CANNON.Material('dice');
  const bowlMat = new CANNON.Material('bowl');
  world.addContactMaterial(new CANNON.ContactMaterial(diceMat, bowlMat, { friction: 0.28, restitution: 0.32 }));
  world.addContactMaterial(new CANNON.ContactMaterial(diceMat, diceMat, { friction: 0.18, restitution: 0.38 }));

  // Bowl floor and a ring of walls (taller than the visible rim so nothing escapes).
  const floor = new CANNON.Body({ mass: 0, material: bowlMat });
  floor.addShape(new CANNON.Box(new CANNON.Vec3(BOWL_INNER_R + 0.4, 0.2, BOWL_INNER_R + 0.4)));
  floor.position.set(0, FLOOR_Y - 0.2, 0);
  world.addBody(floor);
  const N = 28;
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2;
    const wall = new CANNON.Body({ mass: 0, material: bowlMat });
    const half = (Math.PI * (BOWL_INNER_R + 0.15)) / N + 0.06;
    wall.addShape(new CANNON.Box(new CANNON.Vec3(0.15, 2.5, half)));
    wall.position.set(Math.cos(a) * (BOWL_INNER_R + 0.15), FLOOR_Y + 2.3, Math.sin(a) * (BOWL_INNER_R + 0.15));
    wall.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), -a);
    world.addBody(wall);
  }

  const bodies = dice.map((_, k) => {
    const b = new CANNON.Body({
      mass: 1,
      material: diceMat,
      shape: new CANNON.Box(new CANNON.Vec3(DIE / 2, DIE / 2, DIE / 2)),
      linearDamping: 0.14,
      angularDamping: 0.22,
      sleepSpeedLimit: 0.25,
      sleepTimeLimit: 0.18,
    });
    // thrown from the player's side of the bowl, a little above the rim
    const a = Math.PI / 2 + (Math.random() - 0.5) * 1.2;
    const rad = 0.55 + Math.random() * 0.35;
    b.position.set(Math.cos(a) * rad + (k % 3) * 0.12 - 0.12, 1.3 + k * 0.32 + Math.random() * 0.2, Math.sin(a) * rad);
    b.quaternion.setFromEuler(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
    b.velocity.set(-Math.cos(a) * (2 + Math.random() * 2.5) + (Math.random() - 0.5) * 2, -2 - Math.random() * 2, -Math.sin(a) * (2 + Math.random() * 2.5));
    b.angularVelocity.set((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30);
    world.addBody(b);
    return b;
  });

  const frames: number[][] = [];
  const record = () => {
    const f: number[] = [];
    for (const b of bodies) f.push(r2(b.position.x), r2(b.position.y), r2(b.position.z), r2(b.quaternion.x), r2(b.quaternion.y), r2(b.quaternion.z), r2(b.quaternion.w));
    frames.push(f);
  };

  const dt = 1 / 120;
  const perFrame = 120 / REC_FPS;
  let steps = 0;
  let nudges = 0;
  record();
  const maxSteps = 120 * 9;
  while (steps < maxSteps) {
    world.step(dt);
    steps++;
    if (steps % perFrame === 0) record();
    const settled = bodies.every((b) => b.sleepState === CANNON.Body.SLEEPING || b.velocity.length() + b.angularVelocity.length() < 0.12);
    if (!settled || steps < 60) continue;
    // Check for cocked or stacked dice and flip them again.
    const bad = bodies.filter((b) => {
      const { dot } = upFace(b.quaternion);
      const stacked = b.position.y > FLOOR_Y + DIE * 0.85;
      return dot < 0.97 || stacked;
    });
    if (!bad.length || nudges >= 5) break;
    nudges++;
    for (const b of bad) {
      b.wakeUp();
      // pick it up a little toward the middle and let it tumble
      b.velocity.set(-b.position.x * 1.5 + (Math.random() - 0.5), 3.2 + Math.random() * 1.5, -b.position.z * 1.5 + (Math.random() - 0.5));
      b.angularVelocity.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
    }
    for (const b of bodies) b.wakeUp();
  }
  // Hold the last pose for a moment, snapping each die flat onto its top face.
  record();
  const faces: number[] = [];
  const poses: number[][] = [];
  bodies.forEach((b) => {
    const { face } = upFace(b.quaternion);
    faces.push(face);
    poses.push([r2(b.position.x), r2(Math.max(FLOOR_Y + DIE / 2, Math.min(b.position.y, FLOOR_Y + DIE / 2 + 0.02))), r2(b.position.z), r2(b.quaternion.x), r2(b.quaternion.y), r2(b.quaternion.z), r2(b.quaternion.w)]);
  });
  return {
    faces,
    poses,
    anim: { id: `${seat}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`, seat, dice, frames, fps: REC_FPS },
  };
}
