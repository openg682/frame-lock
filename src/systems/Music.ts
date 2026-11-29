import { CONFIG } from '../config';
import { sfx } from './Sfx';

/**
 * Procedural music: a small synth step-sequencer on WebAudio. No audio files,
 * no licences; every theme is original and lives in this file as data.
 *
 * "Out of sync" is built into the music, not just the game:
 *  - polymeter: melody loops of 5, 7 or 11 steps run against a 16-step beat,
 *    so they drift apart and only realign every few bars;
 *  - the devil's theme carries the runner's drums 0.5 s late (the devil's feed delay);
 *  - in a desync zone the runner's drums slide 0.15 s behind the melody
 *    (the control lag) and the melody wobbles out of tune;
 *  - a spring knock ("frame dropped") stutters and muffles the mix;
 *  - turn-based: the beat drops out while planning and lands back on step 1
 *    when the turn plays (one eighth note per planned step);
 *  - a death tape-stops the music (on the devil's side, when the devil sees it, late).
 */

export type ThemeName = 'title' | 'runner' | 'devil' | 'score';

interface Theme {
  bpm: number;
  /** MIDI note of the key's root (bass register). */
  root: number;
  /** Chords per bar, as semitones from the root. */
  chords: number[][];
  /** 16-step drum patterns: x = hit, o = accent, . = rest. */
  kick?: string;
  snare?: string;
  hat?: string;
  /** Bass: per-step chord-tone index (or null), looped over its own length. */
  bass?: { pat: (number | null)[]; type: OscillatorType; vol: number; dur: number };
  /** Arpeggio: chord-tone indices, looped over a length that isn't 16 (the polymeter). */
  arp?: { pat: number[]; oct: number; type: OscillatorType; vol: number; dur: number; every: number };
  /** Sustained chord per bar. */
  pad?: { vol: number; oct: number };
  /** Devil only: also play this theme's drums through the 0.5 s echo. */
  echoOf?: ThemeName;
}

const THEMES: Record<ThemeName, Theme> = {
  // SIGNAL: menus. Slow and moody; a 5-step arp drifting over the beat.
  title: {
    bpm: 96,
    root: 45,
    chords: [
      [0, 3, 7],
      [-4, 0, 3],
      [3, 7, 10],
      [-2, 2, 5],
    ],
    kick: 'x.......x.......',
    hat: '..x...x...x...x.',
    bass: { pat: [0, null, null, null, null, null, null, null, 0, null, null, null, 2, null, null, null], type: 'triangle', vol: 0.28, dur: 0.9 },
    arp: { pat: [0, 1, 2, 3, 1], oct: 2, type: 'triangle', vol: 0.09, dur: 0.22, every: 2 },
    pad: { vol: 0.05, oct: 1 },
  },
  // RUN: the runner. Driving four-on-the-floor; a 7-step arp that never lines up.
  runner: {
    bpm: 124,
    root: 38,
    chords: [
      [0, 3, 7],
      [-4, 0, 3],
      [3, 7, 10],
      [-2, 2, 5],
    ],
    kick: 'x...x...x...x...',
    snare: '....x.......x...',
    hat: '..x...x...x...xx',
    bass: { pat: [0, null, 0, 3, null, 0, null, 2, 0, null, 0, 3, null, 2, null, 1], type: 'sawtooth', vol: 0.16, dur: 0.18 },
    arp: { pat: [0, 2, 1, 3, 2, 4, 1], oct: 2, type: 'square', vol: 0.055, dur: 0.12, every: 1 },
    pad: { vol: 0.035, oct: 1 },
  },
  // WATCHER: the devil. Half-time and darker, an 11-step lead, and under it
  // the runner's beat, half a second late.
  devil: {
    bpm: 124,
    root: 38,
    chords: [
      [0, 3, 7],
      [1, 5, 8],
      [0, 3, 7],
      [-1, 2, 5],
    ],
    kick: 'x.........x.....',
    snare: '........o.......',
    hat: '....x.......x...',
    bass: { pat: [0, null, null, null, null, null, null, 0, null, null, 1, null, null, null, null, null], type: 'sawtooth', vol: 0.2, dur: 0.6 },
    arp: { pat: [0, 2, 4, 1, 3, 0, 4, 2, 1, 3, 4], oct: 2, type: 'triangle', vol: 0.07, dur: 0.3, every: 2 },
    pad: { vol: 0.045, oct: 1 },
    echoOf: 'runner',
  },
  // DEBRIEF: between levels. Calm, a 6-step arp over gentle hats.
  score: {
    bpm: 88,
    root: 41,
    chords: [
      [0, 4, 7, 11],
      [-3, 0, 4, 7],
      [5, 9, 12, 16],
      [7, 11, 14, 17],
    ],
    hat: '....x.......x...',
    bass: { pat: [0, null, null, null, null, null, null, null, 0, null, null, null, null, null, null, null], type: 'triangle', vol: 0.24, dur: 1.2 },
    arp: { pat: [0, 1, 2, 3, 2, 1], oct: 2, type: 'triangle', vol: 0.075, dur: 0.3, every: 2 },
    pad: { vol: 0.05, oct: 1 },
  },
};

