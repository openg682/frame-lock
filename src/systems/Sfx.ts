import { CONFIG } from '../config';

/**
 * Tiny WebAudio synth. No audio files: every sound is generated.
 * Call unlock() from a user gesture before the first sound.
 */
interface ToneOpts {
  freq: number;
  to?: number;
  dur: number;
  type?: OscillatorType;
  vol?: number;
  delay?: number;
}

interface NoiseOpts {
  dur: number;
  vol?: number;
  freq?: number;
  to?: number;
  filter?: BiquadFilterType;
  delay?: number;
}

class Sfx {
  private ctx?: AudioContext;
  private master?: GainNode;
  private noiseBuf?: AudioBuffer;

  private unlockHooks: ((ctx: AudioContext, master: GainNode) => void)[] = [];

  /** Run once audio exists (now, if it already does). Music builds its mixer this way. */
  onUnlock(fn: (ctx: AudioContext, master: GainNode) => void) {
    if (this.ctx && this.master) fn(this.ctx, this.master);
    else this.unlockHooks.push(fn);
  }

  unlock() {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = CONFIG.MASTER_VOLUME;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const hooks = this.unlockHooks;
      this.unlockHooks = [];
      hooks.forEach((h) => h(this.ctx!, this.master!));
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private tone({ freq, to, dur, type = 'square', vol = 0.2, delay = 0 }: ToneOpts) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (to !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), t0 + dur);
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  private noise({ dur, vol = 0.2, freq = 2000, to, filter = 'bandpass', delay = 0 }: NoiseOpts) {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noiseBuf) return;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(freq, t0);
    if (to !== undefined) f.frequency.exponentialRampToValueAtTime(Math.max(1, to), t0 + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(gain).connect(this.master);
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + dur + 0.02);
  }

  // ------------------------------------------------------------ game sounds
  slot(index: number) {
    this.tone({ freq: 520 + index * 130, dur: 0.07, type: 'square', vol: 0.12 });
  }
  undo() {
    this.tone({ freq: 400, to: 250, dur: 0.08, type: 'square', vol: 0.1 });
  }
  lock() {
    this.tone({ freq: 330, dur: 0.09, type: 'square', vol: 0.12 });
    this.tone({ freq: 660, dur: 0.12, type: 'square', vol: 0.12, delay: 0.06 });
    this.noise({ dur: 0.05, vol: 0.15, freq: 4000, delay: 0.0 });
  }
  planStart() {
    this.tone({ freq: 220, to: 180, dur: 0.15, type: 'triangle', vol: 0.15 });
  }
  timerTick() {
    this.tone({ freq: 1200, dur: 0.03, type: 'square', vol: 0.05 });
  }
  step() {
    this.noise({ dur: 0.04, vol: 0.12, freq: 900, filter: 'lowpass' });
  }
  jump() {
    this.tone({ freq: 260, to: 720, dur: 0.14, type: 'square', vol: 0.12 });
  }
  /** "Tape stop" — the frame drops. */
  freeze() {
    this.tone({ freq: 700, to: 60, dur: 0.28, type: 'sawtooth', vol: 0.16 });
    this.noise({ dur: 0.25, vol: 0.12, freq: 3000, to: 300 });
    this.tone({ freq: 1800, dur: 0.04, type: 'square', vol: 0.08 });
  }
  death() {
    this.noise({ dur: 0.45, vol: 0.35, freq: 1500, to: 120, filter: 'lowpass' });
    this.tone({ freq: 300, to: 40, dur: 0.45, type: 'sawtooth', vol: 0.2 });
  }
  // ---- devil / traps
  select() {
    this.tone({ freq: 880, dur: 0.04, type: 'triangle', vol: 0.08 });
  }
  /** Kept quiet on purpose: the runner shares the speakers. */
  trapPlace() {
    this.tone({ freq: 160, dur: 0.05, type: 'sine', vol: 0.08 });
  }
  deny() {
    this.tone({ freq: 140, dur: 0.12, type: 'square', vol: 0.08 });
  }
  spikeUp() {
    this.noise({ dur: 0.08, vol: 0.25, freq: 6000, filter: 'highpass' });
    this.tone({ freq: 1400, to: 2200, dur: 0.06, type: 'square', vol: 0.08 });
  }
  crumble() {
    this.noise({ dur: 0.35, vol: 0.3, freq: 400, to: 120, filter: 'lowpass' });
  }
  blockDrop() {
    this.tone({ freq: 500, to: 150, dur: 0.3, type: 'triangle', vol: 0.12 });
  }
  thud() {
    this.noise({ dur: 0.15, vol: 0.35, freq: 200, filter: 'lowpass' });
    this.tone({ freq: 90, to: 40, dur: 0.15, type: 'sine', vol: 0.3 });
  }
  springArm() {
    this.tone({ freq: 300, to: 500, dur: 0.06, type: 'triangle', vol: 0.1 });
  }
  spring() {
    this.tone({ freq: 200, to: 900, dur: 0.18, type: 'square', vol: 0.15 });
    this.tone({ freq: 900, to: 400, dur: 0.12, type: 'triangle', vol: 0.1, delay: 0.12 });
  }
  ghostDeath() {
    this.tone({ freq: 660, to: 330, dur: 0.15, type: 'square', vol: 0.08 });
  }
  clockWarn() {
    this.tone({ freq: 980, dur: 0.06, type: 'square', vol: 0.1 });
  }
  timeUp() {
    this.tone({ freq: 220, dur: 0.5, type: 'sawtooth', vol: 0.18 });
    this.tone({ freq: 233, dur: 0.5, type: 'sawtooth', vol: 0.18 });
  }
  scoreTick() {
    this.tone({ freq: 1500, dur: 0.025, type: 'square', vol: 0.05 });
  }
  fanfare() {
    [392, 523, 659, 784, 659, 784, 1047].forEach((f, i) =>
      this.tone({ freq: f, dur: 0.22, type: 'square', vol: 0.11, delay: i * 0.11 }),
    );
  }
  swap() {
    this.tone({ freq: 300, to: 900, dur: 0.2, type: 'triangle', vol: 0.12 });
    this.tone({ freq: 900, to: 300, dur: 0.2, type: 'triangle', vol: 0.12, delay: 0.18 });
  }
  chargeEarned() {
    [880, 1320, 1760].forEach((f, i) => this.tone({ freq: f, dur: 0.1, type: 'triangle', vol: 0.12, delay: i * 0.06 }));
  }
  chargeArm() {
    this.tone({ freq: 1200, to: 1800, dur: 0.12, type: 'sine', vol: 0.14 });
  }
  trapFreeze() {
    this.tone({ freq: 2400, to: 600, dur: 0.35, type: 'sine', vol: 0.14 });
    this.noise({ dur: 0.3, vol: 0.1, freq: 8000, filter: 'highpass' });
  }
  /** Entering a desync zone: a warbly detune. */
  desync() {
    this.tone({ freq: 300, to: 340, dur: 0.18, type: 'sine', vol: 0.1 });
    this.tone({ freq: 310, to: 250, dur: 0.22, type: 'sine', vol: 0.1, delay: 0.02 });
  }
  win() {
    [523, 659, 784, 1047].forEach((f, i) =>
      this.tone({ freq: f, dur: 0.18, type: 'square', vol: 0.12, delay: i * 0.08 }),
    );
  }
}

