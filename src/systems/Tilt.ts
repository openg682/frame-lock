import { CONFIG } from '../config';

const G = 9.81;
const KEY = {
  sign: 'framelock.tiltSign',
  signY: 'framelock.tiltSignY',
  mode: 'framelock.controls',
  level: 'framelock.tiltLevel',
};

export type TiltStatus = 'off' | 'unsupported' | 'insecure' | 'denied' | 'waiting' | 'ready';
/** How a touchscreen runner moves: tilt the phone, or on-screen ◀ ▶ buttons. */
export type ControlMode = 'tilt' | 'buttons';

/** Touchscreen phone or tablet (a coarse pointer). */
export const IS_TOUCH = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
const IS_IOS = typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

function screenAngle(): number {
  const a = screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0;
  return Number(a) || 0;
}

const load = (k: string): string | null => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const save = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* not remembered */
  }
};

/**
 * Tilt controls. Reads the gravity vector (devicemotion), so it works whether
 * the phone is held upright like a steering wheel or flat:
 *  - left/right: which side of the SCREEN is lower → run (analog)
 *  - up/down: tilting the screen's top edge one way → jump (held = higher)
 *  - device axes → screen axes using the screen's rotation angle
 *  - iOS and Android report gravity with opposite signs, so each direction is
 *    learned during calibration ("tilt right", "tilt up") and remembered
 *  - smoothed, with a dead zone and a curve, then centred on the player's grip
 */
class Tilt {
  status: TiltStatus = 'off';
  /** Smoothed tilt in degrees: lateral (x) and forward/back (y). */
  deg = 0;
  pitch = 0;
  /** The player's resting grip. */
  neutral = 0;
  neutralPitch = 0;
  /** Learned directions (+1 / -1). */
  sign = 1;
  signY = 1;
  learned = false;
  learnedY = false;
  /** Motion events have arrived. */
  hasData = false;
  /** Why the last request failed (shown in the lobby). */
  error = '';
  /** Chosen by the player: tilt, or on-screen buttons. */
  mode: ControlMode = 'tilt';
  /** Sensitivity level (index into CONFIG.TILT_LEVELS). */
  level: number = CONFIG.TILT_DEFAULT_LEVEL;
  private jumping = false;
  private listening = false;

  constructor() {
    // Android reads the reaction to gravity, iOS the opposite: a sensible guess until calibrated.
    this.sign = IS_IOS ? -1 : 1;
    this.signY = IS_IOS ? -1 : 1;
    const s = load(KEY.sign);
    if (s === '1' || s === '-1') {
      this.sign = Number(s);
      this.learned = true;
    }
    const sy = load(KEY.signY);
    if (sy === '1' || sy === '-1') {
      this.signY = Number(sy);
      this.learnedY = true;
    }
    if (load(KEY.mode) === 'buttons') this.mode = 'buttons';
    const saved = load(KEY.level);
    const lv = saved === null ? NaN : Number(saved); // Number(null) is 0, which would mean LOW
    if (Number.isInteger(lv) && lv >= 0 && lv < CONFIG.TILT_LEVELS.length) this.level = lv;
  }

  /** Tilt is giving usable readings. */
  get active(): boolean {
    return this.status === 'ready' && this.hasData;
  }

  /** The runner should steer by tilt right now (chosen, and working). */
  get inUse(): boolean {
    return this.mode === 'tilt' && this.active;
  }

  setMode(m: ControlMode) {
    this.mode = m;
    save(KEY.mode, m);
  }

  /** Cycle LOW → MEDIUM → HIGH. Returns the new level's name. */
  cycleLevel(): string {
    this.level = (this.level + 1) % CONFIG.TILT_LEVELS.length;
    save(KEY.level, String(this.level));
    return this.levelName;
  }

  get levelName(): string {
    return CONFIG.TILT_LEVELS[this.level].name;
  }

  /**
   * Ask for motion access. On iOS this must run inside a tap's touchend/click
   * handler (see enableOnNextTap), and requestPermission must be called on
   * DeviceMotionEvent itself: called detached, iOS throws instead of asking.
   */
  async enable(): Promise<TiltStatus> {
    if (typeof DeviceMotionEvent === 'undefined') return (this.status = 'unsupported');
    if (!window.isSecureContext) return (this.status = 'insecure');
    const DME = DeviceMotionEvent as unknown as { requestPermission?: () => Promise<string> };
    if (typeof DME.requestPermission === 'function') {
      try {
        const answer = await DME.requestPermission(); // called as a method, synchronously within the tap
        if (answer !== 'granted') {
          this.error = '';
          return (this.status = 'denied');
        }
      } catch (e) {
        this.error = e instanceof Error ? e.message : String(e);
        return (this.status = 'denied');
      }
    }
    if (!this.listening) {
      window.addEventListener('devicemotion', this.onMotion);
      this.listening = true;
    }
    this.status = 'ready';
    return this.status;
  }

