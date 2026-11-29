import { CONFIG } from '../config';

const G = 9.81;
const SIGN_KEY = 'framelock.tiltSign';

export type TiltStatus = 'off' | 'unsupported' | 'insecure' | 'denied' | 'waiting' | 'ready';

/** Touchscreen phone or tablet (a coarse pointer). */
export const IS_TOUCH = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
const IS_IOS = typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

function screenAngle(): number {
  const a = screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0;
  return Number(a) || 0;
}

/**
 * Tilt-to-run. Reads the gravity vector (devicemotion), so it works whether the
 * phone is held upright like a steering wheel or flat: what counts is which
 * side of the SCREEN is lower, whatever way round the screen is.
 *  - device axes → screen axes using the screen's rotation angle
 *  - iOS and Android report gravity with opposite signs, so the direction is
 *    learned during calibration ("tilt right") and remembered
 *  - smoothed, with a dead zone and a curve, then centred on the player's grip
 */
class Tilt {
  status: TiltStatus = 'off';
  /** Smoothed lateral tilt in degrees (+ = screen's right side lower, once the sign is right). */
  deg = 0;
  /** The player's resting grip. */
  neutral = 0;
  /** Learned direction (+1 / -1). */
  sign = 1;
  /** Has the direction been confirmed by a "tilt right"? */
  learned = false;
  /** Motion events have arrived. */
  hasData = false;
  private listening = false;

  constructor() {
    // Android reads the reaction to gravity, iOS the opposite: a sensible guess until calibrated.
    this.sign = IS_IOS ? -1 : 1;
    try {
      const v = localStorage.getItem(SIGN_KEY);
      if (v === '1' || v === '-1') {
        this.sign = Number(v);
        this.learned = true;
      }
    } catch {
      /* storage unavailable: keep the guess */
    }
  }

  /** Tilt is giving usable readings. */
  get active(): boolean {
    return this.status === 'ready' && this.hasData;
  }

  /** Why the last request failed (shown in the lobby, to help on odd browsers). */
  error = '';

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
    // the device's x/y readings, turned into the screen's horizontal axis
    const sx = a.x * Math.cos(r) - a.y * Math.sin(r);
    const lateral = Math.max(-1, Math.min(1, -sx / G));
    const d = (Math.asin(lateral) * 180) / Math.PI;
    if (!this.hasData) this.deg = d;
    this.deg += (d - this.deg) * CONFIG.TILT_SMOOTHING;
    this.hasData = true;
  };

  /** Degrees away from the resting grip (+ = right). */
  get offset(): number {
    return (this.deg - this.neutral) * this.sign;
  }

  /** Run input, -1 … 1. */
  axis(): number {
    const d = this.offset;
    const m = Math.abs(d);
    if (m < CONFIG.TILT_DEADZONE_DEG) return 0;
    const k = Math.min(1, (m - CONFIG.TILT_DEADZONE_DEG) / (CONFIG.TILT_FULL_DEG - CONFIG.TILT_DEADZONE_DEG));
    return Math.sign(d) * Math.pow(k, CONFIG.TILT_CURVE);
  }

  /** Treat the current grip as "level". */
  center() {
    this.neutral = this.deg;
  }

  /** While the player tilts right: once far enough, learn which way is right. Returns true when done. */
  learnRight(): boolean {
    const d = this.deg - this.neutral;
    if (Math.abs(d) < CONFIG.TILT_LEARN_DEG) return false;
    this.sign = d > 0 ? 1 : -1;
    this.learned = true;
    try {
      localStorage.setItem(SIGN_KEY, String(this.sign));
    } catch {
      /* not remembered: calibrate again next time */
    }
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
  /** Fallback buttons when tilt isn't available. */
  left: false,
  right: false,
};
