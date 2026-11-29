import Phaser from 'phaser';
import { CONFIG, COLORS, DERIVED, TRAPS, TRAP_ORDER, type TrapType } from '../config';
import { drawTrapIcon } from '../ui/trapIcons';
import { TILE_BLOCK, TILE_SOLID, type Level } from './Level';
import { sfx } from './Sfx';

type TrapState = 'arming' | 'active' | 'done';
const STATES: TrapState[] = ['arming', 'active', 'done'];

/** Compact trap state sent host → guest: [id, type, c, r, dir, state, timer, y, landedRow]. */
export type TrapSnap = [number, number, number, number, number, number, number, number, number];

/** Trap types that exist on the map (a 2-block placement becomes two blocks). */
type CellTrapType = Exclude<TrapType, 'double'>;
const CELL_TYPES: CellTrapType[] = ['spike', 'crumble', 'block', 'spring'];

/** A devil placement remembered so it can replay on the runner's next runs. */
interface Recording {
  type: CellTrapType;
  c: number;
  r: number;
  dir: number;
  /** Game-ms into the run when it was placed. */
  at: number;
  runsLeft: number;
}

export interface Trap {
  id: number;
  type: CellTrapType;
  c: number;
  r: number;
  /** Spring push direction (-1 / +1). */
  dir: number;
  state: TrapState;
  /** Game-ms left in the current state. */
  timer: number;
  obj?: Phaser.GameObjects.Image;
  // falling block
  y: number;
  vy: number;
  landedRow: number;
  // crumble: waiting for the runner to leave before the tile comes back
  restorePending: boolean;
  /** A replay of a trap placed on an earlier run. */
  replay?: boolean;
}

export interface TrapHooks {
  kill(reason: string): void;
  knock(dir: number): void;
  /** Cells the level's own tricks use (off-limits to the devil). */
  isReserved(c: number, r: number): boolean;
  /** Solid for falling blocks: tiles and solid trick pieces. */
  isSolid(c: number, r: number): boolean;
  /** Level clock (ms). */
  now(): number;
  /** Register an object only the devil's camera should render. */
  devilOnly(obj: Phaser.GameObjects.GameObject): void;
  /** A crumble trap just removed this floor tile (kill attribution). */
  crumbled?(c: number, r: number): void;
}

const T = CONFIG.TILE;

/**
 * Trap lifecycle: ARMING (warning shown on devil view only) → ACTIVE (visible
 * to both, dangerous) → DONE. All timers run on game time.
 */
export class TrapSystem {
  traps: Trap[] = [];
  /** All traps frozen by the runner's clean-streak charge. */
  frozen = false;
  private nextId = 1;
  /** When each cell's last trap ended (for CELL_RETRAP_MS). */
  private cellFree = new Map<string, number>();
  private warnG: Phaser.GameObjects.Graphics;
  private debris: Phaser.GameObjects.Particles.ParticleEmitter;
  private tmp = new Phaser.Geom.Rectangle();
  /** Placements still due to replay, and when the current run started. */
  private records: Recording[] = [];
  private replays: { rec: Recording; due: number }[] = [];
  private runStart = 0;

  constructor(
    private scene: Phaser.Scene,
    private level: Level,
    private hooks: TrapHooks,
  ) {
    this.warnG = scene.add.graphics().setDepth(30);
    hooks.devilOnly(this.warnG);
    this.debris = scene.add.particles(0, 0, 'pixel', {
      speed: { min: 40, max: 160 },
      angle: { min: 200, max: 340 },
      lifespan: 500,
      gravityY: 700,
      scale: { start: 1.5, end: 0.4 },
      tint: [COLORS.trap.crumble, COLORS.tile, COLORS.trap.block],
      emitting: false,
    });
    this.debris.setDepth(15);
  }

  setFrozen(on: boolean) {
    this.frozen = on;
    for (const t of this.traps) {
      if (!t.obj) continue;
      if (on) t.obj.setTint(0x9ad8ff);
      else t.obj.clearTint();
    }
  }

  /**
   * The runner respawned: every devil trap from the last TRAP_REPLAY_RUNS runs
   * replays this run, at the same moment into the run, with the same arming cue.
   */
  newRun(now: number) {
    this.runStart = now;
    this.replays = [];
    // each run is a fresh take: clear what's left of the last one so replays land exactly
    for (const t of this.traps) {
      if (t.state === 'arming') t.state = 'done';
      else if (t.state === 'active') this.expire(t, this.nowhere);
    }
    this.traps = [];
    this.cellFree.clear();
    for (const rec of this.records) {
      if (rec.runsLeft <= 0) continue;
      rec.runsLeft--;
      this.replays.push({ rec, due: now + rec.at });
    }
    this.records = this.records.filter((r) => r.runsLeft > 0);
  }

