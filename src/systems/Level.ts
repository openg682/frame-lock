import Phaser from 'phaser';
import { CONFIG, DERIVED } from '../config';
import type { LevelDef } from '../levels';

/** Tileset frame indices (see BootScene 'tiles' texture). */
export const TILE_SOLID = 0;
export const TILE_BLOCK = 1;

export class Level {
  readonly map: Phaser.Tilemaps.Tilemap;
  readonly layer: Phaser.Tilemaps.TilemapLayer;
  /** Runner spawn (centre of the body). */
  readonly spawn = new Phaser.Math.Vector2();
  readonly spawnCell = new Phaser.Math.Vector2();
  readonly doorCell = new Phaser.Math.Vector2();
  readonly door = new Phaser.Geom.Rectangle();
  readonly spikes: Phaser.Geom.Rectangle[] = [];
  /** Trick pieces: map letters a–z → their cells (built by the Tricks system). */
  readonly propCells = new Map<string, { c: number; r: number }[]>();
  /** Hidden spikes: map digits 1–9 → their cells (revealed by tricks). */
  readonly hiddenSpikeCells = new Map<string, { c: number; r: number }[]>();
  /** Door art, so tricks can move it. */
  readonly doorParts: Phaser.GameObjects.Components.Transform[] = [];
  private readonly doorHome = new Phaser.Geom.Rectangle();
  /** Every display object belonging to the level (for camera ignore lists). */
  readonly objects: Phaser.GameObjects.GameObject[] = [];

  constructor(scene: Phaser.Scene, readonly def: LevelDef) {
    const T = CONFIG.TILE;
    if (def.rows.length !== CONFIG.ROWS) {
      throw new Error(`Level "${def.name}" has ${def.rows.length} rows, expected ${CONFIG.ROWS}`);
    }

    const data: number[][] = [];
    let hasSpawn = false;
    let hasDoor = false;

    def.rows.forEach((row, r) => {
      if (row.length !== CONFIG.COLS) {
        throw new Error(`Level "${def.name}" row ${r} has ${row.length} cols, expected ${CONFIG.COLS}`);
      }
      const out: number[] = [];
      [...row].forEach((ch, c) => {
        out.push(ch === '#' ? TILE_SOLID : -1);
        const x = c * T;
        const y = r * T;
        if (ch === 'P') {
          this.spawn.set(x + T / 2, y + T - CONFIG.RUNNER_H / 2);
          this.spawnCell.set(c, r);
          hasSpawn = true;
        } else if (ch === 'G') {
          // Door is 1 tile wide, 1.5 tiles tall, standing on the tile below.
          this.door.setTo(x + 4, y + T - 48, T - 8, 48);
          this.doorCell.set(c, r);
          const glow = scene.add.rectangle(x + T / 2, y + T - 24, T + 16, 64, 0xffd23e, 0.18).setDepth(-1);
          glow.setBlendMode(Phaser.BlendModes.ADD);
          scene.tweens.add({ targets: glow, alpha: 0.05, yoyo: true, repeat: -1, duration: 700, ease: 'Sine.InOut' });
          const img = scene.add.image(x + T / 2, y + T, 'door').setOrigin(0.5, 1);
          this.objects.push(glow, img);
          this.doorParts.push(glow, img);
          this.doorHome.setTo(this.door.x, this.door.y, this.door.width, this.door.height);
          hasDoor = true;
        } else if (ch === '^') {
          // Hitbox is the lower part of the tile only.
          this.spikes.push(new Phaser.Geom.Rectangle(x + 4, y + T - 12, T - 8, 12));
          this.objects.push(scene.add.image(x, y, 'spike').setOrigin(0, 0));
        } else if (/[a-z]/.test(ch)) {
          if (!this.propCells.has(ch)) this.propCells.set(ch, []);
          this.propCells.get(ch)!.push({ c, r });
        } else if (/[1-9]/.test(ch)) {
          if (!this.hiddenSpikeCells.has(ch)) this.hiddenSpikeCells.set(ch, []);
          this.hiddenSpikeCells.get(ch)!.push({ c, r });
        }
      });
      data.push(out);
    });

    if (!hasSpawn) throw new Error(`Level "${def.name}" has no spawn (P)`);
    if (!hasDoor) throw new Error(`Level "${def.name}" has no door (G)`);

    this.map = scene.make.tilemap({ data, tileWidth: T, tileHeight: T });
    const tileset = this.map.addTilesetImage('tiles', 'tiles', T, T, 0, 0);
    if (!tileset) throw new Error('Tileset texture "tiles" missing');
    const layer = this.map.createLayer(0, tileset, 0, 0);
    if (!layer) throw new Error('Could not create tile layer');
    this.layer = layer;
    this.layer.setCollision([TILE_SOLID, TILE_BLOCK]);
    this.objects.push(this.layer);
  }

