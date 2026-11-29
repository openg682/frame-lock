import Phaser from 'phaser';
import { CONFIG, COLORS, DERIVED } from '../config';
import type { Blink, TrickAction } from '../levels';
import type { Level } from './Level';
import { sfx } from './Sfx';

const T = CONFIG.TILE;

interface Prop {
  group: string;
  img: Phaser.Physics.Arcade.Image;
  homeX: number;
  homeY: number;
}

interface Motion {
  group: string;
  crush: boolean;
  vx: number;
  vy: number;
  msLeft: number;
  dx: number;
  dy: number;
}

interface Drop {
  group: string;
  vy: number;
  landed: boolean;
  /** Landed this frame (still crushes). */
  justLanded?: boolean;
}

interface Spike {
  group: string;
  img: Phaser.GameObjects.Image;
  hit: Phaser.Geom.Rectangle;
  shown: boolean;
  /** Map position (px, bottom-left of the tile). */
  baseX: number;
  baseY: number;
  /** Current offset from the map position (px), moved by 'slide'. */
  ox: number;
  oy: number;
  /** Offset at the end of the last finished slide. */
  homeOx: number;
  homeOy: number;
  /** Trick piece it stands on: the spike blinks / vanishes with it. */
  under: Prop | null;
  /** Can it hurt right now (shown, and its piece, if any, is solid)? */
  live: boolean;
}

export interface TrickHooks {
  kill(reason: string): void;
}

/** Snapshot of trick state for the online guest. */
export interface TricksSnap {
  /** Flat [x, y, state] per prop: state 0 = hidden, 1 = solid, 2 = ghost (blink off). */
  p: number[];
  /** Revealed hidden-spike groups. */
  s: string;
  /** Flat [dx, dy] offset per hidden spike (px). */
  so?: number[];
  /** Door offset in px. */
  d: [number, number];
}

/**
 * The level's own surprises: pieces that slide, drop, vanish, appear or blink,
 * hidden spikes, and a door that moves. Fired by trigger zones, once per life,
 * always the same way. Neither player is warned.
 */
export class Tricks {
  /** Physics group of all trick pieces (the runner collides with it). */
  readonly group: Phaser.Physics.Arcade.Group;
  private props: Prop[] = [];
  private spikes: Spike[] = [];
  private fired = new Set<number>();
  private rearmAt = new Map<number, number>();
  private pending: { at: number; a: TrickAction }[] = [];
  private motions: Motion[] = [];
  private drops: Drop[] = [];
  private hiddenGroups = new Set<string>();
  private gone = new Set<string>();
  private door: { fromX: number; fromY: number; toX: number; toY: number; t: number; ms: number; arc: number } | null = null;
  private desyncG: Phaser.GameObjects.Graphics;
  private readonly tmp = new Phaser.Geom.Rectangle();
  /** Number of tricks fired this life (debug overlay). */
  firedCount = 0;

  constructor(
    private scene: Phaser.Scene,
    private level: Level,
    private hooks: TrickHooks,
  ) {
    this.group = scene.physics.add.group({ allowGravity: false, immovable: true });
    this.desyncG = scene.add.graphics().setDepth(-5);
    // Groups that start hidden: anything a trick makes 'appear'.
    for (const tr of level.def.tricks) for (const a of tr.actions) if (a.do === 'appear') this.hiddenGroups.add(a.g);
    this.build();
  }

  /** (Re)create every piece in its starting state. Called on respawn. */
  reset() {
    this.props.forEach((p) => p.img.destroy());
    this.spikes.forEach((s) => s.img.destroy());
    this.props = [];
    this.spikes = [];
    this.fired.clear();
    this.rearmAt.clear();
    this.pending = [];
    this.motions = [];
    this.drops = [];
    this.gone.clear();
    this.door = null;
    this.firedCount = 0;
    this.level.setDoorOffset(0, 0);
    this.build();
  }

