import Phaser from 'phaser';
import { CONFIG, COLORS, FONT, RUNTIME } from '../config';
import type { GameScene } from '../scenes/GameScene';

/**
 * F1 overlay for explaining the game: delay, phase, queued steps, buffer size,
 * and a line tying the runner's true position to its delayed ghost on both views.
 */
export class DebugOverlay {
  private g: Phaser.GameObjects.Graphics;
  private text: Phaser.GameObjects.Text;
  private linkText: Phaser.GameObjects.Text;

  constructor(scene: Phaser.Scene) {
    this.g = scene.add.graphics().setDepth(100);
    this.text = scene.add
      .text(12, 30, '', { fontFamily: FONT, fontSize: '12px', color: '#ffe680', lineSpacing: 3 })
      .setDepth(101);
    this.linkText = scene.add
      .text(0, 0, '', { fontFamily: FONT, fontSize: '12px', color: '#ffe680', fontStyle: 'bold' })
      .setOrigin(0.5, 1)
      .setDepth(101);
  }

  update(game: GameScene) {
    const on = RUNTIME.debug;
    this.g.clear();
    this.text.setVisible(on);
    this.linkText.setVisible(on);
    if (!on) return;

    const g = this.g;
    const runner = game.runner.sprite;
    const ghost = game.devil.ghostSample;
    const yellow = 0xffe680;
    const rx = runner.x;
    const ry = runner.y;
    const gx = ghost.x;
    const gy = ghost.y;

    // ---- position link: true (cyan) vs delayed (pink), in every visible view
    const cams = [game.runnerCam, game.devilCam].filter((c) => c.visible);
    for (const cam of cams) {
      const r = game.toScreen(cam, rx, ry);
      const d = game.toScreen(cam, gx, gy);
      g.lineStyle(1, yellow, 0.8);
      this.dashed(g, r.x, r.y, d.x, d.y);
      g.fillStyle(COLORS.runner, 1).fillCircle(r.x, r.y, 4);
      g.lineStyle(2, COLORS.ghost, 1).strokeRect(d.x - CONFIG.RUNNER_W / 2, d.y - CONFIG.RUNNER_H / 2, CONFIG.RUNNER_W, CONFIG.RUNNER_H);
    }
    // ...and, in split-screen, across the divider: truth on the runner view → ghost on the devil view
    const r0 = game.toScreen(game.runnerCam, rx, ry);
    const d1 = game.toScreen(game.devilCam, gx, gy);
    const lx = cams.length === 2 ? (r0.x + d1.x) / 2 : game.toScreen(cams[0], (rx + gx) / 2, 0).x;
    const ly = cams.length === 2 ? (r0.y + d1.y) / 2 : (ry + gy) / 2;
    if (cams.length === 2) g.lineStyle(2, yellow, 0.9).lineBetween(r0.x, r0.y, d1.x, d1.y);
    const dist = Math.hypot(rx - gx, ry - gy);
    this.linkText.setPosition(lx, ly - 6).setText(`Δt ${game.devil.totalDelay.toFixed(0)}ms · ${dist.toFixed(0)}px`);
    this.text.setPosition((cams[0]?.x ?? 0) + 12, 30);

    // ---- text panel
    const arming = game.traps.traps.filter((t) => t.state === 'arming').length;
    const active = game.traps.traps.filter((t) => t.state === 'active').length;
    const v = game.runner.body.velocity;
    const lines = [
      'DEBUG  (F1)        [ / ]  change delay',
      `devil delay   ${RUNTIME.devilDelayMs} ms${game.devil.totalDelay > RUNTIME.devilDelayMs ? ` (+${(game.devil.totalDelay - RUNTIME.devilDelayMs).toFixed(0)} net)` : ''}`,
      `level clock   ${(game.gameTime / 1000).toFixed(2)} s`,
      `phase         ${game.phase.toUpperCase()}${game.isFrozen ? '  KNOCKED' : ''}${game.inDesync ? `  DESYNC +${CONFIG.DESYNC_INPUT_LAG_MS}ms input` : ''}`,
      `buffer        ${game.buffer.size} samples`,
      `devil traps   ${arming} arming · ${active} active (max ${CONFIG.MAX_ACTIVE_TRAPS})`,
      `level tricks  ${game.tricks.firedCount}/${game.level.def.tricks.length} fired this life`,
      `runner        ${rx.toFixed(0)}, ${ry.toFixed(0)}   v ${v.x.toFixed(0)}, ${v.y.toFixed(0)}`,
      `ghost         ${gx.toFixed(0)}, ${gy.toFixed(0)}`,
      `fps           ${game.game.loop.actualFps.toFixed(0)}`,
    ];
    this.text.setText(lines.join('\n'));
    const b = this.text.getBounds();
    g.fillStyle(0x000000, 0.7).fillRect(b.x - 6, b.y - 6, b.width + 12, b.height + 12);
    g.lineStyle(1, yellow, 0.6).strokeRect(b.x - 6, b.y - 6, b.width + 12, b.height + 12);
  }

  private dashed(g: Phaser.GameObjects.Graphics, x1: number, y1: number, x2: number, y2: number) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const n = Math.floor(len / 8);
    for (let i = 0; i < n; i += 2) {
      const a = i / n;
      const b = Math.min(1, (i + 1) / n);
      g.lineBetween(x1 + (x2 - x1) * a, y1 + (y2 - y1) * a, x1 + (x2 - x1) * b, y1 + (y2 - y1) * b);
    }
  }
}
