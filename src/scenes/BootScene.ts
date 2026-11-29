import Phaser from 'phaser';
import { CONFIG, COLORS } from '../config';

/** Generates every texture from shapes — no external art. */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create() {
    const T = CONFIG.TILE;
    const g = this.make.graphics({ x: 0, y: 0 }, false);

    // ---- tiles (frame 0 = solid, frame 1 = landed trap block)
    // vertical shading in bands (gradient fills don't work when baking textures)
    const bands = [0x353c66, 0x323962, 0x2f355d, 0x2c3258, 0x292e52, 0x262b4c, 0x24284a, 0x222646];
    bands.forEach((c, i) => g.fillStyle(c).fillRect(0, (i * T) / bands.length, T, T / bands.length + 1));
    g.fillStyle(COLORS.tileShadow).fillRect(0, T - 3, T, 3);
    g.fillStyle(COLORS.tileEdge).fillRect(0, 0, T, 2);
    g.fillStyle(0x8f9ae6, 0.55).fillRect(0, 0, T, 1);
    g.fillStyle(0xffffff, 0.04).fillRect(0, 2, 1, T - 5);
    g.lineStyle(1, 0x12152a, 1).strokeRect(0.5, 0.5, T - 1, T - 1);
    g.lineStyle(1, 0x454d82, 0.35).strokeRect(5.5, 7.5, T - 11, T - 14);
    g.fillStyle(0x5560a8, 0.6).fillCircle(4, 6, 1.2).fillCircle(T - 4, 6, 1.2).fillCircle(4, T - 6, 1.2).fillCircle(T - 4, T - 6, 1.2);
    this.drawBlock(g, T, 0);
    g.generateTexture('tiles', T * 2, T);
    g.clear();
    // named frames so trick pieces can use single tiles
    this.textures.get('tiles').add(0, 0, 0, 0, T, T);
    this.textures.get('tiles').add(1, 0, T, 0, T, T);

    // ---- falling block (same art as tile frame 1)
    this.drawBlock(g, 0, 0);
    g.generateTexture('block', T, T);
    g.clear();

    // ---- spring pad (arrow drawn separately so it can flip)
    g.fillStyle(0x1d3a26).fillRect(2, T - 8, T - 4, 8);
    g.fillStyle(COLORS.trap.spring).fillRect(4, T - 12, T - 8, 4);
    g.lineStyle(2, COLORS.trap.spring);
    for (let i = 0; i < 3; i++) g.lineBetween(8, T - 14 - i * 5, T - 8, T - 17 - i * 5);
    g.fillStyle(COLORS.trap.spring).fillTriangle(T - 6, T - 26, T - 14, T - 31, T - 14, T - 21);
    g.generateTexture('spring', T, T);
    g.clear();

    // ---- runner: a little film-canister bot with a visor
    const W = CONFIG.RUNNER_W;
    const H = CONFIG.RUNNER_H;
    g.fillStyle(COLORS.runner).fillRoundedRect(0, 0, W, H, 5);
    g.fillStyle(0x0b0c16).fillRoundedRect(3, 6, W - 6, 8, 3);
    g.fillStyle(0xffffff).fillRect(W - 9, 8, 4, 4);
    g.fillStyle(0x0b0c16, 0.35).fillRect(0, H - 5, W, 5);
    g.generateTexture('runner', W, H);
    g.clear();

    // ---- ghost: the runner as the devil's delayed feed shows it
    g.lineStyle(2, COLORS.ghost, 1).strokeRoundedRect(1, 1, W - 2, H - 2, 5);
    g.fillStyle(COLORS.ghost, 0.35).fillRoundedRect(1, 1, W - 2, H - 2, 5);
    g.fillStyle(COLORS.ghost).fillRect(3, 7, W - 6, 6);
    g.generateTexture('ghost', W, H);
    g.clear();

    // ---- door: a lit frame
    g.fillStyle(COLORS.door, 0.16).fillRoundedRect(0, 0, T, 48, { tl: 10, tr: 10, bl: 0, br: 0 });
    g.lineStyle(3, COLORS.door, 1).strokeRoundedRect(2, 2, T - 4, 46, { tl: 9, tr: 9, bl: 0, br: 0 });
    g.fillStyle(0x2c230a).fillRoundedRect(6, 6, T - 12, 40, { tl: 6, tr: 6, bl: 0, br: 0 });
    g.fillStyle(0x1c1606).fillRect(6, 28, T - 12, 18);
    g.fillStyle(COLORS.door, 0.35).fillRect(9, 12, T - 18, 2).fillRect(9, 20, T - 18, 2);
    g.fillStyle(COLORS.door).fillCircle(T - 11, 30, 2.5);
    g.fillStyle(0xffffff, 0.7).fillRect(8, 6, 2, 10);
    g.generateTexture('door', T, 48);
    g.clear();

    // ---- spike strip
    for (let i = 0; i < 3; i++) {
      const x = 2 + i * 10;
      g.fillStyle(0xb8304c).fillTriangle(x, T, x + 5, T - 15, x + 10, T);
      g.fillStyle(COLORS.spike).fillTriangle(x, T, x + 5, T - 15, x + 5, T);
    }
    g.fillStyle(0xffffff, 0.8);
    for (let i = 0; i < 3; i++) g.fillRect(6 + i * 10, T - 14, 1.5, 3);
    g.fillStyle(0x5a1424).fillRect(0, T - 2, T, 2);
    g.generateTexture('spike', T, T);
    g.clear();

    // ---- particle pixel
    g.fillStyle(0xffffff).fillRect(0, 0, 4, 4);
    g.generateTexture('pixel', 4, 4);
    g.destroy();

    this.scene.start('Title');
  }

  private drawBlock(g: Phaser.GameObjects.Graphics, x: number, y: number) {
    const T = CONFIG.TILE;
    g.fillStyle(0x4a5070).fillRect(x, y, T, T);
    g.fillStyle(COLORS.trap.block).fillRect(x + 2, y + 2, T - 4, T - 4);
    g.fillStyle(0x4a5070).fillRect(x + 6, y + 6, T - 12, T - 12);
    g.lineStyle(2, 0x2a2f48).lineBetween(x + 6, y + 6, x + T - 6, y + T - 6).lineBetween(x + T - 6, y + 6, x + 6, y + T - 6);
  }
}