  private build() {
    for (const [group, cells] of this.level.propCells) {
      for (const { c, r } of cells) {
        const x = c * T + T / 2;
        const y = r * T + T / 2;
        const img = this.group.create(x, y, 'tiles', 0) as Phaser.Physics.Arcade.Image;
        img.setDepth(1);
        const body = img.body as Phaser.Physics.Arcade.Body;
        // friction 1 = moving pieces carry whatever stands on them (groups default to 0)
        body.setImmovable(true).setAllowGravity(false).setFriction(1, 0);
        this.props.push({ group, img, homeX: x, homeY: y });
        if (this.hiddenGroups.has(group)) this.setState(img, 0);
      }
    }
    for (const [group, cells] of this.level.hiddenSpikeCells) {
      for (const { c, r } of cells) {
        const img = this.scene.add.image(c * T, r * T + T, 'spike').setOrigin(0, 1).setVisible(false).setDepth(2);
        const under = this.props.find((p) => p.homeX === c * T + T / 2 && p.homeY === (r + 1) * T + T / 2) ?? null;
        const spike: Spike = { group, img, hit: new Phaser.Geom.Rectangle(), shown: false, baseX: c * T, baseY: r * T + T, ox: 0, oy: 0, homeOx: 0, homeOy: 0, under, live: false };
        this.placeSpike(spike);
        this.spikes.push(spike);
      }
    }
  }

  private placeSpike(s: Spike) {
    const x = s.baseX + s.ox;
    const y = s.baseY + s.oy;
    s.img.setPosition(x, y);
    s.hit.setTo(x + 4, y - 14, T - 8, 14);
  }

  /** Shown spikes follow the piece they stand on: ghosted with it, harmless while it is. */
  private updateSpikes() {
    for (const s of this.spikes) {
      if (!s.shown) {
        s.live = false;
        continue;
      }
      const st = s.under ? this.stateOf(s.under.img) : 1;
      s.live = st === 1;
      s.img.setVisible(st !== 0);
      if (s.under) s.img.setAlpha(st === 1 ? s.under.img.alpha : 0.18);
    }
  }

  /**
   * Is a solid piece coming down on the runner? Arcade separation has already
   * pushed the runner clear by then, so look for the piece pressing on their head.
   */
  private bodyRect(b: Phaser.Physics.Arcade.Body): Phaser.Geom.Rectangle {
    return this.tmp.setTo(b.x, b.y, b.width, b.height);
  }

  private crushes(piece: Phaser.Geom.Rectangle, runner: Phaser.Geom.Rectangle): boolean {
    const overlapX = Math.min(piece.right, runner.right - 3) - Math.max(piece.left, runner.left + 3);
    return overlapX > 0 && piece.top < runner.top && piece.bottom >= runner.top - 4;
  }

  /** 0 hidden, 1 solid, 2 ghost (visible, not solid). */
  private setState(img: Phaser.Physics.Arcade.Image, state: number) {
    const body = img.body as Phaser.Physics.Arcade.Body;
    body.enable = state === 1;
    img.setVisible(state !== 0).setAlpha(state === 2 ? 0.18 : 1);
  }

  private stateOf(img: Phaser.Physics.Arcade.Image): number {
    if (!img.visible) return 0;
    return (img.body as Phaser.Physics.Arcade.Body).enable ? 1 : 2;
  }

  private propsOf(group: string) {
    return this.props.filter((p) => p.group === group);
  }

