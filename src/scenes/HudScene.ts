import Phaser from 'phaser';
import { CONFIG, COLORS, DERIVED, RUNTIME, TRAPS, TRAP_ORDER } from '../config';
import { LEVELS } from '../levels';
import { drawTrapIcon } from '../ui/trapIcons';
import { drawArrow } from '../ui/icons';
import type { GameScene } from './GameScene';
import { match } from '../systems/Match';
import { onKeyDown } from '../systems/Keys';
import { sfx } from '../systems/Sfx';
import { DebugOverlay } from '../ui/DebugOverlay';
import { net } from '../net/Net';
import { keycap, panel, pill, text, hex, type TextOpts } from '../ui/theme';
import { stepDir, isJumpStep, type Step } from '../systems/TurnPlan';
import { IS_TOUCH, tilt, touch } from '../systems/Tilt';

/** A touch button registered for this frame. */
interface Btn {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Held while a finger is on it. */
  hold?: 'left' | 'right';
  /** Fires on touch. */
  tap?: () => void;
}

/** Room for the pause button before the view chips on a touchscreen. */
const CHIP_X0 = IS_TOUCH ? 58 : 12;

const HUD_Y = DERIVED.HUD_Y;
const HUD_H = CONFIG.GAME_H - HUD_Y;

// devil palette geometry
const CARD_W = 98;
const CARD_H = 62;
const CARD_GAP = 8;
const CARDS_W = TRAP_ORDER.length * CARD_W + (TRAP_ORDER.length - 1) * CARD_GAP;
const CARD_DY = 40;

// turn plan geometry
const SLOT = 48;
const SLOT_GAP = 8;

/** A horizontal slice of the screen owned by one role (half in local, full online). */
interface Area {
  x: number;
  w: number;
}

/** Draw a small skull icon centred at (x, y). */
function drawSkull(g: Phaser.GameObjects.Graphics, x: number, y: number, s: number, color: number) {
  g.fillStyle(color, 1).fillCircle(x, y - s * 0.12, s * 0.5);
  g.fillRoundedRect(x - s * 0.3, y + s * 0.15, s * 0.6, s * 0.32, 2);
  g.fillStyle(0x0a0b12, 1).fillCircle(x - s * 0.19, y - s * 0.1, s * 0.13).fillCircle(x + s * 0.19, y - s * 0.1, s * 0.13);
  g.fillRect(x - s * 0.04, y + s * 0.2, s * 0.08, s * 0.24);
}

/** A planned step as an icon. */
function drawStep(g: Phaser.GameObjects.Graphics, s: Step, cx: number, cy: number, size: number, color: number, alpha = 1) {
  const dir = stepDir(s);
  if (s === 'W') {
    g.fillStyle(color, alpha).fillRoundedRect(cx - size * 0.22, cy - size * 0.22, size * 0.14, size * 0.44, 2);
    g.fillRoundedRect(cx + size * 0.08, cy - size * 0.22, size * 0.14, size * 0.44, 2);
    return;
  }
  if (!isJumpStep(s)) {
    drawArrow(g, cx, cy, dir < 0 ? Math.PI : 0, size * 0.62, color, alpha);
    return;
  }
  const angle = dir === 0 ? -Math.PI / 2 : dir < 0 ? (-Math.PI * 3) / 4 : -Math.PI / 4;
  drawArrow(g, cx, cy, angle, size * 0.62, color, alpha);
  g.fillStyle(color, alpha * 0.6).fillRect(cx - size * 0.28, cy + size * 0.3, size * 0.56, 2);
}

/**
 * Screen-space HUD. Layout depends on the mode:
 *  - local: runner on the left half, devil on the right half;
 *  - online: this device's role gets the full width, the other role isn't drawn.
 * Text is immediate-mode: t(id, …) each frame; anything not drawn this frame is hidden.
 */
export class HudScene extends Phaser.Scene {
  private g!: Phaser.GameObjects.Graphics;
  /** Static layers: redrawn only when the layout changes (role / mode / level), not every frame. */
  private bg!: Phaser.GameObjects.Graphics;
  private bgTop!: Phaser.GameObjects.Graphics;
  /** The static layers baked to textures (drawn as one image each). */
  private bgRT!: Phaser.GameObjects.RenderTexture;
  private bgTopRT!: Phaser.GameObjects.RenderTexture;
  private staticKey = '';
  private staticPass = false;
  private persist = new Set<string>();
  private over!: Phaser.GameObjects.Graphics;
  private top!: Phaser.GameObjects.Graphics;
  private debug!: DebugOverlay;
  private pool = new Map<string, Phaser.GameObjects.Text>();
  private used = new Set<string>();
  private devilArea: Area | null = null;
  private devilPanelY = 0;
  /** Touch: buttons drawn this frame, and what each finger is doing. */
  private btns: Btn[] = [];
  private holds = new Map<number, 'left' | 'right' | 'jump'>();

  constructor() {
    super('Hud');
  }

  private get game_(): GameScene {
    return this.scene.get('Game') as GameScene;
  }

