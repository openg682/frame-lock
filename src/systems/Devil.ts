import Phaser from 'phaser';
import { CONFIG, COLORS, DERIVED, RUNTIME, TRAPS, TRAP_ORDER, type TrapType } from '../config';
import { drawTrapIcon } from '../ui/trapIcons';
import { type DelayBuffer, type RunnerSample } from './DelayBuffer';
import type { TrapSystem } from './Traps';
import { sfx } from './Sfx';
import { onKeyDown } from './Keys';
import { snipeFx } from '../ui/snipe';

const T = CONFIG.TILE;

interface Flash {
  text: string;
  x: number;
  y: number;
  left: number;
}

export interface DevilContext {
  scene: Phaser.Scene;
  devilCam: Phaser.Cameras.Scene2D.Camera;
  traps: TrapSystem;
  buffer: DelayBuffer;
  devilOnly(obj: Phaser.GameObjects.GameObject): void;
  /** Can the devil act right now (false during level transitions)? */
  canAct(): boolean;
  /** Was the runner's last death caused by a devil trap? */
  lastKillByDevil(): boolean;
  /** Does this device's mouse/keyboard control the devil? (false for an online runner) */
  localInput(): boolean;
  /** Online guest: forward a validated placement to the host instead of placing. */
  remotePlace?(type: TrapType, c: number, r: number, dir: number): void;
  /** Extra feed delay on top of RUNTIME.devilDelayMs (online: network latency). */
  extraDelay(): number;
}

/**
 * Player 2: mouse-driven trap placement on the delayed view, plus everything
 * drawn only on the devil's camera (ghost, trail, hover, plan preview).
 */
export class Devil {
  energy: number = CONFIG.ENERGY_START;
  selected: TrapType = 'spike';
  cooldown = 0;
  /** Energy refills over time (real-time mode); turn mode grants it per turn instead. */
  timeRegen = true;
  /** Turn mode: no reload between placements. */
  ignoreCooldown = false;
  /** Latest delayed sample (also used by the debug overlay). */
  readonly ghostSample: RunnerSample = { t: 0, x: 0, y: 0, visible: false, frozen: false };
  trapsPlaced = 0;

  private ghost: Phaser.GameObjects.Image;
  private g: Phaser.GameObjects.Graphics;
  private flashText: Phaser.GameObjects.Text;
  private burst: Phaser.GameObjects.Particles.ParticleEmitter;
  private hover: { c: number; r: number; dir: number } | null = null;
  /** Touch: the tile tapped once, waiting for a second tap to confirm. */
  private armed: { c: number; r: number; until: number } | null = null;
  private flash: Flash | null = null;
  private wasVisible = false;
  private trailSample: RunnerSample = { t: 0, x: 0, y: 0, visible: false, frozen: false };