  // ------------------------------------------------------------------ update
  update(dtMs: number, now: number, runner: Phaser.Geom.Rectangle, alive: boolean) {
    // triggers (once per life)
    if (alive) {
      this.level.def.tricks.forEach((tr, i) => {
        const [c0, r0, c1, r1] = tr.zone;
        this.tmp.setTo(c0 * T, r0 * T, (c1 - c0 + 1) * T, (r1 - r0 + 1) * T);
        const inside = Phaser.Geom.Intersects.RectangleToRectangle(this.tmp, runner);
        if (this.fired.has(i)) {
          const at = this.rearmAt.get(i);
          if (at !== undefined && now >= at && !inside) {
            this.fired.delete(i);
            this.rearmAt.delete(i);
          }
          return;
        }
        if (tr.after !== undefined && !this.fired.has(tr.after)) return;
        if (!inside) return;
        this.fired.add(i);
        if (tr.rearmMs) this.rearmAt.set(i, now + tr.rearmMs);
        this.firedCount++;
        for (const a of tr.actions) this.pending.push({ at: now + (a.delay ?? 0), a });
      });
    }
    // due actions
    this.pending = this.pending.filter((p) => {
      if (p.at > now) return true;
      this.run(p.a, runner);
      return false;
    });

    // slides
    this.motions = this.motions.filter((m) => {
      m.msLeft -= dtMs;
      const done = m.msLeft <= 0;
      for (const p of this.propsOf(m.group)) {
        const body = p.img.body as Phaser.Physics.Arcade.Body;
        if (done) {
          body.setVelocity(0, 0);
          p.homeX += m.dx;
          p.homeY += m.dy;
          body.reset(p.homeX, p.homeY);
        } else {
          body.setVelocity(m.vx, m.vy);
        }
        // a crusher coming down flattens whatever is under it (including on its last frame)
        if (alive && m.crush && m.vy > 0 && this.stateOf(p.img) === 1 && this.crushes(this.bodyRect(body), runner)) {
          this.hooks.kill('CRUSHED');
          alive = false;
        }
      }
      // hidden spikes in this group ride along
      for (const sp of this.spikes) {
        if (sp.group !== m.group) continue;
        if (done) {
          sp.ox = sp.homeOx + m.dx;
          sp.oy = sp.homeOy + m.dy;
          sp.homeOx = sp.ox;
          sp.homeOy = sp.oy;
        } else {
          sp.ox += m.vx * (dtMs / 1000);
          sp.oy += m.vy * (dtMs / 1000);
        }
        this.placeSpike(sp);
      }
      return !done;
    });

    // drops: fall until they land on solid ground (then stay), crush on the way
    for (const d of this.drops) {
      if (d.landed) continue;
      d.justLanded = false;
      d.vy = Math.min(d.vy + CONFIG.GRAVITY * 0.7 * (dtMs / 1000), CONFIG.MAX_FALL_SPEED);
      for (const p of this.propsOf(d.group)) {
        const body = p.img.body as Phaser.Physics.Arcade.Body;
        const nextY = p.img.y + d.vy * (dtMs / 1000);
        const c = Math.floor(p.img.x / T);
        const below = Math.floor((nextY + T / 2) / T);
        if (this.level.isSolidCell(c, below)) {
          d.landed = true;
          d.justLanded = true;
          body.setVelocity(0, 0);
          p.homeY = (below - 1) * T + T / 2;
          body.reset(p.img.x, p.homeY);
          this.scene.cameras.main.shake(90, 0.005);
          sfx.thud();
        } else if (nextY > DERIVED.LEVEL_H + T) {
          d.landed = true;
          this.setState(p.img, 0);
        } else {
          body.setVelocity(0, d.vy);
        }
        if (alive && this.stateOf(p.img) === 1 && (!d.landed || d.justLanded)) {
          const r = this.bodyRect(body);
          if (this.crushes(r, runner) || Phaser.Geom.Intersects.RectangleToRectangle(r, runner)) {
            this.hooks.kill('CRUSHED');
            alive = false;
          }
        }
      }
    }

    // blinking rhythm platforms
    for (const b of this.level.def.blink) this.blink(b, now, runner);

    // door hop
    if (this.door) {
      const d = this.door;
      d.t = Math.min(d.ms, d.t + dtMs);
      const u = d.t / d.ms;
      // short hops snap with an overshoot; flights glide along an arc
      const k = d.arc ? Phaser.Math.Easing.Sine.InOut(u) : Phaser.Math.Easing.Back.Out(u);
      const lift = d.arc ? -d.arc * T * Math.sin(Math.PI * u) : 0;
      this.level.setDoorOffset(d.fromX + (d.toX - d.fromX) * k, d.fromY + (d.toY - d.fromY) * k + lift);
      if (d.t >= d.ms) this.door = null;
    }

    // revealed spikes bite
    this.updateSpikes();
    if (alive) for (const s of this.spikes) if (s.live && Phaser.Geom.Intersects.RectangleToRectangle(s.hit, runner)) this.hooks.kill('SPIKED');

    this.drawDesync(now);
  }

