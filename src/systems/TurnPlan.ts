import { CONFIG, DERIVED } from '../config';
import type { InputState } from './RunnerInput';

/**
 * Turn-based mode: the runner's plan of PLAN_STEPS actions, entered during
 * PLAN and played back STEP_MS each. Pure data + rules (and a path predictor).
 */
export type Step = 'L' | 'R' | 'J' | 'JL' | 'JR' | 'W';
export const STEPS: Step[] = ['L', 'R', 'J', 'JL', 'JR', 'W'];

/** Key code → step (A/D or arrows run, W/up jumps, Q/E jump sideways, S/down waits). */
export const KEY_TO_STEP: Record<string, Step> = {
  KeyA: 'L',
  ArrowLeft: 'L',
  KeyD: 'R',
  ArrowRight: 'R',
  KeyW: 'J',
  ArrowUp: 'J',
  Space: 'J',
  KeyQ: 'JL',
  KeyE: 'JR',
  KeyS: 'W',
  ArrowDown: 'W',
};

export const STEP_KEY: Record<Step, string> = { L: 'A', R: 'D', J: 'W', JL: 'Q', JR: 'E', W: 'S' };
export const STEP_NAME: Record<Step, string> = { L: 'left', R: 'right', J: 'jump', JL: 'jump left', JR: 'jump right', W: 'wait' };

export const isJumpStep = (s: Step) => s === 'J' || s === 'JL' || s === 'JR';
export const stepDir = (s: Step) => (s === 'L' || s === 'JL' ? -1 : s === 'R' || s === 'JR' ? 1 : 0);

/** Parse a plan string from the network ("L,R,JR"). */
export function parsePlan(v: unknown): Step[] {
  if (typeof v !== 'string') return [];
  return v
    .split(',')
    .filter((x): x is Step => (STEPS as string[]).includes(x))
    .slice(0, CONFIG.PLAN_STEPS);
}

export class TurnPlan {
  steps: Step[] = [];
  /** Step playing right now (exec), or -1. */
  index = -1;
  /** Turn number (1-based, counts up through the level). */
  turn = 0;

  get full(): boolean {
    return this.steps.length >= CONFIG.PLAN_STEPS;
  }

  push(s: Step): boolean {
    if (this.full) return false;
    this.steps.push(s);
    return true;
  }

  pop(): boolean {
    return this.steps.pop() !== undefined;
  }

  clear() {
    this.steps = [];
    this.index = -1;
  }

  /** Empty slots become WAIT. */
  lock() {
    while (this.steps.length < CONFIG.PLAN_STEPS) this.steps.push('W');
  }

  /** The runner's input `ms` into the turn. A repeated jump gets a one-frame release so it fires again. */
  inputAt(ms: number, frameMs: number): InputState {
    const i = Math.min(this.steps.length - 1, Math.floor(ms / CONFIG.STEP_MS));
    this.index = i;
    const s = this.steps[i] ?? 'W';
    const dir = stepDir(s);
    let jump = isJumpStep(s);
    const intoStep = ms - i * CONFIG.STEP_MS;
    if (jump && i > 0 && isJumpStep(this.steps[i - 1]) && intoStep < frameMs) jump = false;
    return { left: dir < 0, right: dir > 0, jump };
  }

  get totalMs(): number {
    return CONFIG.PLAN_STEPS * CONFIG.STEP_MS;
  }

  toString(): string {
    return this.steps.join(',');
  }
}

/**
 * Rough preview of where a plan goes: the runner's controller and gravity
 * against solid cells. It doesn't know about traps, tricks firing or desync
 * zones, so it's a guide, not a promise.
 */
export function predictPath(
  steps: Step[],
  start: { x: number; y: number; vx: number; vy: number },
  isSolid: (c: number, r: number) => boolean,
): { points: { x: number; y: number }[]; marks: { x: number; y: number }[] } {
  const T = CONFIG.TILE;
  const w = CONFIG.RUNNER_W;
  const h = CONFIG.RUNNER_H;
  const dt = 1 / 60;
  let { x, y, vx, vy } = start;
  const points: { x: number; y: number }[] = [{ x, y }];
  const marks: { x: number; y: number }[] = [];
  const hits = (cx: number, cy: number) => {
    const c0 = Math.floor((cx - w / 2) / T);
    const c1 = Math.floor((cx + w / 2 - 0.01) / T);
    const r0 = Math.floor((cy - h / 2) / T);
    const r1 = Math.floor((cy + h / 2 - 0.01) / T);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (c < 0 || c >= CONFIG.COLS || isSolid(c, r)) return true;
    return false;
  };
  const grounded = () => hits(x, y + 1);
  let coyote = 0;
  let prevJump = false;
  const ticks = Math.round(CONFIG.STEP_MS / (dt * 1000));
  steps.forEach((s, i) => {
    const dir = stepDir(s);
    const jump = isJumpStep(s);
    for (let k = 0; k < ticks; k++) {
      const ground = grounded();
      coyote = ground ? CONFIG.COYOTE_MS : coyote - dt * 1000;
      const held = jump && !(k === 0 && i > 0 && isJumpStep(steps[i - 1]));
      if (held && !prevJump && (ground || coyote > 0)) {
        vy = -DERIVED.JUMP_VELOCITY;
        coyote = 0;
      }
      if (!held && prevJump && vy < 0) vy *= CONFIG.JUMP_CUT;
      prevJump = held;
      let accel: number;
      if (dir !== 0) {
        accel = ground ? CONFIG.RUN_ACCEL : CONFIG.AIR_ACCEL;
        if (vx * dir < 0) accel *= CONFIG.TURN_BOOST;
      } else accel = ground ? CONFIG.RUN_DECEL : CONFIG.AIR_ACCEL * CONFIG.AIR_DRAG;
      const target = dir * CONFIG.RUN_SPEED;
      vx = vx < target ? Math.min(vx + accel * dt, target) : Math.max(vx - accel * dt, target);
      vy = Math.min(vy + CONFIG.GRAVITY * dt, CONFIG.MAX_FALL_SPEED);
      // move and collide, one axis at a time
      const nx = x + vx * dt;
      if (hits(nx, y)) {
        x = vx > 0 ? Math.floor((nx + w / 2) / T) * T - w / 2 - 0.01 : Math.floor((nx - w / 2) / T + 1) * T + w / 2 + 0.01;
        if (hits(x, y)) x -= vx * dt;
        vx = 0;
      } else x = nx;
      const ny = y + vy * dt;
      if (hits(x, ny)) {
        y = vy > 0 ? Math.floor((ny + h / 2) / T) * T - h / 2 - 0.01 : Math.floor((ny - h / 2) / T + 1) * T + h / 2 + 0.01;
        if (hits(x, y)) y -= vy * dt;
        vy = 0;
      } else y = ny;
      if (k % 3 === 0) points.push({ x, y });
      if (y > DERIVED.LEVEL_H + 40) break;
    }
    marks.push({ x, y });
  });
  return { points, marks };
}