  private runReplays(now: number) {
    if (!this.replays.length) return;
    this.replays = this.replays.filter(({ rec, due }) => {
      if (now < due) return true;
      const reason = this.canPlace(rec.type, rec.c, rec.r);
      if (!reason) {
        const t = this.placeCell(rec.type, rec.c, rec.r, rec.dir);
        t.replay = true;
        return false;
      }
      // the fairness rules still apply: wait a little for a slot / the tile, else skip it
      const transient = reason === 'OCCUPIED' || reason === 'TILE COOLING' || reason.startsWith('MAX');
      return transient && now < due + CONFIG.TRAP_REPLAY_PATIENCE_MS;
    });
  }

  private occupied(c: number, r: number): boolean {
    return this.traps.some((t) => t.state !== 'done' && t.c === c && t.r === r);
  }

  /**
   * Returns null if placement is legal, otherwise a short reason.
   * The fairness rules here are what stop the devil making a level impossible:
   * a cap on live traps, safe zones at spawn and door, no traps on the level's
   * own trick pieces, and a cooldown before a tile can be trapped again.
   * Every trap is also temporary, so a path always reopens.
   */
  canPlace(type: TrapType, c: number, r: number): string | null {
    const L = this.level;
    if (!L.inBounds(c, r)) return 'OUT OF BOUNDS';
    if (this.occupied(c, r)) return 'OCCUPIED';
    if (this.liveCount >= CONFIG.MAX_ACTIVE_TRAPS) return `MAX ${CONFIG.MAX_ACTIVE_TRAPS} TRAPS`;
    const near = (cell: Phaser.Math.Vector2, rad: number) => Math.abs(c - cell.x) <= rad && Math.abs(r - cell.y) <= rad;
    if (near(L.spawnCell, CONFIG.SAFE_RADIUS_SPAWN) || near(L.doorCell, CONFIG.SAFE_RADIUS_DOOR)) return 'SAFE ZONE';
    if (this.hooks.isReserved(c, r)) return 'LEVEL PIECE';
    const free = this.cellFree.get(`${c},${r}`) ?? -Infinity;
    if (this.hooks.now() < free) return 'TILE COOLING';
    switch (type) {
      case 'double': {
        // two fall blocks side by side
        if (this.liveCount + 2 > CONFIG.MAX_ACTIVE_TRAPS) return `MAX ${CONFIG.MAX_ACTIVE_TRAPS} TRAPS`;
        return this.canPlace('block', c, r) ?? this.canPlace('block', c + 1, r);
      }
      case 'spike':
      case 'spring':
        if (L.isSolidCell(c, r)) return 'SOLID';
        if (!L.isSolidCell(c, r + 1)) return 'NEEDS FLOOR';
        return null;
      case 'block':
        if (L.isSolidCell(c, r)) return 'SOLID';
        if (this.hooks.isSolid(c, r + 1)) return 'NO ROOM TO FALL';
        return null;
      case 'crumble':
        if (L.cellIndex(c, r) !== TILE_SOLID) return 'NEEDS A FLOOR TILE';
        return null;
    }
  }

  /** A devil placement: checked, placed, and recorded for replays. */
  place(type: TrapType, c: number, r: number, dir: number): Trap | null {
    if (this.canPlace(type, c, r)) return null;
    const cells: [CellTrapType, number][] = type === 'double' ? [['block', c], ['block', c + 1]] : [[type, c]];
    let first: Trap | null = null;
    for (const [t, cc] of cells) {
      const trap = this.placeCell(t, cc, r, dir);
      first ??= trap;
      this.records.push({ type: t, c: cc, r, dir: trap.dir, at: this.hooks.now() - this.runStart, runsLeft: CONFIG.TRAP_REPLAY_RUNS });
    }
    return first;
  }

  private placeCell(type: CellTrapType, c: number, r: number, dir: number): Trap {
    const trap: Trap = {
      id: this.nextId++,
      type,
      c,
      r,
      dir: dir < 0 ? -1 : 1,
      state: 'arming',
      timer: TRAPS[type].armMs,
      y: r * T,
      vy: 0,
      landedRow: -1,
      restorePending: false,
    };
    this.traps.push(trap);
    return trap;
  }

  /** Advance all traps by `dt` game-ms and test them against the runner. */
  tick(dt: number, runner: Phaser.Geom.Rectangle, runnerAlive: boolean) {
    this.runReplays(this.hooks.now());
    for (const t of this.traps) {
      if (t.state === 'done') continue;
      t.timer -= dt;
      if (t.state === 'arming') {
        if (t.timer <= 0) this.activate(t);
        continue;
      }
      // active
      this.updateActive(t, dt, runner, runnerAlive);
      if (t.state === 'active' && t.timer <= 0) this.expire(t, runner);
    }
    if (this.traps.length > 32) this.traps = this.traps.filter((t) => t.state !== 'done');
  }