  private blink(b: Blink, now: number, runner: Phaser.Geom.Rectangle) {
    const t = (((now + b.phase) % b.period) + b.period) % b.period;
    const on = t < b.on;
    const warn = on && t > b.on - 250; // flickers just before it drops out
    for (const p of this.propsOf(b.g)) {
      const cur = this.stateOf(p.img);
      if (on && cur === 2) {
        // never materialise inside the runner
        if (!Phaser.Geom.Intersects.RectangleToRectangle(p.img.getBounds(this.tmp), runner)) this.setState(p.img, 1);
      } else if (!on && cur === 1) {
        this.setState(p.img, 2);
      }
      if (this.stateOf(p.img) === 1) p.img.setAlpha(warn ? (Math.floor(now / 60) % 2 ? 0.45 : 1) : 1);
    }
  }

  private run(a: TrickAction, runner: Phaser.Geom.Rectangle) {
    switch (a.do) {
      case 'slide':
        this.motions.push({
          group: a.g,
          crush: !!a.crush,
          vx: (a.dx * T) / (a.ms / 1000),
          vy: (a.dy * T) / (a.ms / 1000),
          msLeft: a.ms,
          dx: a.dx * T,
          dy: a.dy * T,
        });
        sfx.blockDrop();
        break;
      case 'drop':
        this.drops.push({ group: a.g, vy: 0, landed: false });
        sfx.blockDrop();
        break;
      case 'vanish':
        for (const p of this.propsOf(a.g)) this.setState(p.img, 0);
        this.gone.add(a.g);
        sfx.crumble();
        break;
      case 'appear': {
        const blocked = this.propsOf(a.g).some((p) => Phaser.Geom.Intersects.RectangleToRectangle(p.img.getBounds(this.tmp), runner));
        if (blocked) {
          this.pending.push({ at: this.lastNow + 100, a }); // wait until the runner is clear
          return;
        }
        for (const p of this.propsOf(a.g)) this.setState(p.img, 1);
        sfx.thud();
        break;
      }
      case 'spikes':
        for (const s of this.spikes) {
          if (s.group !== a.g || s.shown) continue;
          s.shown = true;
          s.img.setVisible(true).setScale(1, 0.1);
          this.scene.tweens.add({ targets: s.img, scaleY: 1, duration: 70, ease: 'Back.Out' });
        }
        sfx.spikeUp();
        break;
      case 'door': {
        const cur = this.level.doorOffset;
        this.door = { fromX: cur.x, fromY: cur.y, toX: a.dx * T, toY: a.dy * T, t: 0, ms: a.ms, arc: a.arc ?? 0 };
        sfx.springArm();
        break;
      }
    }
  }

  private lastNow = 0;

