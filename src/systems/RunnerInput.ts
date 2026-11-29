import { consumeTap, isDown } from './Keys';
import { IS_TOUCH, tilt, touch } from './Tilt';

/** What the runner is asking for this frame. */
export interface InputState {
  left: boolean;
  right: boolean;
  jump: boolean;
  /** Analog run (-1 … 1) from tilt; when set it decides the speed, not just the direction. */
  axis?: number;
}

/** A jump press, delivered when its (possibly delayed) moment arrives. */
export interface JumpPress {
  /** Could the runner jump at the moment the key was pressed? */
  grounded: boolean;
}

export const NO_INPUT: InputState = { left: false, right: false, jump: false };

/**
 * This device's runner input: keyboard (A/D or arrows, W / Space / Up), plus on
 * a touchscreen tilt to run (or the fallback buttons) and touch to jump.
 */
export function readKeyboard(): InputState {
  const s: InputState = {
    left: isDown('KeyA', 'ArrowLeft'),
    right: isDown('KeyD', 'ArrowRight'),
    // a tap shorter than a frame still counts for one frame
    jump: consumeTap('KeyW', 'Space', 'ArrowUp') || isDown('KeyW', 'Space', 'ArrowUp'),
  };
  if (IS_TOUCH) {
    s.jump = s.jump || touch.jumpHeld || touch.jumpTapped || (tilt.inUse && tilt.jumpHeld());
    touch.jumpTapped = false;
    if (!s.left && !s.right) {
      if (tilt.inUse) {
        const a = tilt.axis();
        s.axis = a;
        s.left = a < 0;
        s.right = a > 0;
      } else {
        s.left = touch.left;
        s.right = touch.right;
      }
    }
  }
  return s;
}

/**
 * Input timeline with per-input delay. Every input is stamped with the lag in
 * effect when it was made (desync zones), and takes effect that much later —
 * wherever the runner is by then. Jump presses are queued events, so a press
 * made inside a zone always fires, late, even if the runner has left the zone.
 */
export class InputTimeline {
  private items: { t: number; at: number; s: InputState }[] = [];
  private presses: { at: number; grounded: boolean }[] = [];
  private prevRawJump = false;

  /** Record this frame's raw input, made at time t with `lagMs` delay. */
  push(t: number, raw: InputState, lagMs: number, canJump: boolean) {
    this.items.push({ t, at: t + lagMs, s: { ...raw } });
    if (raw.jump && !this.prevRawJump) this.presses.push({ at: t + lagMs, grounded: canJump });
    this.prevRawJump = raw.jump;
    while (this.items.length > 2 && this.items[1].at < t - 2000) this.items.shift();
  }

  /** Held state in effect now: the newest input whose moment has come. */
  held(now: number): InputState {
    let best: { t: number; s: InputState } | null = null;
    for (const it of this.items) if (it.at <= now && (!best || it.t > best.t)) best = it;
    return best?.s ?? NO_INPUT;
  }

  /** A jump press whose moment has come, if any. */
  press(now: number): JumpPress | null {
    if (this.presses.length && this.presses[0].at <= now) return this.presses.shift()!;
    return null;
  }

  clear() {
    this.items.length = 0;
    this.presses.length = 0;
    this.prevRawJump = true; // a key still held after respawn isn't a new press
  }
}