  inBounds(c: number, r: number): boolean {
    return c >= 0 && c < CONFIG.COLS && r >= 0 && r < CONFIG.ROWS;
  }

  isSolidCell(c: number, r: number): boolean {
    if (!this.inBounds(c, r)) return false;
    const t = this.layer.getTileAt(c, r);
    return !!t && t.collides;
  }

  /** Index of the tile in a cell (-1 = empty). */
  cellIndex(c: number, r: number): number {
    return this.layer.getTileAt(c, r)?.index ?? -1;
  }

  /** Put (index >= 0) or remove (index -1) a tile at runtime. */
  setCell(c: number, r: number, index: number) {
    if (!this.inBounds(c, r)) return;
    if (index < 0) this.layer.removeTileAt(c, r);
    else this.layer.putTileAt(index, c, r);
  }

  cellRect(c: number, r: number, out = new Phaser.Geom.Rectangle()): Phaser.Geom.Rectangle {
    const T = CONFIG.TILE;
    return out.setTo(c * T, r * T, T, T);
  }

  /** Is the world point inside a solid tile (or outside the side walls)? */
  solidAt(wx: number, wy: number): boolean {
    if (wx < 0 || wx >= DERIVED.LEVEL_W) return true;
    if (wy < 0 || wy >= DERIVED.LEVEL_H) return false;
    const tile = this.layer.getTileAtWorldXY(wx, wy);
    return !!tile && tile.collides;
  }

  /** Move the door (and its art) to an offset from where the map put it. */
  setDoorOffset(dx: number, dy: number) {
    const ox = this.doorHome.x + dx - this.door.x;
    const oy = this.doorHome.y + dy - this.door.y;
    this.door.setTo(this.doorHome.x + dx, this.doorHome.y + dy, this.door.width, this.door.height);
    for (const p of this.doorParts) {
      p.x += ox;
      p.y += oy;
    }
  }

  get doorOffset(): { x: number; y: number } {
    return { x: this.door.x - this.doorHome.x, y: this.door.y - this.doorHome.y };
  }

  /** Is (c, r) inside any desync zone? */
  inDesync(bounds: Phaser.Geom.Rectangle): boolean {
    const T = CONFIG.TILE;
    return (this.def.desync ?? []).some(([c0, r0, c1, r1]) =>
      Phaser.Geom.Intersects.RectangleToRectangle(bounds, new Phaser.Geom.Rectangle(c0 * T, r0 * T, (c1 - c0 + 1) * T, (r1 - r0 + 1) * T)),
    );
  }

  hitsHazard(bounds: Phaser.Geom.Rectangle): boolean {
    return this.spikes.some((s) => Phaser.Geom.Intersects.RectangleToRectangle(s, bounds));
  }

  reachedDoor(bounds: Phaser.Geom.Rectangle): boolean {
    return Phaser.Geom.Intersects.RectangleToRectangle(this.door, bounds);
  }
}