  private drawDesync(now: number) {
    this.lastNow = now;
    const g = this.desyncG.clear();
    for (const [c0, r0, c1, r1] of this.level.def.desync) {
      const x = c0 * T;
      const y = r0 * T;
      const w = (c1 - c0 + 1) * T;
      const h = (r1 - r0 + 1) * T;
      g.fillStyle(COLORS.desync, 0.07).fillRect(x, y, w, h);
      g.lineStyle(1, COLORS.desync, 0.22);
      const off = (now / 25) % 16;
      for (let k = -h; k < w; k += 16) {
        const x0 = x + Math.max(0, k + off);
        const y0 = y + Math.max(0, -(k + off));
        const len = Math.min(w - (x0 - x), h - (y0 - y));
        if (len > 0) g.lineBetween(x0, y0, x0 + len, y0 + len);
      }
      g.lineStyle(1, COLORS.desync, 0.5).strokeRect(x, y, w, h);
    }
  }

  // ------------------------------------------------------------- queries
  /** The door is mid-move (it doesn't count as reached until it settles). */
  get doorMoving(): boolean {
    return this.door !== null || this.pending.some((p) => p.a.do === 'door');
  }

  /** Is this cell part of a trick (devil traps can't go here)? */
  isReserved(c: number, r: number): boolean {
    for (const cells of this.level.propCells.values()) if (cells.some((p) => p.c === c && p.r === r)) return true;
    for (const cells of this.level.hiddenSpikeCells.values()) if (cells.some((p) => p.c === c && p.r === r)) return true;
    return this.occupies(c, r);
  }

  /** Is a solid trick piece currently in this cell? */
  occupies(c: number, r: number): boolean {
    const cell = this.tmp.setTo(c * T + 2, r * T + 2, T - 4, T - 4);
    return this.props.some((p) => this.stateOf(p.img) === 1 && Phaser.Geom.Intersects.RectangleToRectangle(p.img.getBounds(new Phaser.Geom.Rectangle()), cell));
  }

  get objects(): Phaser.GameObjects.GameObject[] {
    return [...this.props.map((p) => p.img), ...this.spikes.map((s) => s.img), this.desyncG];
  }

  // ------------------------------------------------------------ online
  snapshot(): TricksSnap {
    const p: number[] = [];
    for (const pr of this.props) p.push(Math.round(pr.img.x), Math.round(pr.img.y), this.stateOf(pr.img));
    const s = [...new Set(this.spikes.filter((x) => x.shown).map((x) => x.group))].join('');
    const d = this.level.doorOffset;
    const so: number[] = [];
    for (const sp of this.spikes) so.push(Math.round(sp.ox), Math.round(sp.oy));
    return { p, s, so, d: [Math.round(d.x), Math.round(d.y)] };
  }

  /** Guest: adopt the host's trick state (positions, visibility, spikes, door). */
  applyRemote(snap: TricksSnap, now: number) {
    if (!snap || !Array.isArray(snap.p)) return;
    this.props.forEach((pr, i) => {
      const x = Number(snap.p[i * 3]);
      const y = Number(snap.p[i * 3 + 1]);
      const st = Number(snap.p[i * 3 + 2]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      (pr.img.body as Phaser.Physics.Arcade.Body).reset(x, y);
      if (st !== this.stateOf(pr.img) && (st === 0 || st === 1 || st === 2)) this.setState(pr.img, st);
    });
    const shown = String(snap.s ?? '');
    for (const s of this.spikes) {
      if (shown.includes(s.group) && !s.shown) this.run({ do: 'spikes', g: s.group }, new Phaser.Geom.Rectangle());
      if (!shown.includes(s.group) && s.shown) {
        s.shown = false;
        s.img.setVisible(false);
      }
    }
    if (Array.isArray(snap.so)) {
      this.spikes.forEach((sp, i) => {
        const ox = Number(snap.so![i * 2]);
        const oy = Number(snap.so![i * 2 + 1]);
        if (!Number.isFinite(ox) || !Number.isFinite(oy)) return;
        sp.ox = ox;
        sp.oy = oy;
        this.placeSpike(sp);
      });
    }
    this.updateSpikes();
    if (Array.isArray(snap.d)) this.level.setDoorOffset(Number(snap.d[0]) || 0, Number(snap.d[1]) || 0);
    this.drawDesync(now);
  }
}