/** Each level shifts the key and nudges the tempo, so the match builds. */
const LEVEL_KEYS = [0, 3, -2, 5, 2, -4, 7, 1, -1, 4];

const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const MUTE_KEY = 'framelock.music';

/** What the game tells the music every frame. */
export interface MusicState {
  role: 'runner' | 'devil' | 'both';
  phase: string;
  inDesync: boolean;
  knocked: boolean;
  timeLeftMs: number;
  turnMode: boolean;
}

class Music {
  private ctx?: AudioContext;
  private out?: GainNode;
  private mix?: BiquadFilterNode;
  private duck?: GainNode;
  private drums?: GainNode;
  private tones?: GainNode;
  private lagDry?: GainNode;
  private lagWet?: GainNode;
  private echoIn?: GainNode;
  private echoDelay?: DelayNode;
  private echoGain?: GainNode;
  private noise?: AudioBuffer;
  private timer = 0;

  private theme: Theme | null = null;
  private name: ThemeName | null = null;
  private wanted: { name: ThemeName; level: number } | null = null;
  private transpose = 0;
  private bpm = 100;
  /** The theme's tempo for this level, before any hurry-up. */
  private baseBpm = 100;
  private step = 0;
  private nextTime = 0;
  private wobble = 0;
  private last: Partial<MusicState> = {};
  muted = false;
  /** Notes scheduled so far (debug overlay / tests). */
  notes = 0;

  constructor() {
    try {
      this.muted = localStorage.getItem(MUTE_KEY) === 'off';
    } catch {
      /* default: on */
    }
    sfx.onUnlock((ctx, master) => this.build(ctx, master));
  }

  /** The mixer: drums and tones → master filter → duck → out, plus the lag and echo paths. */
  private build(ctx: AudioContext, master: GainNode) {
    this.ctx = ctx;
    const g = (v: number) => {
      const n = ctx.createGain();
      n.gain.value = v;
      return n;
    };
    this.out = g(this.muted ? 0 : CONFIG.MUSIC_VOLUME);
    this.out.connect(master);
    this.duck = g(1);
    this.duck.connect(this.out);
    this.mix = ctx.createBiquadFilter();
    this.mix.type = 'lowpass';
    this.mix.frequency.value = 18000;
    this.mix.connect(this.duck);
    // drums: dry, or slid behind the beat (desync zone)
    this.drums = g(1);
    this.lagDry = g(1);
    this.lagWet = g(0);
    const lag = ctx.createDelay(1);
    lag.delayTime.value = CONFIG.DESYNC_INPUT_LAG_MS / 1000;
    this.drums.connect(this.lagDry).connect(this.mix);
    this.drums.connect(lag).connect(this.lagWet).connect(this.mix);
    // the devil's echo of the runner's beat, DEVIL_DELAY_MS late and muffled
    this.echoIn = g(1);
    this.echoDelay = ctx.createDelay(4);
    this.echoDelay.delayTime.value = CONFIG.DEVIL_DELAY_MS / 1000;
    const echoTone = ctx.createBiquadFilter();
    echoTone.type = 'lowpass';
    echoTone.frequency.value = 1400;
    this.echoGain = g(0);
    this.echoIn.connect(this.echoDelay).connect(echoTone).connect(this.echoGain).connect(this.mix);
    this.tones = g(1);
    this.tones.connect(this.mix);
    // noise for drums
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    if (this.wanted) this.play(this.wanted.name, this.wanted.level);
  }

  /** Switch theme (level shifts the key and tempo). Waits for audio to be unlocked. */
  play(name: ThemeName, level = 0) {
    this.wanted = { name, level };
    if (!this.ctx) return;
    const transpose = name === 'runner' || name === 'devil' ? LEVEL_KEYS[level % LEVEL_KEYS.length] : 0;
    if (this.name === name && this.transpose === transpose) return;
    const fresh = this.name !== name;
    this.name = name;
    this.theme = THEMES[name];
    this.transpose = transpose;
    this.baseBpm = this.theme.bpm + (name === 'runner' || name === 'devil' ? level : 0);
    this.bpm = this.baseBpm;
    this.last = {};
    const now = this.ctx.currentTime;
    this.echoGain!.gain.setTargetAtTime(this.theme.echoOf ? 0.5 : 0, now, 0.1);
    this.restore(now);
    if (fresh || !this.timer) {
      this.step = 0;
      this.nextTime = now + 0.08;
    }
    if (!this.timer) this.timer = window.setInterval(() => this.schedule(), 25);
  }