  create() {
    // The scene is relaunched every level: drop pools from the previous run.
    this.pool = new Map();
    this.used = new Set();
    this.persist = new Set();
    this.staticKey = '';
    this.bg = this.add.graphics();
    this.bgTop = this.add.graphics().setDepth(79);
    // only as big as what they hold: the HUD strip, and the badge at the top
    this.bgRT = this.add.renderTexture(0, HUD_Y, CONFIG.GAME_W, HUD_H).setOrigin(0).setDepth(0);
    this.bgTopRT = this.add.renderTexture(CONFIG.GAME_W / 2 - 130, 0, 260, 72).setOrigin(0).setDepth(79);
    this.g = this.add.graphics();
    this.over = this.add.graphics().setDepth(50);
    this.top = this.add.graphics().setDepth(80);

    this.debug = new DebugOverlay(this);
    const offKeys = onKeyDown((e) => {
      if (e.code === 'F1' || e.code === 'Backquote') {
        RUNTIME.debug = !RUNTIME.debug;
        sfx.select();
      } else if (RUNTIME.debug && (e.code === 'BracketLeft' || e.code === 'BracketRight')) {
        const step = e.code === 'BracketLeft' ? -CONFIG.DEVIL_DELAY_STEP_MS : CONFIG.DEVIL_DELAY_STEP_MS;
        RUNTIME.devilDelayMs = Phaser.Math.Clamp(RUNTIME.devilDelayMs + step, CONFIG.DEVIL_DELAY_MIN_MS, CONFIG.DEVIL_DELAY_MAX_MS);
        sfx.select();
      }
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      offKeys();
      this.holds.clear();
      this.syncTouch();
    });

    // touch: buttons, and any other touch is a jump (hold for higher)
    if (IS_TOUCH) {
      this.input.addPointer(2);
      this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.onTouchDown(p));
      this.input.on('pointerup', (p: Phaser.Input.Pointer) => this.onTouchUp(p));
      this.input.on('pointerupoutside', (p: Phaser.Input.Pointer) => this.onTouchUp(p));
    }

