import Phaser from 'phaser';
import { music } from '../systems/Music';
import { CONFIG, COLORS, TRAPS, TRAP_ORDER } from '../config';
import { LEVELS } from '../levels';
import { onKeyDown } from '../systems/Keys';
import { sfx } from '../systems/Sfx';
import { drawTrapIcon } from '../ui/trapIcons';
import { filmEdges, keyLabel, panel, screenBackdrop, text } from '../ui/theme';

/** Rules on one page: runner, devil, turn-based mode, scoring. */
export class HowToScene extends Phaser.Scene {
  constructor() {
    super('HowTo');
  }

  create() {
    music.play('title');
    const W = CONFIG.GAME_W;
    const H = CONFIG.GAME_H;
    this.cameras.main.setBackgroundColor(COLORS.screenBg).fadeIn(200);
    screenBackdrop(this, W, H);
    const g = this.add.graphics();
    filmEdges(g, W, H);
    text(this, W / 2, 38, 'HOW TO PLAY', { size: 34, ox: 0.5, spacing: 4, weight: '900' });

    const colW = 372;
    const gap = 22;
    const x0 = (W - 3 * colW - 2 * gap) / 2;
    const top = 96;
    const colH = 392;
    const cols = [x0, x0 + colW + gap, x0 + 2 * (colW + gap)];
    const heads: [string, number][] = [
      ['RUNNER  ·  keyboard or tilt', COLORS.accent],
      ['DEVIL  ·  mouse or touch', COLORS.devil],
      ['TURN-BASED MODE', COLORS.energy],
    ];
    cols.forEach((x, i) => {
      panel(g, x, top, colW, colH, { radius: 14 });
      g.fillStyle(heads[i][1], 1).fillRoundedRect(x, top, colW, 5, { tl: 14, tr: 14, bl: 0, br: 0 });
      text(this, x + 20, top + 20, heads[i][0], { size: 15, color: heads[i][1], spacing: 2 });
    });

    // a row of keycaps followed by a description
    const row = (x: number, y: number, keys: string[], desc: string, color: number = COLORS.text) => {
      let cx = x;
      keys.forEach((k, i) => {
        if (k === '/') {
          text(this, cx + 2, y + 11, '/', { size: 12, color: COLORS.dim, oy: 0.5 });
          cx += 14;
          return;
        }
        cx += keyLabel(this, g, cx, y, k, { color }).w + (i < keys.length - 1 ? 5 : 0);
      });
      text(this, cx + 12, y + 11, desc, { size: 13, color: 0xc6cbe6, weight: 'normal', oy: 0.5 });
    };
    const para = (x: number, y: number, s: string, color = 0xa4abcc) =>
      text(this, x, y, s, { size: 13, color, weight: 'normal' }).setLineSpacing(5).setWordWrapWidth(colW - 40);

    // ---- runner
    let x = cols[0] + 20;
    row(x, top + 58, ['A', 'D', '/', '←', '→'], 'run');
    row(x, top + 90, ['W', '/', 'SPACE'], 'jump (hold for higher)');
    para(
      x,
      top + 134,
      'On a phone: tilt to run, tap anywhere to jump.\n\n' +
        'Reach the door before the clock runs out.\n\n' +
        'Every level hides its own tricks. They fire the same way every time, so you can learn them.\n\n' +
        `Purple zones lag your controls by ${(CONFIG.DESYNC_INPUT_LAG_MS / 1000).toFixed(2)}s.\n\n` +
        'Your faint pink echo is where the devil sees you. Use it to fake them out.',
    );

    // ---- devil
    x = cols[1] + 20;
    para(x, top + 56, 'Click a tile to place the selected trap (on a phone: tap it, then tap again). Wheel, 1–5 or the cards switch traps.', 0xc6cbe6);
    TRAP_ORDER.forEach((type, i) => {
      const y = top + 112 + i * 34;
      const cfg = TRAPS[type];
      g.fillStyle(0x0b0d18, 1).fillRoundedRect(x, y, 30, 28, 6);
      drawTrapIcon(g, type, x + 15, y + 14, 22, COLORS.trap[type], 1);
      text(this, x + 42, y + 6, `${i + 1}  ${cfg.name}`, { size: 13, color: COLORS.trap[type] });
      for (let k = 0; k < cfg.cost; k++) g.fillStyle(COLORS.energy, 1).fillCircle(x + 200 + k * 11, y + 14, 3.5);
    });
    para(
      x,
      top + 290,
      `Traps arm first (only you see the warning), then strike. Each one replays on the runner's next ${CONFIG.TRAP_REPLAY_RUNS} runs at the same moment.\n` +
        `Max ${CONFIG.MAX_ACTIVE_TRAPS} at once. Spawn and door are safe.`,
    );

    // ---- turn-based
    x = cols[2] + 20;
    para(x, top + 56, `Plan ${CONFIG.PLAN_STEPS} steps, then the turn plays (${((CONFIG.PLAN_STEPS * CONFIG.STEP_MS) / 1000).toFixed(1)}s).`, 0xc6cbe6);
    row(x, top + 92, ['A', 'D'], 'step left / right', COLORS.energy);
    row(x, top + 122, ['W'], 'jump up', COLORS.energy);
    row(x, top + 152, ['Q', 'E'], 'jump left / right', COLORS.energy);
    row(x, top + 182, ['S'], 'wait', COLORS.energy);
    row(x, top + 212, ['⌫'], 'undo      ', COLORS.energy);
    row(x + 150, top + 212, ['ENTER'], 'play now', COLORS.energy);
    para(
      x,
      top + 252,
      'On a phone, tap the step buttons. The dotted line is a rough preview of your path.\n\n' +
        `While you plan, the devil places traps. They arm while the turn plays. The devil gets +${CONFIG.TURN_ENERGY} energy per turn. The clock only runs while a turn is playing.`,
    );

    // ---- scoring strip
    const sy = top + colH + 18;
    const sw = 3 * colW + 2 * gap;
    panel(g, x0, sy, sw, 96, { radius: 14 });
    text(this, x0 + 20, sy + 16, 'SCORING', { size: 13, spacing: 3, color: COLORS.dim });
    const score = (cx: number, big: string, small: string, color: number) => {
      text(this, cx, sy + 40, big, { size: 22, color, weight: '900' });
      text(this, cx, sy + 70, small, { size: 12, color: COLORS.dim, weight: 'normal' });
    };
    score(x0 + 20, `${CONFIG.SCORE_CLEAR} + ${CONFIG.SCORE_PER_SECOND_LEFT}/s`, 'runner reaches the door (per second left)', COLORS.accent);
    score(x0 + 310, `${CONFIG.SCORE_DEVIL_KILL}`, 'devil snipes the runner with a trap', COLORS.devil);
    score(x0 + 560, `${CONFIG.SCORE_LEVEL_DEATH}`, 'to the devil when the level kills', COLORS.devil);
    score(x0 + 810, `${CONFIG.SCORE_TIMEOUT}`, 'to the devil if time runs out', COLORS.devil);
    text(this, x0 + sw - 20, sy + 16, `${LEVELS.length} LEVELS · ROLES SWAP EVERY LEVEL`, { size: 12, color: COLORS.dim, ox: 1, spacing: 2 });

    text(this, W / 2, H - 38, 'ESC / SPACE / CLICK  ·  back', { size: 12, color: COLORS.dim, ox: 0.5, spacing: 2 });
    const back = () => {
      sfx.select();
      this.scene.start('Title');
    };
    const off = onKeyDown((e) => {
      if (e.code === 'Escape' || e.code === 'Space' || e.code === 'Enter' || e.code === 'Backspace') back();
    });
    this.input.once('pointerdown', back);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, off);
  }
}