  stop() {
    this.wanted = null;
    this.name = null;
    this.theme = null;
    if (this.timer) window.clearInterval(this.timer);
    this.timer = 0;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      localStorage.setItem(MUTE_KEY, this.muted ? 'off' : 'on');
    } catch {
      /* not remembered */
    }
    if (this.ctx && this.out) this.out.gain.setTargetAtTime(this.muted ? 0 : CONFIG.MUSIC_VOLUME, this.ctx.currentTime, 0.05);
    return !this.muted;
  }

  /** The game's state, every frame: the music reacts to changes. */
  update(s: MusicState) {
    if (!this.ctx || !this.theme) return;
    const now = this.ctx.currentTime;
    const prev = this.last;
    const runnerSide = s.role !== 'devil';
    // planning: the beat drops out; when the turn plays it comes back on the downbeat
    const planning = s.phase === 'plan' || s.phase === 'intro';
    if (planning !== (prev.phase === 'plan' || prev.phase === 'intro') || prev.phase === undefined) {
      this.drums!.gain.setTargetAtTime(planning ? 0 : 1, now, 0.06);
      this.mix!.frequency.setTargetAtTime(planning ? 1100 : 18000, now, 0.12);
      if (!planning && s.turnMode) {
        this.step = 0;
        this.nextTime = Math.max(now + 0.02, now);
      }
    }
    // desync zone (runner): drums slide behind the melody, melody wobbles
    const ds = runnerSide && s.inDesync && s.phase === 'play';
    if (ds !== !!(prev.inDesync && prev.phase === 'play' && runnerSide)) {
      this.lagDry!.gain.setTargetAtTime(ds ? 0 : 1, now, 0.03);
      this.lagWet!.gain.setTargetAtTime(ds ? 1 : 0, now, 0.03);
    }
    this.wobble = ds ? 35 : 0;
    // knocked (frame dropped): stutter + muffle
    if (runnerSide && s.knocked && !prev.knocked) this.stutter(now, CONFIG.KNOCK_STUN_MS / 1000);
    // runner's death: tape stop now; back when play resumes
    if (runnerSide && s.phase === 'dead' && prev.phase !== 'dead') this.tapeStop(now);
    if (runnerSide && s.phase === 'play' && prev.phase === 'dead') this.restore(now);
    if ((s.phase === 'clear' || s.phase === 'timeup') && prev.phase !== s.phase) this.tapeStop(now, s.phase === 'clear' ? 0.9 : 0.5);
    // turn-based: one eighth note per planned step; real-time: faster in the last seconds
    const base = s.turnMode ? CONFIG.TURN_BPM : this.baseBpm;
    const hurry = !s.turnMode && s.phase === 'play' && s.timeLeftMs < 10000;
    this.bpm = hurry ? base * 1.1 : base;
    this.last = { ...s };
  }

  /** The devil sees the death late: the tape stop happens then, on the devil's side. */
  devilSawDeath() {
    if (this.ctx) this.tapeStop(this.ctx.currentTime);
  }

  private tapeStop(now: number, dur = 0.45) {
    this.duck!.gain.cancelScheduledValues(now);
    this.duck!.gain.setValueAtTime(this.duck!.gain.value, now);
    this.duck!.gain.linearRampToValueAtTime(0.0001, now + dur);
    this.mix!.frequency.cancelScheduledValues(now);
    this.mix!.frequency.setValueAtTime(this.mix!.frequency.value, now);
    this.mix!.frequency.exponentialRampToValueAtTime(200, now + dur);
    // and come back on its own a moment later (respawn)
    this.duck!.gain.linearRampToValueAtTime(1, now + dur + CONFIG.RESPAWN_DELAY_MS / 1000);
    this.mix!.frequency.exponentialRampToValueAtTime(18000, now + dur + CONFIG.RESPAWN_DELAY_MS / 1000);
  }

  private stutter(now: number, dur: number) {
    const sixteenth = 60 / this.bpm / 4;
    const g = this.duck!.gain;
    g.cancelScheduledValues(now);
    for (let t = 0, on = false; t < dur; t += sixteenth / 2, on = !on) g.setValueAtTime(on ? 1 : 0.15, now + t);
    g.setValueAtTime(1, now + dur);
    this.mix!.frequency.setValueAtTime(900, now);
    this.mix!.frequency.setTargetAtTime(18000, now + dur, 0.05);
  }

  private restore(now: number) {
    this.duck!.gain.cancelScheduledValues(now);
    this.duck!.gain.setTargetAtTime(1, now, 0.05);
    this.mix!.frequency.cancelScheduledValues(now);
    this.mix!.frequency.setTargetAtTime(18000, now, 0.08);
  }

  // ------------------------------------------------------------ sequencer
  private schedule() {
    const ctx = this.ctx;
    if (!ctx || !this.theme) return;
    if (this.nextTime < ctx.currentTime - 0.25) this.nextTime = ctx.currentTime + 0.05; // tab was asleep
    while (this.nextTime < ctx.currentTime + 0.12) {
      this.playStep(this.step, this.nextTime);
      this.nextTime += 60 / this.bpm / 4;
      this.step++;
    }
  }

  private playStep(i: number, t: number) {
    const th = this.theme!;
    const s16 = i % 16;
    const bar = Math.floor(i / 16);
    const chord = th.chords[bar % th.chords.length].map((n) => n + th.root + this.transpose);
    const sixteenth = 60 / this.bpm / 4;
    const hit = (pat: string | undefined) => (pat ? pat[s16] : '.');
    const drums = this.drums!;
    if (hit(th.kick) !== '.') this.kick(t, drums, hit(th.kick) === 'o' ? 1 : 0.85);
    if (hit(th.snare) !== '.') this.snare(t, drums, hit(th.snare) === 'o' ? 0.5 : 0.36);
    if (hit(th.hat) !== '.') this.hat(t, drums, 0.12);
    // the devil hears the runner's beat through the delayed echo
    if (th.echoOf) {
      const e = THEMES[th.echoOf];
      if (e.kick?.[s16] !== '.' && e.kick) this.kick(t, this.echoIn!, 0.7);
      if (e.snare?.[s16] !== '.' && e.snare) this.snare(t, this.echoIn!, 0.3);
      if (e.hat?.[s16] !== '.' && e.hat) this.hat(t, this.echoIn!, 0.1);
    }
    if (th.bass) {
      const b = th.bass.pat[i % th.bass.pat.length];
      // indices past the chord climb an octave
      if (b !== null) this.tone(t, chord[b % chord.length] + 12 * Math.floor(b / chord.length), th.bass.dur, th.bass.type, th.bass.vol, 700);
    }
    if (th.arp && i % th.arp.every === 0) {
      const k = Math.floor(i / th.arp.every) % th.arp.pat.length; // its own loop length: the polymeter
      const idx = th.arp.pat[k];
      const note = chord[idx % chord.length] + 12 * (th.arp.oct + Math.floor(idx / chord.length));
      this.tone(t, note, th.arp.dur, th.arp.type, th.arp.vol, 3200);
    }
    if (th.pad && s16 === 0) {
      for (const n of chord.slice(0, 3)) this.pad(t, n + 12 * th.pad.oct, sixteenth * 16, th.pad.vol);
    }
  }

  // ---------------------------------------------------------- instruments
  private tone(t: number, midi: number, dur: number, type: OscillatorType, vol: number, cutoff: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = midiHz(midi);
    if (this.wobble) o.detune.value = (Math.random() * 2 - 1) * this.wobble;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(cutoff * 2, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(200, cutoff * 0.5), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.tones!);
    o.start(t);
    o.stop(t + dur + 0.05);
    this.notes++;
  }

  private pad(t: number, midi: number, dur: number, vol: number) {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + dur * 0.3);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1200;
    g.connect(f).connect(this.tones!);
    for (const det of [-9, 9]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = midiHz(midi);
      o.detune.value = det + (this.wobble ? (Math.random() * 2 - 1) * this.wobble : 0);
      o.connect(g);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
    this.notes++;
  }

  private kick(t: number, out: AudioNode, vol: number) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.32);
    this.notes++;
  }

  private snare(t: number, out: AudioNode, vol: number) {
    this.noiseHit(t, out, vol, 'bandpass', 1900, 0.16);
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(190, t);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol * 0.5, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.1);
  }

  private hat(t: number, out: AudioNode, vol: number) {
    this.noiseHit(t, out, vol, 'highpass', 7500, 0.045);
  }

  private noiseHit(t: number, out: AudioNode, vol: number, type: BiquadFilterType, freq: number, dur: number) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise!;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
    this.notes++;
  }

  /** Debug / tests. */
  get info() {
    return { theme: this.name, bpm: Math.round(this.bpm), step: this.step, notes: this.notes, muted: this.muted, running: !!this.timer };
  }
}

export const music = new Music();