  private activate(t: Trap) {
    t.state = 'active';
    t.timer = TRAPS[t.type].activeMs;
    const x = t.c * T;
    const y = t.r * T;
    switch (t.type) {
      case 'spike': {
        t.obj = this.scene.add.image(x, y + T, 'spike').setOrigin(0, 1).setDepth(5).setScale(1, 0.1);
        this.scene.tweens.add({ targets: t.obj, scaleY: 1, duration: 70, ease: 'Back.Out' });
        sfx.spikeUp();
        break;
      }
      case 'crumble': {
        this.level.setCell(t.c, t.r, -1);
        this.debris.explode(14, x + T / 2, y + T / 2);
        sfx.crumble();
        this.hooks.crumbled?.(t.c, t.r);
        break;
      }
      case 'block': {
        t.obj = this.scene.add.image(x, y, 'block').setOrigin(0, 0).setDepth(6);
        t.y = y;
        t.vy = 0;
        sfx.blockDrop();
        break;
      }
      case 'spring': {
        t.obj = this.scene.add.image(x + T / 2, y + T, 'spring').setOrigin(0.5, 1).setDepth(5).setFlipX(t.dir < 0);
        t.obj.setScale(1, 0.2);
        this.scene.tweens.add({ targets: t.obj, scaleY: 1, duration: 90, ease: 'Back.Out' });
        sfx.springArm();
        break;
      }
    }
  }

  private updateActive(t: Trap, dt: number, runner: Phaser.Geom.Rectangle, alive: boolean) {
    const x = t.c * T;
    switch (t.type) {
      case 'spike': {
        const hit = this.tmp.setTo(x + 4, t.r * T + T - 14, T - 8, 14);
        if (alive && Phaser.Geom.Intersects.RectangleToRectangle(hit, runner)) this.hooks.kill('SPIKED');
        break;
      }
      case 'block': {
        if (t.landedRow >= 0) break;
        const dtS = dt / 1000;
        t.vy = Math.min(t.vy + CONFIG.GRAVITY * 0.6 * dtS, CONFIG.MAX_FALL_SPEED);
        t.y += t.vy * dtS;
        const bottomRow = Math.floor((t.y + T) / T);
        if (this.hooks.isSolid(t.c, bottomRow)) {
          this.land(t, bottomRow - 1);
        } else if (t.y > DERIVED.LEVEL_H) {
          t.obj?.destroy();
          t.obj = undefined;
          t.state = 'done';
          this.cellFree.set(`${t.c},${t.r}`, this.hooks.now() + CONFIG.CELL_RETRAP_MS);
          break;
        }
        t.obj?.setY(t.y);
        const hit = this.tmp.setTo(x + 2, t.y + 2, T - 4, T - 4);
        if (alive && Phaser.Geom.Intersects.RectangleToRectangle(hit, runner)) this.hooks.kill('CRUSHED');
        break;
      }
      case 'spring': {
        const hit = this.tmp.setTo(x + 2, t.r * T + T - 16, T - 4, 16);
        if (alive && Phaser.Geom.Intersects.RectangleToRectangle(hit, runner)) {
          this.hooks.knock(t.dir);
          sfx.spring();
          if (t.obj) {
            this.scene.tweens.add({ targets: t.obj, scaleY: 1.5, yoyo: true, duration: 80 });
            const obj = t.obj;
            this.scene.time.delayedCall(220, () => obj.destroy());
            t.obj = undefined;
          }
          t.state = 'done';
          this.cellFree.set(`${t.c},${t.r}`, this.hooks.now() + CONFIG.CELL_RETRAP_MS);
        }
        break;
      }
      case 'crumble': {
        if (t.restorePending) this.expire(t, runner);
        break;
      }
    }
  }

  /** A falling block hits the floor and becomes a temporary solid tile. */
  private land(t: Trap, row: number) {
    t.y = row * T;
    t.landedRow = row;
    if (this.level.inBounds(t.c, row) && !this.level.isSolidCell(t.c, row)) {
      this.level.setCell(t.c, row, TILE_BLOCK);
    }
    t.obj?.destroy();
    t.obj = undefined;
    this.scene.cameras.main.shake(80, 0.004);
    sfx.thud();
  }

  // ------------------------------------------------------------ online mirror
  /** Host: compact state of every live trap. */
  snapshot(): TrapSnap[] {
    return this.traps
      .filter((t) => t.state !== 'done')
      .map((t) => [
        t.id,
        TRAP_ORDER.indexOf(t.type),
        t.c,
        t.r,
        t.dir,
        STATES.indexOf(t.state),
        Math.round(t.timer),
        Math.round(t.y),
        t.landedRow,
      ]);
  }

