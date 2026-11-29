import type { TrapSnap } from '../systems/Traps';
import type { TricksSnap } from '../systems/Tricks';
import type { Phase } from '../scenes/GameScene';

/** Host → guest world state, sent SNAPSHOT_HZ times per second. */
export interface Snapshot {
  t: 'snap';
  lvl: number;
  gt: number;
  ph: Phase;
  x: number;
  y: number;
  vis: boolean;
  /** Runner stunned (spring knock). */
  st: boolean;
  /** Runner inside a desync zone. */
  ds: boolean;
  /** Runner facing left. */
  fx: boolean;
  tl: number;
  d: number;
  /** Deaths caused by the devil. */
  dk: number;
  ldr: string;
  /** Last death was the devil's. */
  ldd: boolean;
  en: number;
  cd: number;
  tr: TrapSnap[];
  tk: TricksSnap;
  /** Runner velocity (for the guest's plan preview). */
  vx: number;
  vy: number;
  /** Intro / plan / auto-go timers (ms). */
  it: number;
  pt: number;
  ag: number;
  /** Turn mode: the plan that's playing (empty while planning), its step, and the turn number. */
  pl: string;
  si: number;
  tn: number;
}

const PHASES: Phase[] = ['intro', 'plan', 'play', 'dead', 'clear', 'timeup'];
const num = (v: unknown, def = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : def);

/** Validate a snapshot from the network. Returns null if it is malformed. */
export function readSnapshot(m: Record<string, unknown>): Snapshot | null {
  if (!PHASES.includes(m.ph as Phase) || !Array.isArray(m.tr) || typeof m.tk !== 'object' || m.tk === null) return null;
  const tk = m.tk as Record<string, unknown>;
  return {
    t: 'snap',
    lvl: num(m.lvl),
    gt: num(m.gt),
    ph: m.ph as Phase,
    x: num(m.x),
    y: num(m.y),
    vis: !!m.vis,
    st: !!m.st,
    ds: !!m.ds,
    fx: !!m.fx,
    tl: num(m.tl),
    d: num(m.d),
    dk: num(m.dk),
    ldr: String(m.ldr ?? '').slice(0, 20),
    ldd: !!m.ldd,
    en: num(m.en),
    cd: num(m.cd),
    tr: (m.tr as TrapSnap[]).slice(0, 64),
    tk: {
      p: Array.isArray(tk.p) ? (tk.p as unknown[]).slice(0, 600).map((v) => num(v)) : [],
      s: String(tk.s ?? '').slice(0, 9),
      so: Array.isArray(tk.so) ? (tk.so as unknown[]).slice(0, 200).map((v) => num(v)) : [],
      d: Array.isArray(tk.d) ? [num(tk.d[0]), num(tk.d[1])] : [0, 0],
    },
    vx: num(m.vx),
    vy: num(m.vy),
    it: num(m.it),
    pt: num(m.pt),
    ag: num(m.ag, -1),
    pl: String(m.pl ?? '').slice(0, 40),
    si: num(m.si, -1),
    tn: num(m.tn),
  };
}
