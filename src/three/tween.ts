// Minimal tween runner driven by the render loop.

export type Ease = (t: number) => number;
export const ease = {
  linear: (t: number) => t,
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inOutCubic: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: (t: number) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
  inQuad: (t: number) => t * t,
};

interface Tween {
  start: number;
  dur: number;
  update: (k: number, raw: number) => void;
  done?: () => void;
  ease: Ease;
  started: boolean;
  onStart?: () => void;
}

export class Tweens {
  private list: Tween[] = [];
  now = 0;

  add(
    dur: number,
    update: (k: number, raw: number) => void,
    opts: { delay?: number; ease?: Ease; done?: () => void; onStart?: () => void } = {},
  ) {
    this.list.push({
      start: this.now + (opts.delay ?? 0),
      dur: Math.max(1, dur),
      update,
      done: opts.done,
      ease: opts.ease ?? ease.inOutCubic,
      started: false,
      onStart: opts.onStart,
    });
  }

  /** Calls fn after a delay, in render-loop time. */
  after(delay: number, fn: () => void) {
    this.add(1, () => {}, { delay, done: fn });
  }

  tick(now: number) {
    this.now = now;
    const done = new Set<Tween>();
    for (const t of this.list.slice()) {
      if (now < t.start) continue;
      if (!t.started) {
        t.started = true;
        t.onStart?.();
      }
      const raw = Math.min(1, (now - t.start) / t.dur);
      t.update(t.ease(raw), raw);
      if (raw >= 1) {
        done.add(t);
        t.done?.();
      }
    }
    // tweens added from callbacks are already in this.list and are kept
    this.list = this.list.filter((t) => !done.has(t));
  }

  /** True while any tween (or delayed call) is pending. */
  get active() {
    return this.list.length > 0;
  }

  clear() {
    this.list = [];
  }
}