  /**
   * iOS only shows the motion prompt for a request made while handling the end
   * of a tap (touchend / click). A game's pointerdown is the START of the tap,
   * so arm a one-shot listener and ask when the finger lifts.
   */
  enableOnNextTap(done: (s: TiltStatus) => void) {
    const handler = () => {
      document.removeEventListener('touchend', handler, true);
      document.removeEventListener('click', handler, true);
      this.enable().then(done);
    };
    document.addEventListener('touchend', handler, true);
    document.addEventListener('click', handler, true);
  }

  private onMotion = (e: DeviceMotionEvent) => {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null || a.y == null) return;
    const r = (screenAngle() * Math.PI) / 180;
    // the device's x/y readings, turned into the screen's horizontal and vertical axes
    const sx = a.x * Math.cos(r) - a.y * Math.sin(r);
    const sy = a.x * Math.sin(r) + a.y * Math.cos(r);
    const toDeg = (v: number) => (Math.asin(Math.max(-1, Math.min(1, -v / G))) * 180) / Math.PI;
    const dx = toDeg(sx);
    const dy = toDeg(sy);
    if (!this.hasData) {
      this.deg = dx;
      this.pitch = dy;
    }
    this.deg += (dx - this.deg) * CONFIG.TILT_SMOOTHING;
    this.pitch += (dy - this.pitch) * CONFIG.TILT_SMOOTHING;
    this.hasData = true;
  };

  /** Degrees away from the resting grip: right (+) / left (-), up (+) / down (-). */
  get offset(): number {
    return (this.deg - this.neutral) * this.sign;
  }

  get offsetY(): number {
    return (this.pitch - this.neutralPitch) * this.signY;
  }

  /** Run input, -1 … 1. */
  axis(): number {
    const { dead, full } = CONFIG.TILT_LEVELS[this.level];
    const d = this.offset;
    const m = Math.abs(d);
    if (m < dead) return 0;
    const k = Math.min(1, (m - dead) / (full - dead));
    return Math.sign(d) * Math.pow(k, CONFIG.TILT_CURVE);
  }

  /** Jump while tilted up past the threshold (with hysteresis, so it doesn't flicker). */
  jumpHeld(): boolean {
    const up = this.offsetY;
    if (this.jumping) {
      if (up < CONFIG.TILT_JUMP_RELEASE_DEG) this.jumping = false;
    } else if (up > CONFIG.TILT_JUMP_DEG) this.jumping = true;
    return this.jumping;
  }

  /** Treat the current grip as "level". */
  center() {
    this.neutral = this.deg;
    this.neutralPitch = this.pitch;
    this.jumping = false;
  }

  /** While the player tilts right: once far enough, learn which way is right. Returns true when done. */
  learnRight(): boolean {
    const d = this.deg - this.neutral;
    if (Math.abs(d) < CONFIG.TILT_LEARN_DEG) return false;
    this.sign = d > 0 ? 1 : -1;
    this.learned = true;
    save(KEY.sign, String(this.sign));
    return true;
  }

  /** While the player tilts up: learn which way is up. Returns true when done. */
  learnUp(): boolean {
    const d = this.pitch - this.neutralPitch;
    if (Math.abs(d) < CONFIG.TILT_LEARN_DEG) return false;
    this.signY = d > 0 ? 1 : -1;
    this.learnedY = true;
    save(KEY.signY, String(this.signY));
    this.jumping = true; // they're still tilted up: don't fire a jump the moment play starts
    return true;
  }
}

export const tilt = new Tilt();

/**
 * Touch state for the runner, filled in by the HUD (which owns the on-screen
 * buttons and treats any other touch as jump).
 */
export const touch = {
  /** A finger is down on the jump area. */
  jumpHeld: false,
  /** A jump touch started since the last read (so quick taps aren't lost). */
  jumpTapped: false,
  /** On-screen ◀ ▶ buttons. */
  left: false,
  right: false,
};