  /** Guest: replay the host's trap states (visuals, tiles, sounds — never kills). */
  applyRemote(list: TrapSnap[], frozen: boolean) {
    const seen = new Set<number>();
    for (const snap of list) {
      if (!Array.isArray(snap) || snap.length !== 9 || !snap.every((v) => Number.isFinite(v))) continue;
      const [id, ti, c, r, dir, si, timer, y, landedRow] = snap;
      const type = CELL_TYPES.includes(TRAP_ORDER[ti] as CellTrapType) ? (TRAP_ORDER[ti] as CellTrapType) : undefined;
      const state = STATES[si];
      if (!type || !state || !this.level.inBounds(c, r)) continue;
      seen.add(id);
      let t = this.traps.find((x) => x.id === id);
      if (!t) {
        if (state === 'done') continue;
        t = { id, type, c, r, dir: dir < 0 ? -1 : 1, state: 'arming', timer, y: r * T, vy: 0, landedRow: -1, restorePending: false };
        this.traps.push(t);
      }
      if (t.state === 'arming' && state !== 'arming') this.activate(t);
      if (t.type === 'block' && t.state === 'active') {
        t.y = y;
        t.obj?.setY(y);
        if (landedRow >= 0 && t.landedRow < 0) this.land(t, landedRow);
      }
      if (state === 'done' && t.state !== 'done') this.finishRemote(t);
      t.timer = timer;
    }
    for (const t of this.traps) if (t.state !== 'done' && !seen.has(t.id)) this.finishRemote(t);
    if (frozen !== this.frozen) this.setFrozen(frozen);
    if (this.traps.length > 32) this.traps = this.traps.filter((t) => t.state !== 'done');
  }

  private finishRemote(t: Trap) {
    if (t.state === 'arming') {
      t.state = 'done';
      return;
    }
    this.expire(t, this.nowhere);
  }

  private readonly nowhere = new Phaser.Geom.Rectangle(-999, -999, 0, 0);

  private expire(t: Trap, runner: Phaser.Geom.Rectangle) {
    switch (t.type) {
      case 'crumble': {
        // Don't rebuild the tile inside the runner.
        if (Phaser.Geom.Intersects.RectangleToRectangle(this.level.cellRect(t.c, t.r, this.tmp), runner)) {
          t.restorePending = true;
          return;
        }
        this.level.setCell(t.c, t.r, TILE_SOLID);
        break;
      }
      case 'block': {
        if (t.landedRow >= 0 && this.level.cellIndex(t.c, t.landedRow) === TILE_BLOCK) {
          this.level.setCell(t.c, t.landedRow, -1);
          this.debris.explode(10, t.c * T + T / 2, t.landedRow * T + T / 2);
        }
        break;
      }
      case 'spike': {
        const obj = t.obj;
        if (obj) this.scene.tweens.add({ targets: obj, scaleY: 0, duration: 120, onComplete: () => obj.destroy() });
        t.obj = undefined;
        break;
      }
    }
    t.obj?.destroy();
    t.obj = undefined;
    t.state = 'done';
    this.cellFree.set(`${t.c},${t.r}`, this.hooks.now() + CONFIG.CELL_RETRAP_MS);
  }

  get liveCount(): number {
    return this.traps.filter((t) => t.state !== 'done').length;
  }

  /** Devil-only warnings for arming traps. */
  drawWarnings(time: number) {
    const g = this.warnG;
    g.clear();
    for (const t of this.traps) {
      if (t.state !== 'arming') continue;
      const color = this.frozen ? 0x9ad8ff : COLORS.trap[t.type];
      const x = t.c * T;
      const y = t.r * T;
      const frac = Phaser.Math.Clamp(t.timer / TRAPS[t.type].armMs, 0, 1);
      const pulse = 0.5 + 0.5 * Math.sin(time / 70);
      g.fillStyle(color, 0.12 + 0.12 * pulse).fillRect(x, y, T, T);
      g.lineStyle(2, color, 0.9).strokeRect(x + 1, y + 1, T - 2, T - 2);
      drawTrapIcon(g, t.type, x + T / 2, y + T / 2, T * 0.75, color, 0.9, t.dir);
      if (t.replay) {
        // a replay of an earlier run's trap: small double corner marks
        g.lineStyle(2, 0xffffff, 0.8);
        g.lineBetween(x + 3, y + 3, x + 9, y + 3).lineBetween(x + 3, y + 3, x + 3, y + 9);
        g.lineBetween(x + T - 3, y + T - 3, x + T - 9, y + T - 3).lineBetween(x + T - 3, y + T - 3, x + T - 3, y + T - 9);
      }
      // countdown ring
      g.lineStyle(3, 0xffffff, 0.85);
      g.beginPath();
      g.arc(x + T / 2, y + T / 2, T * 0.62, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac, false);
      g.strokePath();
    }
  }

  get pendingCount(): number {
    return this.traps.filter((t) => t.state === 'arming').length;
  }
}
