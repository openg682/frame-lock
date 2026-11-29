/**
 * Position history of the runner, stamped with GAME time.
 * The devil view samples it DEVIL_DELAY_MS in the past.
 */
export interface RunnerSample {
  t: number;
  x: number;
  y: number;
  visible: boolean;
  frozen: boolean;
}

export class DelayBuffer {
  private samples: RunnerSample[] = [];

  constructor(private keepMs: number) {}

  get size(): number {
    return this.samples.length;
  }

  push(s: RunnerSample) {
    const last = this.samples[this.samples.length - 1];
    if (last && s.t <= last.t) {
      // Same timestamp (e.g. several frames while game time is stopped): replace.
      this.samples[this.samples.length - 1] = s;
    } else {
      this.samples.push(s);
    }
    // Drop samples older than we'll ever need, but always keep one before the window.
    const cutoff = s.t - this.keepMs;
    let drop = 0;
    while (drop < this.samples.length - 2 && this.samples[drop + 1].t < cutoff) drop++;
    if (drop > 0) this.samples.splice(0, drop);
  }

  clear() {
    this.samples.length = 0;
  }

  /** Interpolated sample at game time `t` (clamped to the buffer range). */
  sampleAt(t: number, out: RunnerSample): RunnerSample | null {
    const s = this.samples;
    if (s.length === 0) return null;
    if (t <= s[0].t) return Object.assign(out, s[0]);
    const last = s[s.length - 1];
    if (t >= last.t) return Object.assign(out, last);
    // binary search for the segment
    let lo = 0;
    let hi = s.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (s[mid].t <= t) lo = mid;
      else hi = mid;
    }
    const a = s[lo];
    const b = s[hi];
    // Never interpolate across a teleport (respawn) or visibility change.
    if (a.visible !== b.visible || Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 64) {
      return Object.assign(out, a);
    }
    const k = (t - a.t) / (b.t - a.t);
    out.t = t;
    out.x = a.x + (b.x - a.x) * k;
    out.y = a.y + (b.y - a.y) * k;
    out.visible = a.visible;
    out.frozen = a.frozen;
    return out;
  }
}