  constructor(private ctx: DevilContext) {
    const { scene } = ctx;
    this.ghost = scene.add.image(0, 0, 'ghost').setDepth(10).setVisible(false);
    this.g = scene.add.graphics().setDepth(40);
    this.flashText = scene.add
      .text(0, 0, '', { fontFamily: 'monospace', fontSize: '13px', color: '#ff4d6d', fontStyle: 'bold' })
      .setOrigin(0.5, 1)
      .setDepth(41);
    this.burst = scene.add.particles(0, 0, 'pixel', {
      speed: { min: 80, max: 300 },
      angle: { min: 0, max: 360 },
      lifespan: { min: 300, max: 700 },
      scale: { start: 1.4, end: 0 },
      gravityY: 500,
      tint: [COLORS.ghost, 0xffffff],
      emitting: false,
    });
    [this.ghost, this.g, this.flashText, this.burst].forEach((o) => ctx.devilOnly(o));

    const input = scene.input;
    input.mouse?.disableContextMenu();
    input.on('pointermove', this.onMove, this);
    input.on('pointerdown', this.onDown, this);
    input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => this.cycle(dy > 0 ? 1 : -1));
    const offKeys = onKeyDown((e) => {
      const n = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(e.code);
      if (n >= 0 && this.ctx.localInput()) this.select(TRAP_ORDER[n]);
    });
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, offKeys);
  }

  // ------------------------------------------------------------------ input
  /** The ghost sprite (the devil camera follows it). */
  get ghostImage(): Phaser.GameObjects.Image {
    return this.ghost;
  }

  get totalDelay(): number {
    return RUNTIME.devilDelayMs + this.ctx.extraDelay();
  }

  select(type: TrapType) {
    if (this.selected !== type) sfx.select();
    this.selected = type;
  }

  cycle(step: number) {
    const i = TRAP_ORDER.indexOf(this.selected);
    this.select(TRAP_ORDER[(i + step + TRAP_ORDER.length) % TRAP_ORDER.length]);
  }

  private cellFromPointer(p: Phaser.Input.Pointer) {
    const cam = this.ctx.devilCam;
    if (!cam.worldView || p.x < cam.x || p.x >= cam.x + cam.width || p.y < cam.y || p.y >= cam.y + cam.height) {
      return null;
    }
    const w = cam.getWorldPoint(p.x, p.y);
    const c = Math.floor(w.x / T);
    const r = Math.floor(w.y / T);
    const dir = w.x - c * T < T / 2 ? -1 : 1;
    return { c, r, dir };
  }

  private onMove(p: Phaser.Input.Pointer) {
    this.hover = this.ctx.localInput() ? this.cellFromPointer(p) : null;
  }

  private onDown(p: Phaser.Input.Pointer) {
    sfx.unlock();
    if (!this.ctx.localInput()) return;
    const cell = this.cellFromPointer(p);
    if (!cell) return;
    if (p.rightButtonDown()) {
      this.cycle(1);
      return;
    }
    if (p.wasTouch) {
      // no hover on a touchscreen: the first tap previews, a second tap on the same tile places
      const now = this.ctx.scene.time.now;
      const a = this.armed;
      if (!a || a.c !== cell.c || a.r !== cell.r || now > a.until) {
        this.armed = { c: cell.c, r: cell.r, until: now + CONFIG.TAP_CONFIRM_MS };
        this.hover = cell;
        sfx.select();
        return;
      }
      this.armed = null;
      this.hover = null;
    }
    this.tryPlace(cell.c, cell.r, cell.dir);
  }

  /** Attempt a placement of the selected trap; public so tests / AI can drive it. */
  tryPlace(c: number, r: number, dir: number): boolean {
    return this.placeAs(this.selected, c, r, dir);
  }

  /** Attempt a placement of a given trap type (host applies guest requests with this). */
  placeAs(type: TrapType, c: number, r: number, dir: number): boolean {
    if (!this.ctx.canAct()) return false;
    const cost = TRAPS[type].cost;
    let reason = this.ctx.traps.canPlace(type, c, r);
    if (!reason && this.cooldown > 0 && !this.ignoreCooldown) reason = 'COOLDOWN';
    if (!reason && this.energy < cost) reason = 'NO ENERGY';
    if (reason) {
      this.flash = { text: reason, x: c * T + T / 2, y: r * T - 2, left: 700 };
      sfx.deny();
      return false;
    }
    if (!this.ignoreCooldown) this.cooldown = CONFIG.PLACE_COOLDOWN_MS;
    sfx.trapPlace();
    if (this.ctx.remotePlace) {
      // Online guest: the host owns traps and energy; it confirms via snapshots.
      this.ctx.remotePlace(type, c, r, dir);
      return true;
    }
    this.ctx.traps.place(type, c, r, dir);
    this.energy -= cost;
    this.trapsPlaced++;
    return true;
  }

  // ------------------------------------------------------------------ update
  update(realDelta: number, gameTime: number, time: number) {
    if (this.timeRegen) this.energy = Math.min(CONFIG.ENERGY_MAX, this.energy + (CONFIG.ENERGY_REGEN_PER_S * realDelta) / 1000);
    this.cooldown = Math.max(0, this.cooldown - realDelta);
    if (this.armed && time > this.armed.until) {
      this.armed = null;
      this.hover = null;
    }

    // ---- delayed ghost
    const delayedT = gameTime - this.totalDelay;
    const s = this.ctx.buffer.sampleAt(delayedT, this.ghostSample);
    const visible = !!s && s.visible;
    if (s) {
      this.ghost.setPosition(s.x, s.y).setVisible(visible);
      if (s.frozen) this.ghost.setTint(0xffffff).setAlpha(0.6);
      else this.ghost.clearTint().setAlpha(1);
    }
    if (this.wasVisible && !visible && s) {
      // The devil only now sees the death that happened DEVIL_DELAY_MS ago.
      this.burst.explode(36, s.x, Math.min(s.y, DERIVED.LEVEL_H - 4));
      this.ctx.devilCam.shake(200, 0.01);
      if (this.ctx.lastKillByDevil()) {
        snipeFx(this.ctx.scene, s.x, s.y, COLORS.devil, `SNIPED THE RUNNER  +${CONFIG.SCORE_DEVIL_KILL}`, (o) => this.ctx.devilOnly(o));
      } else {
        this.flash = { text: `THE LEVEL GOT 'EM  +${CONFIG.SCORE_LEVEL_DEATH}`, x: s.x, y: s.y - 20, left: 1100 };
      }
      sfx.ghostDeath();
    }
    this.wasVisible = visible;

    const g = this.g;
    g.clear();

    // ---- trail
    if (visible) {
      for (let i = CONFIG.GHOST_TRAIL; i >= 1; i--) {
        const ts = this.ctx.buffer.sampleAt(delayedT - i * 50, this.trailSample);
        if (!ts || !ts.visible) continue;
        g.fillStyle(COLORS.ghost, 0.25 * (1 - i / (CONFIG.GHOST_TRAIL + 1)));
        g.fillRect(ts.x - CONFIG.RUNNER_W / 2, ts.y - CONFIG.RUNNER_H / 2, CONFIG.RUNNER_W, CONFIG.RUNNER_H);
      }
    }

    // ---- CCTV scanlines
    g.fillStyle(0xffffff, 0.025);
    for (let y = (time / 40) % 6; y < DERIVED.LEVEL_H; y += 6) g.fillRect(0, y, DERIVED.LEVEL_W, 2);

    // ---- warnings for arming traps
    this.ctx.traps.drawWarnings(time);

    // ---- hover
    if (this.hover && this.ctx.canAct()) {
      const { c, r, dir } = this.hover;
      const type = this.selected;
      const bad = this.ctx.traps.canPlace(type, c, r);
      const broke = this.energy < TRAPS[type].cost || this.cooldown > 0;
      const color = bad ? COLORS.danger : broke ? COLORS.dim : COLORS.trap[type];
      const wide = type === 'double' ? 2 : 1;
      g.lineStyle(2, color, 0.9).strokeRect(c * T + 1, r * T + 1, wide * T - 2, T - 2);
      if (!bad) for (let k = 0; k < wide; k++) drawTrapIcon(g, type === 'double' ? 'block' : type, (c + k) * T + T / 2, r * T + T / 2, T * 0.7, color, 0.45, dir);
      else {
        g.lineStyle(2, COLORS.danger, 0.7);
        g.lineBetween(c * T + 8, r * T + 8, c * T + T - 8, r * T + T - 8);
        g.lineBetween(c * T + T - 8, r * T + 8, c * T + 8, r * T + T - 8);
      }
    }

    // ---- flash text
    if (this.flash && (this.flash.left -= realDelta) > 0) {
      this.flashText.setPosition(this.flash.x, this.flash.y).setText(this.flash.text).setAlpha(Math.min(1, this.flash.left / 300));
    } else {
      this.flash = null;
      this.flashText.setText('');
    }
  }
}