/** Sounds the online host forwards to the guest (trap sounds replay from mirrored traps). */
const RELAYED = new Set([
  'slot', 'undo', 'lock', 'planStart', 'timerTick', 'step', 'jump', 'freeze', 'death', 'win',
  'clockWarn', 'timeUp', 'chargeEarned', 'chargeArm', 'trapFreeze',
]);

/** Set by online play: called with the sound name whenever a relayed sound plays. */
export const sfxRelay: { hook: ((name: string, args: number[]) => void) | null } = { hook: null };

const inst = new Sfx();
export const sfx: Sfx = new Proxy(inst, {
  get(target, prop, receiver) {
    const v = Reflect.get(target, prop, receiver);
    if (typeof v !== 'function') return v;
    return (...args: unknown[]) => {
      if (sfxRelay.hook && typeof prop === 'string' && RELAYED.has(prop)) sfxRelay.hook(prop, args.filter((a): a is number => typeof a === 'number'));
      return (v as (...a: unknown[]) => unknown).apply(target, args);
    };
  },
});

/** Play a sound by name (used by the guest for relayed sounds). */
export function playSfxByName(name: string, args: number[] = []) {
  const fn = (inst as unknown as Record<string, unknown>)[name];
  const safe = args.filter((a) => Number.isFinite(a)).slice(0, 2);
  if (RELAYED.has(name) && typeof fn === 'function') (fn as (...a: number[]) => void).apply(inst, safe);
}