    // palette clicks
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      const game = this.game_;
      const area = this.devilArea;
      if (!game?.devil || !area || !p.leftButtonDown() || game.localRole === 'runner') return;
      const x0 = this.cardsX(area);
      const y0 = this.devilPanelY + CARD_DY;
      TRAP_ORDER.forEach((type, i) => {
        const x = x0 + i * (CARD_W + CARD_GAP);
        if (p.x >= x && p.x < x + CARD_W && p.y >= y0 && p.y < y0 + CARD_H) game.devil.select(type);
      });
    });
  }

  private onTouchDown(p: Phaser.Input.Pointer) {
    const game = this.game_;
    if (!game?.runner || this.scene.isPaused('Game')) return;
    const b = this.btns.find((b) => p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h);
    if (b) {
      if (b.hold) this.holds.set(p.id, b.hold);
      else b.tap?.();
    } else if (game.localRole !== 'devil' && !game.turnMode) {
      this.holds.set(p.id, 'jump');
      touch.jumpTapped = true;
    }
    this.syncTouch();
  }

  private onTouchUp(p: Phaser.Input.Pointer) {
    this.holds.delete(p.id);
    this.syncTouch();
  }

  private syncTouch() {
    const v = [...this.holds.values()];
    touch.left = v.includes('left');
    touch.right = v.includes('right');
    touch.jumpHeld = v.includes('jump');
  }

  /** A touch button: drawn now, hit-tested on the next touch. */
  private button(id: string, x: number, y: number, w: number, h: number, label: string, color: number, opts: Partial<Btn> = {}, held = false) {
    const g = this.top;
    g.fillStyle(held ? color : 0x141626, held ? 0.35 : 0.92).fillRoundedRect(x, y, w, h, 10);
    g.lineStyle(1.5, color, 0.85).strokeRoundedRect(x, y, w, h, 10);
    if (label) this.t(id, x + w / 2, y + h / 2, label, { size: Math.min(20, h * 0.42), color, ox: 0.5, oy: 0.5, depth: 82 });
    this.btns.push({ x, y, w, h, ...opts });
  }

  private bake(g: Phaser.GameObjects.Graphics, rt: Phaser.GameObjects.RenderTexture) {
    g.setVisible(true);
    rt.clear().draw(g, -rt.x, -rt.y);
    g.setVisible(false);
  }

  /** Immediate-mode text: created once per id, updated every frame. */
  private t(id: string, x: number, y: number, s: string, o: TextOpts = {}): Phaser.GameObjects.Text {
    let t = this.pool.get(id);
    if (!t) {
      t = text(this, 0, 0, s, o);
      this.pool.set(id, t);
    }
    if (t.text !== s) t.setText(s);
    t.setPosition(x, y).setOrigin(o.ox ?? 0, o.oy ?? 0).setVisible(true).setAlpha(o.alpha ?? 1);
    // setColor re-renders the text texture, so only when it actually changes
    if (o.color !== undefined && t.style.color !== hex(o.color)) t.setColor(hex(o.color));
    if (o.depth !== undefined && t.depth !== o.depth) t.setDepth(o.depth);
    if (t.scaleX !== 1) t.setScale(1);
    this.used.add(id);
    return t;
  }

  /** Static text: drawn once per layout, stays until the layout changes. */
  private st(id: string, x: number, y: number, str: string, o: TextOpts = {}): Phaser.GameObjects.Text {
    this.persist.add(id);
    return this.t(id, x, y, str, o);
  }

  /** Keycap with a label; returns its width. */
  private key(id: string, x: number, y: number, label: string, color: number = COLORS.text, h = 22): number {
    const t = this.staticPass ? this.st(id, 0, 0, label, { size: 11, mono: true, color, depth: 1 }) : this.t(id, 0, 0, label, { size: 11, mono: true, color, depth: 1 });
    const w = Math.max(h, t.width + 12);
    keycap(this.staticPass ? this.bg : this.g, x, y, w, h, color);
    t.setPosition(x + w / 2, y + h / 2).setOrigin(0.5);
    return w;
  }

  private cardsX(area: Area) {
    return area.x + (area.w - CARDS_W) / 2;
  }

  update(time: number) {
    const game = this.game_;
    if (!game || !game.runner) return;
    this.g.clear();
    this.over.clear();
    this.top.clear();
    this.btns = [];

    const W = CONFIG.GAME_W;
    const half = DERIVED.SPLIT_W;
    const runnerArea = game.localRole === 'devil' ? null : game.localRole === 'runner' ? { x: 0, w: W } : { x: 0, w: half };
    this.devilArea = game.localRole === 'runner' ? null : game.localRole === 'devil' ? { x: 0, w: W } : { x: half, w: half };

    const key = `${game.localRole}|${game.turnMode}|${game.levelIndex}`;
    if (key !== this.staticKey) {
      this.staticKey = key;
      this.staticPass = true;
      this.bg.clear();
      this.bgTop.clear();
      this.persist.clear();
      // HUD strip
      const b = this.bg;
      b.fillGradientStyle(0x0c0e19, 0x0c0e19, 0x07080f, 0x07080f, 1).fillRect(0, HUD_Y, W, HUD_H);
      b.lineStyle(1, COLORS.panelEdge, 1).lineBetween(0, HUD_Y, W, HUD_Y);
    }
    if (runnerArea && this.devilArea) this.g.fillStyle(0x05060b, 1).fillRect(half - 2, 0, 4, CONFIG.GAME_H);

    const runnerName = match.players[match.runnerOf(game.levelIndex)].name;
    const devilName = match.players[match.devilOf(game.levelIndex)].name;

    if (runnerArea) this.drawRunnerSide(game, runnerArea, time, runnerName);
    if (this.devilArea) this.drawDevilSide(game, this.devilArea, time, devilName);
    this.drawBadge(game, time);
    if (IS_TOUCH) this.button('pause', 12, 8, 38, 26, 'II', 0xb8bfdc, { tap: () => game.openMenu() });
    if (game.phase === 'intro') this.drawIntro(game, time);

    if (this.staticPass) {
      this.bake(this.bg, this.bgRT);
      this.bake(this.bgTop, this.bgTopRT);
    }
    this.staticPass = false;
    for (const [id, t] of this.pool) if (!this.used.has(id) && !this.persist.has(id)) t.setVisible(false);
    this.used.clear();
    this.debug.update(game);
  }

  // ------------------------------------------------------------------ badge
  private drawBadge(game: GameScene, time: number) {
    const W = CONFIG.GAME_W;
    const bw = 236;
    const bx = W / 2 - bw / 2;
    if (this.staticPass) {
      panel(this.bgTop, bx, -12, bw, 78, { radius: 14, fill: 0x0c0e19, alpha: 0.95 });
      const def = LEVELS[game.levelIndex];
      this.st('b-lvl', W / 2, 8, `LEVEL ${game.levelIndex + 1}/${LEVELS.length}  ·  ${def.name}`, { size: 11, color: COLORS.dim, ox: 0.5, spacing: 1, depth: 81 });
      drawSkull(this.bgTop, W / 2 - 92, 44, 18, COLORS.danger);
    }
    this.t('b-deaths', W / 2 - 78, 44, String(game.deaths), { size: 26, color: COLORS.danger, oy: 0.5, weight: '900', depth: 81 });
    const secs = Math.ceil(game.timeLeftMs / 1000);
    const warn = secs <= CONFIG.TIMER_WARN_S;
    const timer = this.t('b-time', W / 2 + 92, 44, `${secs}s`, {
      size: 30,
      color: warn ? COLORS.danger : COLORS.text,
      ox: 1,
      oy: 0.5,
      weight: '900',
      depth: 81,
      mono: true,
    });
    if (warn) timer.setScale(1 + 0.08 * Math.max(0, Math.sin(time / 80)));
    if (game.turnMode) {
      this.t('b-turn', W / 2 - 4, 44, `TURN ${Math.max(1, game.plan.turn)}`, { size: 11, color: COLORS.energy, ox: 0.5, oy: 0.5, spacing: 1, depth: 81 });
    }
  }

  /** Small role chip at the top-left of a view. */
  private viewChip(id: string, x: number, label: string, color: number) {
    const t = this.t(id, x + 24, 21, label, { size: 11, color: 0xe8ecff, oy: 0.5, spacing: 1, depth: 81 });
    const w = t.width + 36;
    this.top.fillStyle(0x0a0b14, 0.82).fillRoundedRect(x, 9, w, 24, 12);
    this.top.lineStyle(1, color, 0.6).strokeRoundedRect(x, 9, w, 24, 12);
    this.top.fillStyle(color, 1).fillCircle(x + 13, 21, 4);
    return w;
  }

  /** Pill banner centred on a view. */
  private viewPill(id: string, cx: number, y: number, label: string, color: number, size = 12) {
    const t = this.t(id, cx, y, label, { size, color, ox: 0.5, oy: 0.5, spacing: 1, depth: 81 });
    const w = t.width + 30;
    const h = size + 16;
    this.top.fillStyle(0x0a0b14, 0.88).fillRoundedRect(cx - w / 2, y - h / 2, w, h, h / 2);
    this.top.lineStyle(1.5, color, 0.8).strokeRoundedRect(cx - w / 2, y - h / 2, w, h, h / 2);
  }

  // ------------------------------------------------------------------ runner
  private drawRunnerSide(game: GameScene, a: Area, time: number, name: string) {
    const g = this.g;
    const cam = game.runnerCam;
    const vx = cam.x;
    const vw = cam.width;
    const ping = net.online ? `  ·  ${net.rtt.toFixed(0)}ms` : '';
    this.viewChip('r-chip', vx + CHIP_X0, `RUNNER  ·  ${name}${ping}`, COLORS.accent);

    // panel
    const px = a.x + 12;
    const py = HUD_Y + 10;
    const pw = a.w - 24;
    const ph = HUD_H - 20;
    if (this.staticPass) {
      const b = this.bg;
      panel(b, px, py, pw, ph, { radius: 12 });
      b.fillStyle(COLORS.accent, 1).fillRoundedRect(px, py, 4, ph, { tl: 12, bl: 12, tr: 0, br: 0 });
      pill(b, px + 16, py + 12, 74, 22, COLORS.accent);
      this.st('r-role', px + 53, py + 23, 'RUNNER', { size: 11, color: 0x05060b, ox: 0.5, oy: 0.5, spacing: 1 });
      this.st('r-name', px + 100, py + 23, name, { size: 13, color: COLORS.text, oy: 0.5 });
    }

    // status chips (right)
    let status = '';
    let statusColor: number = COLORS.desync;
    if (game.isFrozen) {
      status = 'KNOCKED  ·  NO CONTROL';
      statusColor = COLORS.danger;
    } else if (game.inDesync) status = `DESYNC  ·  CONTROLS LAG ${CONFIG.DESYNC_INPUT_LAG_MS}MS`;
    if (status) {
      const st = this.t('r-status', px + pw - 16, py + 23, status, { size: 11, color: statusColor, ox: 1, oy: 0.5, spacing: 1 });
      pill(g, st.x - st.width - 12, py + 12, st.width + 24, 22, statusColor, false);
    }

    if (game.turnMode) this.drawPlan(game, px, py, pw, time);
    else if (IS_TOUCH) this.drawTouchRun(px, py, pw);
    else if (this.staticPass) {
      const g = this.bg;
      // controls
      let x = px + 16;
      const ry = py + 48;
      x += this.key('r-kA', x, ry, 'A') + 5;
      x += this.key('r-kD', x, ry, 'D') + 8;
      this.st('r-run', x, ry + 11, 'run', { size: 12, color: 0xb8bfdc, oy: 0.5, weight: 'normal' });
      x += 48;
      x += this.key('r-kW', x, ry, 'W') + 5;
      x += this.key('r-kSp', x, ry, 'SPACE') + 8;
      this.st('r-jump', x, ry + 11, 'jump  ·  hold for higher', { size: 12, color: 0xb8bfdc, oy: 0.5, weight: 'normal' });
      // echo + desync legend
      const ly = py + 86;
      g.fillStyle(COLORS.runner, 1).fillRoundedRect(px + 18, ly, 10, 14, 3);
      g.lineStyle(1.5, COLORS.ghost, 0.8).strokeRoundedRect(px + 34, ly, 10, 14, 3);
      this.st('r-echo', px + 54, ly + 7, `pink echo = where the devil sees you (${(RUNTIME.devilDelayMs / 1000).toFixed(1)}s ago)`, {
        size: 12,
        color: COLORS.ghost,
        oy: 0.5,
        weight: 'normal',
      });
      g.fillStyle(COLORS.desync, 0.35).fillRoundedRect(px + 18, ly + 22, 26, 14, 3);
      g.lineStyle(1, COLORS.desync, 0.8).strokeRoundedRect(px + 18, ly + 22, 26, 14, 3);
      this.st('r-desync', px + 54, ly + 29, `purple zones lag your controls ${(CONFIG.DESYNC_INPUT_LAG_MS / 1000).toFixed(2)}s`, {
        size: 12,
        color: COLORS.desync,
        oy: 0.5,
        weight: 'normal',
      });
    }

    // ---- overlays on the runner view
    const o = this.over;
    const frozen = game.isFrozen;
    if (frozen) {
      o.lineStyle(6, 0xffffff, 0.55).strokeRect(vx + 3, 3, vw - 6, HUD_Y - 6);
      o.fillStyle(0xffffff, 0.05);
      for (let y = 0; y < HUD_Y; y += 4) o.fillRect(vx, y, vw, 1);
      this.viewPill('r-frozen', vx + vw / 2, 92, '▌▌  FRAME DROPPED', 0xffffff, 16);
    } else if (game.inDesync) {
      const j = Math.sin(time / 37) * 3;
      o.lineStyle(3, COLORS.desync, 0.55).strokeRect(vx + 4 + j, 4, vw - 8, HUD_Y - 8);
      o.lineStyle(2, COLORS.accent, 0.35).strokeRect(vx + 4 - j, 4, vw - 8, HUD_Y - 8);
      this.viewPill('r-ds', vx + vw / 2, 92, 'DESYNC  ·  YOUR CONTROLS LAG', COLORS.desync);
    }
    if (game.turnMode && game.phase === 'plan') {
      this.viewPill('r-plan', vx + vw / 2, 92, `PLAN YOUR NEXT ${CONFIG.PLAN_STEPS} STEPS`, COLORS.energy);
    }

    const cy = HUD_Y / 2;
    if (game.phase === 'clear' || game.phase === 'timeup') {
      const clear = game.phase === 'clear';
      o.fillStyle(0x05060b, 0.55).fillRoundedRect(vx + vw / 2 - 170, cy - 74, 340, 80, 16);
      this.t('r-banner', vx + vw / 2, cy - 34, clear ? 'MADE IT' : 'TIME UP', {
        size: 44,
        color: clear ? COLORS.door : COLORS.danger,
        ox: 0.5,
        oy: 0.5,
        weight: '900',
        spacing: 3,
        depth: 51,
      });
    }
    if (game.phase === 'dead') {
      const since = time - game.deathAt;
      const sniped = game.lastDeathByDevil;
      const d = this.t('r-death', vx + vw / 2, cy - 36, sniped ? 'SNIPED!' : game.lastDeathReason, {
        size: 56,
        color: sniped ? COLORS.devil : COLORS.danger,
        ox: 0.5,
        oy: 0.5,
        weight: '900',
        spacing: 2,
        depth: 51,
      });
      d.setScale(1 + 0.5 * Math.max(0, 1 - since / 180));
      this.t('r-death2', vx + vw / 2, cy + 8, sniped ? `the devil got you  ·  ${game.lastDeathReason.toLowerCase()}` : 'the level got you', {
        size: 15,
        color: sniped ? COLORS.devil : 0xc6cbe6,
        ox: 0.5,
        oy: 0.5,
        depth: 51,
      });
    }
  }

  /** Touchscreen runner: tilt meter (or ◀ ▶ buttons without tilt) and the jump hint. */
  private drawTouchRun(px: number, py: number, pw: number) {
    const g = this.g;
    const y = py + 44;
    if (tilt.inUse) {
      const mw = 260;
      const mx = px + 18;
      const a = tilt.axis();
      const lv = CONFIG.TILT_LEVELS[tilt.level];
      g.fillStyle(0x0b0d18, 1).fillRoundedRect(mx, y + 18, mw, 14, 7);
      const dead = (lv.dead / lv.full) * (mw / 2);
      g.fillStyle(0xffffff, 0.06).fillRect(mx + mw / 2 - dead, y + 18, dead * 2, 14);
      g.fillStyle(COLORS.accent, 0.35).fillRect(Math.min(mx + mw / 2, mx + mw / 2 + (a * mw) / 2), y + 20, Math.abs((a * mw) / 2), 10);
      g.fillStyle(COLORS.accent, 1).fillCircle(mx + mw / 2 + (a * (mw - 14)) / 2, y + 25, 8);
      this.t('tr-tilt', mx, y + 2, `TILT TO RUN  ·  ${tilt.levelName}`, { size: 11, color: COLORS.accent, spacing: 2 });
      this.t('tr-deg', mx + mw, y + 2, `${tilt.offset >= 0 ? '+' : ''}${tilt.offset.toFixed(0)}°`, { size: 11, color: COLORS.dim, ox: 1, mono: true });
      // up = jump: a little gauge that lights when the tilt-up is past the threshold
      const jx = mx + mw + 40;
      const up = Phaser.Math.Clamp(tilt.offsetY / CONFIG.TILT_JUMP_DEG, 0, 1);
      const jumpOn = touch.jumpHeld || up >= 1;
      g.fillStyle(0x0b0d18, 1).fillRoundedRect(jx, y + 4, 14, 44, 7);
      if (up > 0.2) g.fillStyle(jumpOn ? COLORS.good : COLORS.accent, jumpOn ? 1 : 0.5).fillRoundedRect(jx, y + 4 + 44 * (1 - up), 14, 44 * up, 7);
      this.t('tr-up', jx + 22, y + 26, 'UP\nJUMP', { size: 9, color: jumpOn ? COLORS.good : COLORS.dim, oy: 0.5, spacing: 1 });
    } else {
      this.button('tr-left', px + 18, y, 84, 64, '◀', COLORS.accent, { hold: 'left' }, touch.left);
      this.button('tr-right', px + 112, y, 84, 64, '▶', COLORS.accent, { hold: 'right' }, touch.right);
    }
    const hx = px + (tilt.inUse ? 390 : 220);
    this.t('tr-jump', hx, y + 14, tilt.inUse ? 'TAP OR TILT UP TO JUMP' : 'TAP ANYWHERE TO JUMP', { size: 15, color: COLORS.text, spacing: 1 });
    this.t('tr-jump2', hx, y + 38, 'hold for a higher jump  ·  II: controls & pause', { size: 12, color: COLORS.dim, weight: 'normal' });
    if (!tilt.inUse && pw > 700) {
      const why = tilt.mode === 'buttons' ? 'buttons chosen: switch to tilt in the pause menu' : tilt.status === 'insecure' ? 'tilt needs the https:// address' : 'tilt off: set it up in the lobby';
      this.t('tr-notilt', px + pw - 18, y + 26, why, {
        size: 11,
        color: COLORS.dim,
        ox: 1,
        weight: 'normal',
      });
    }
  }

  /** Turn mode: the plan strip, timer and keys. */
  private drawPlan(game: GameScene, px: number, py: number, pw: number, time: number) {
    const g = this.g;
    const plan = game.plan;
    const planning = game.phase === 'plan';
    const playing = game.phase === 'play';
    const sx = px + 16;
    const sy = py + 42;
    for (let i = 0; i < CONFIG.PLAN_STEPS; i++) {
      const x = sx + i * (SLOT + SLOT_GAP);
      const s = plan.steps[i];
      const current = playing && plan.index === i;
      const done = playing && plan.index > i;
      g.fillStyle(current ? 0x2a2210 : 0x0b0d18, 1).fillRoundedRect(x, sy, SLOT, SLOT, 9);
      if (s) {
        const c = current ? COLORS.energy : done ? COLORS.dim : COLORS.runner;
        g.lineStyle(current ? 2.5 : 1.5, c, current ? 1 : 0.8).strokeRoundedRect(x, sy, SLOT, SLOT, 9);
        drawStep(g, s, x + SLOT / 2, sy + SLOT / 2, SLOT * 0.8, c, done ? 0.5 : 1);
      } else {
        const next = planning && i === plan.steps.length;
        g.lineStyle(1.5, next ? COLORS.energy : COLORS.panelEdge, next ? 0.6 + 0.4 * Math.sin(time / 150) : 1).strokeRoundedRect(x, sy, SLOT, SLOT, 9);
        this.t(`p-n${i}`, x + SLOT / 2, sy + SLOT / 2, String(i + 1), { size: 13, color: 0x3d4366, ox: 0.5, oy: 0.5 });
      }
    }
    const stripW = CONFIG.PLAN_STEPS * (SLOT + SLOT_GAP) - SLOT_GAP;

    // timer / status line
    const ty = sy + SLOT + 10;
    let label = '';
    let frac = 0;
    let color: number = COLORS.energy;
    if (planning) {
      if (game.autoGoMs >= 0) {
        label = `PLAYING IN ${(game.autoGoMs / 1000).toFixed(1)}s  ·  BKSP to change`;
        frac = game.autoGoMs / CONFIG.PLAN_AUTO_GO_MS;
        color = COLORS.good;
      } else {
        label = `PLAN  ·  ${Math.ceil(game.planLeftMs / 1000)}s`;
        frac = game.planLeftMs / CONFIG.PLAN_TIME_MS;
      }
    } else if (playing) {
      label = `▶  PLAYING  ·  STEP ${Math.min(CONFIG.PLAN_STEPS, plan.index + 1)} / ${CONFIG.PLAN_STEPS}`;
      frac = (plan.index + 1) / CONFIG.PLAN_STEPS;
      color = COLORS.runner;
    }
    g.fillStyle(0x0b0d18, 1).fillRoundedRect(sx, ty, stripW, 6, 3);
    if (frac > 0) g.fillStyle(color, 1).fillRoundedRect(sx, ty, Math.max(6, stripW * Phaser.Math.Clamp(frac, 0, 1)), 6, 3);
    if (label) this.t('p-label', sx + stripW + 14, ty + 3, label, { size: 11, color, oy: 0.5, spacing: 1 });

    // legend (right of the strip); on a touchscreen, buttons
    const lx = sx + stripW + 18;
    if (IS_TOUCH) {
      if (!planning || game.localRole === 'devil') return;
      const steps: [Step, string][] = [
        ['L', '←'],
        ['R', '→'],
        ['J', '↑'],
        ['JL', '↖'],
        ['JR', '↗'],
        ['W', '‖'],
      ];
      const bw = 50;
      let x = lx;
      steps.forEach(([s, label]) => {
        this.button(`tb-${s}`, x, sy, bw, SLOT, label, COLORS.energy, { tap: () => game.planAction(s) });
        x += bw + 6;
      });
      this.button('tb-undo', x + 8, sy, 84, SLOT, 'UNDO', 0xb8bfdc, { tap: () => game.planAction('undo') });
      this.button('tb-go', x + 100, sy, 84, SLOT, 'GO ▶', COLORS.good, { tap: () => game.planAction('go') });
      return;
    }
    if (pw - (lx - px) < 250 || !this.staticPass) return;
    let x = lx;
    const row1 = sy + 2;
    const pairs: [string, Step][] = [
      ['A', 'L'],
      ['D', 'R'],
      ['W', 'J'],
      ['Q', 'JL'],
      ['E', 'JR'],
      ['S', 'W'],
    ];
    pairs.forEach(([k, s]) => {
      const w = this.key(`p-k${k}`, x, row1, k, COLORS.energy);
      drawStep(this.bg, s, x + w + 11, row1 + 11, 18, 0xb8bfdc);
      x += w + 28;
    });
    x = lx;
    const row2 = row1 + 30;
    x += this.key('p-kBk', x, row2, 'BKSP', COLORS.energy) + 6;
    this.st('p-undo', x, row2 + 11, 'undo', { size: 12, color: 0xb8bfdc, oy: 0.5, weight: 'normal' });
    x += 48;
    x += this.key('p-kEn', x, row2, 'ENTER', COLORS.energy) + 6;
    this.st('p-go', x, row2 + 11, 'play now', { size: 12, color: 0xb8bfdc, oy: 0.5, weight: 'normal' });
  }

  // ------------------------------------------------------------------- devil
  /** Network share of the devil's delay: latency (+ half a snapshot interval on the guest). */
  private netDelay(game: GameScene): number {
    if (!net.online) return 0;
    if (game.mirror) return net.latency + 500 / CONFIG.SNAPSHOT_HZ;
    return game.devil.totalDelay - RUNTIME.devilDelayMs;
  }

  private drawDevilSide(game: GameScene, a: Area, time: number, devilName: string) {
    const g = this.g;
    const devil = game.devil;
    const cam = game.devilCam;
    const vx = cam.x;
    const vw = cam.width;
    // In local split-screen the badge straddles the divider; keep the chip clear of it.
    const ping = net.online ? `  ·  ${net.rtt.toFixed(0)}ms` : '';
    this.viewChip('d-chip', vx === 0 ? CHIP_X0 : vx + 132, `DEVIL  ·  ${devilName}${ping}`, COLORS.devil);
    const blink = Math.floor(time / 500) % 2 === 0;
    const rec = this.t(
      'd-rec',
      vx + vw - 14,
      21,
      `REC  ·  ${(RUNTIME.devilDelayMs / 1000).toFixed(2)}s LATE` + (net.online ? ` +${this.netDelay(game).toFixed(0)}ms` : ''),
      { size: 11, color: COLORS.devil, ox: 1, oy: 0.5, spacing: 1, depth: 81 },
    );
    this.top.fillStyle(0x0a0b14, 0.82).fillRoundedRect(rec.x - rec.width - 30, 9, rec.width + 42, 24, 12);
    this.top.fillStyle(COLORS.danger, blink ? 1 : 0.25).fillCircle(rec.x - rec.width - 15, 21, 4);

    if (game.turnMode && game.phase === 'plan') {
      this.viewPill('d-plan', vx + vw / 2, 92, 'PLACE TRAPS  ·  THEY ARM WHEN THE TURN PLAYS', COLORS.energy);
    }

    // panel
    const px = a.x + 12;
    const py = HUD_Y + 10;
    const pw = a.w - 24;
    const ph = HUD_H - 20;
    this.devilPanelY = py;
    if (this.staticPass) {
      const b = this.bg;
      panel(b, px, py, pw, ph, { radius: 12 });
      b.fillStyle(COLORS.devil, 1).fillRoundedRect(px, py, 4, ph, { tl: 12, bl: 12, tr: 0, br: 0 });
      pill(b, px + 16, py + 12, 64, 22, COLORS.devil);
      this.st('d-role', px + 48, py + 23, 'DEVIL', { size: 11, color: 0x05060b, ox: 0.5, oy: 0.5, spacing: 1 });
      this.st('d-name', px + 90, py + 23, devilName, { size: 13, color: COLORS.text, oy: 0.5 });
    }

    // trap slots (right of header)
    const live = game.traps.liveCount;
    const slotsX = px + pw - 16;
    for (let k = 0; k < CONFIG.MAX_ACTIVE_TRAPS; k++) {
      const x = slotsX - (CONFIG.MAX_ACTIVE_TRAPS - 1 - k) * 14 - 5;
      if (k < live) g.fillStyle(COLORS.devil, 1).fillCircle(x, py + 23, 5);
      else g.lineStyle(1.5, COLORS.devil, 0.5).strokeCircle(x, py + 23, 5);
    }
    this.t('d-traps', slotsX - CONFIG.MAX_ACTIVE_TRAPS * 14 - 4, py + 23, 'TRAPS', { size: 10, color: COLORS.dim, ox: 1, oy: 0.5, spacing: 1 });

    // cards: frames, icons and costs are baked; per frame only the selection and the can't-afford dimming
    const x0 = this.cardsX(a);
    const cy0 = py + CARD_DY;
    TRAP_ORDER.forEach((type, i) => {
      const x = x0 + i * (CARD_W + CARD_GAP);
      const cfg = TRAPS[type];
      const color = COLORS.trap[type];
      const selected = devil.selected === type;
      const ok = devil.energy >= cfg.cost;
      if (this.staticPass) {
        const b = this.bg;
        b.fillStyle(0x141626, 1).fillRoundedRect(x, cy0, CARD_W, CARD_H, 9);
        b.lineStyle(1, COLORS.panelEdge, 1).strokeRoundedRect(x, cy0, CARD_W, CARD_H, 9);
        drawTrapIcon(b, type, x + CARD_W / 2, cy0 + 19, 24, color, 1);
        for (let k = 0; k < cfg.cost; k++) b.fillStyle(COLORS.energy, 1).fillCircle(x + CARD_W / 2 - (cfg.cost - 1) * 4.5 + k * 9, cy0 + 54, 2.8);
        b.fillStyle(0x0b0d18, 1).fillRoundedRect(x + 5, cy0 + 5, 15, 15, 4);
      }
      if (selected) {
        g.fillStyle(color, 0.14).fillRoundedRect(x, cy0, CARD_W, CARD_H, 9);
        g.lineStyle(2, color, 1).strokeRoundedRect(x, cy0, CARD_W, CARD_H, 9);
      }
      if (!ok) g.fillStyle(0x0c0e19, 0.62).fillRoundedRect(x + 1, cy0 + 1, CARD_W - 2, CARD_H - 2, 8);
      this.t(`d-cn${i}`, x + CARD_W / 2, cy0 + 37, cfg.name, { size: 10, color: selected ? color : 0xc6cbe6, ox: 0.5, alpha: ok ? 1 : 0.4, spacing: 1, depth: 1 });
      this.t(`d-ck${i}`, x + 12.5, cy0 + 12.5, String(i + 1), { size: 10, mono: true, color: selected ? color : COLORS.dim, ox: 0.5, oy: 0.5, depth: 1 });
    });

    // energy bar
    const ey = py + ph - 16;
    const ew = 190;
    const seg = ew / CONFIG.ENERGY_MAX;
    this.t('d-en', x0, ey + 3, 'ENERGY', { size: 10, color: COLORS.energy, oy: 0.5, spacing: 1 });
    const bx = x0 + 56;
    for (let k = 0; k < CONFIG.ENERGY_MAX; k++) {
      const fill = Phaser.Math.Clamp(devil.energy - k, 0, 1);
      g.fillStyle(0x2a2418, 1).fillRoundedRect(bx + k * seg + 1, ey, seg - 2, 7, 2);
      if (fill > 0) g.fillStyle(COLORS.energy, fill >= 1 ? 1 : 0.5).fillRoundedRect(bx + k * seg + 1, ey, Math.max(2, (seg - 2) * fill), 7, 2);
    }
    if (devil.cooldown > 0) {
      g.fillStyle(0xffffff, 0.6).fillRect(bx, ey + 9, ew * Math.min(1, devil.cooldown / CONFIG.PLACE_COOLDOWN_MS), 2);
    }
    this.t('d-env', bx + ew + 8, ey + 3, `${devil.energy.toFixed(1)}`, { size: 11, color: COLORS.energy, oy: 0.5, mono: true });
    const hint = IS_TOUCH ? 'tap a tile, tap again to place' : game.turnMode ? `+${CONFIG.TURN_ENERGY} energy each turn` : 'click to place  ·  wheel / 1-5 switch';
    this.t('d-hint', x0 + CARDS_W, ey + 3, hint, { size: 11, color: COLORS.dim, ox: 1, oy: 0.5, weight: 'normal' });
  }

  // ------------------------------------------------------------------ intro
  private drawIntro(game: GameScene, time: number) {
    const W = CONFIG.GAME_W;
    const o = this.top;
    const k = Phaser.Math.Clamp(game.introLeftMs / CONFIG.INTRO_MS, 0, 1);
    o.fillStyle(0x05060b, 0.62).fillRect(0, 0, W, CONFIG.GAME_H);
    const cw = 600;
    const ch = 230;
    const cx = W / 2 - cw / 2;
    const cy = 150;
    panel(o, cx, cy, cw, ch, { radius: 18, fill: 0x0c0e19, alpha: 0.98 });
    const def = LEVELS[game.levelIndex];
    const modeColor = game.turnMode ? COLORS.energy : COLORS.accent;
    o.fillStyle(modeColor, 1).fillRoundedRect(cx, cy, cw, 5, { tl: 18, tr: 18, bl: 0, br: 0 });
    this.t('i-lvl', W / 2, cy + 30, `LEVEL ${game.levelIndex + 1} OF ${LEVELS.length}  ·  ${game.turnMode ? 'TURN-BASED' : 'REAL-TIME'}`, {
      size: 12,
      color: modeColor,
      ox: 0.5,
      spacing: 3,
      depth: 81,
    });
    const name = this.t('i-name', W / 2, cy + 86, def.name, { size: 54, ox: 0.5, oy: 0.5, weight: '900', spacing: 4, depth: 81 });
    name.setScale(1 + 0.06 * Math.max(0, (k - 0.8) / 0.2));
    const runner = match.players[match.runnerOf(game.levelIndex)].name;
    const devil = match.players[match.devilOf(game.levelIndex)].name;
    let who = `${runner} RUNS   ·   ${devil} IS THE DEVIL`;
    if (game.localRole === 'runner') who = 'YOU RUN  ·  reach the door';
    if (game.localRole === 'devil') who = "YOU'RE THE DEVIL  ·  stop them";
    this.t('i-who', W / 2, cy + 140, who, { size: 16, color: 0xc6cbe6, ox: 0.5, spacing: 1, depth: 81 });
    o.fillStyle(0x1a1d30, 1).fillRoundedRect(cx + 60, cy + 188, cw - 120, 6, 3);
    o.fillStyle(modeColor, 1).fillRoundedRect(cx + 60, cy + 188, (cw - 120) * (1 - k), 6, 3);
    const blink = Math.floor(time / 300) % 2 === 0;
    this.t('i-ready', W / 2, cy + 172, 'GET READY', { size: 11, color: COLORS.dim, ox: 0.5, oy: 0.5, spacing: 4, depth: 81, alpha: blink ? 1 : 0.5 });
  }
}
