import Phaser from 'phaser';
import { COLORS, FONT } from '../config';
import { onKeyDown } from '../systems/Keys';
import { sfx } from '../systems/Sfx';

/** Headline font (system fonts only: no external assets). */
export const DISPLAY_FONT = '"Avenir Next", "Futura", "Segoe UI", "Helvetica Neue", Arial, sans-serif';
export const MONO_FONT = FONT;

export const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');

export interface TextOpts {
  size?: number;
  color?: number;
  mono?: boolean;
  weight?: string;
  align?: 'left' | 'center' | 'right';
  ox?: number;
  oy?: number;
  alpha?: number;
  spacing?: number;
  depth?: number;
}

export function text(scene: Phaser.Scene, x: number, y: number, s: string, o: TextOpts = {}): Phaser.GameObjects.Text {
  const t = scene.add.text(x, y, s, {
    fontFamily: o.mono ? MONO_FONT : DISPLAY_FONT,
    fontSize: `${o.size ?? 16}px`,
    color: hex(o.color ?? COLORS.text),
    fontStyle: o.weight ?? 'bold',
    align: o.align ?? 'left',
  });
  t.setOrigin(o.ox ?? 0, o.oy ?? 0);
  if (o.spacing) t.setLetterSpacing(o.spacing);
  if (o.alpha !== undefined) t.setAlpha(o.alpha);
  if (o.depth !== undefined) t.setDepth(o.depth);
  return t;
}

export interface PanelOpts {
  fill?: number;
  alpha?: number;
  stroke?: number;
  strokeAlpha?: number;
  lineWidth?: number;
  radius?: number;
}

/** Rounded card with a soft top highlight. */
export function panel(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, o: PanelOpts = {}) {
  const r = o.radius ?? 10;
  g.fillStyle(o.fill ?? COLORS.panel, o.alpha ?? 0.94).fillRoundedRect(x, y, w, h, r);
  g.fillStyle(0xffffff, 0.025).fillRoundedRect(x, y, w, Math.min(h, 24), { tl: r, tr: r, bl: 0, br: 0 });
  if (o.stroke !== -1) g.lineStyle(o.lineWidth ?? 1, o.stroke ?? COLORS.panelEdge, o.strokeAlpha ?? 1).strokeRoundedRect(x, y, w, h, r);
}

/** A pill-shaped tag; returns its width. Label text is drawn by the caller. */
export function pill(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, color: number, filled = true, alpha = 1) {
  if (filled) g.fillStyle(color, alpha).fillRoundedRect(x, y, w, h, h / 2);
  else g.lineStyle(1.5, color, alpha).strokeRoundedRect(x, y, w, h, h / 2);
}

/** Keyboard key shape. */
export function keycap(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, color: number = COLORS.text, alpha = 1) {
  g.fillStyle(0x05060b, alpha).fillRoundedRect(x, y + 2, w, h, 5);
  g.fillStyle(0x1c2034, alpha).fillRoundedRect(x, y, w, h, 5);
  g.lineStyle(1, color, 0.45 * alpha).strokeRoundedRect(x, y, w, h, 5);
}

/** A keycap with its label as a Text object (static UI). */
export function keyLabel(scene: Phaser.Scene, g: Phaser.GameObjects.Graphics, x: number, y: number, label: string, o: { color?: number; h?: number; size?: number } = {}) {
  const h = o.h ?? 22;
  const t = text(scene, 0, 0, label, { size: o.size ?? 12, mono: true, color: o.color ?? COLORS.text });
  const w = Math.max(h, t.width + 12);
  keycap(g, x, y, w, h, o.color);
  t.setPosition(x + w / 2, y + h / 2).setOrigin(0.5);
  return { w, t };
}

/** Film-strip edge used on menu screens. */
export function filmEdges(g: Phaser.GameObjects.Graphics, w: number, h: number) {
  g.fillStyle(0x0d0f1a).fillRect(0, 0, w, 20).fillRect(0, h - 20, w, 20);
  g.fillStyle(COLORS.screenBg);
  for (let x = 10; x < w; x += 28) {
    g.fillRoundedRect(x, 5, 14, 10, 2);
    g.fillRoundedRect(x, h - 15, 14, 10, 2);
  }
}

/** Soft backdrop for menu screens: gradient, faint grid, scanline glow. */
export function screenBackdrop(scene: Phaser.Scene, w: number, h: number) {
  const g = scene.add.graphics().setDepth(-100);
  g.fillGradientStyle(0x0b0d1a, 0x0b0d1a, 0x05060b, 0x05060b, 1).fillRect(0, 0, w, h);
  g.lineStyle(1, 0x151a30, 0.6);
  for (let x = 0; x <= w; x += 32) g.lineBetween(x, 0, x, h);
  for (let y = 0; y <= h; y += 32) g.lineBetween(0, y, w, y);
  softGlow(g, w * 0.3, h * 0.35, w * 0.7, h * 0.6, COLORS.accent, 0.04);
  softGlow(g, w * 0.72, h * 0.6, w * 0.6, h * 0.55, COLORS.devil, 0.035);
  return g;
}

/** A glow that fades out to its edge (stacked ellipses, so no hard rim). */
export function softGlow(g: Phaser.GameObjects.Graphics, x: number, y: number, w: number, h: number, color: number, alpha: number) {
  const layers = 10;
  for (let i = 0; i < layers; i++) {
    const k = 1 - i / layers;
    g.fillStyle(color, alpha / layers).fillEllipse(x, y, w * k, h * k);
  }
}

export interface MenuItem {
  label: string;
  sub?: string;
  key?: string;
  color?: number;
  visible?: () => boolean;
  action: () => void;
}

/**
 * Vertical menu: ↑/↓ (or W/S) and Enter, mouse hover and click, plus each
 * item's shortcut key.
 */
export class Menu {
  index = 0;
  private g: Phaser.GameObjects.Graphics;
  private rows: { item: MenuItem; label: Phaser.GameObjects.Text; sub?: Phaser.GameObjects.Text; key?: Phaser.GameObjects.Text; y: number }[] = [];
  private zone: Phaser.GameObjects.Zone;
  private enabled = true;

  constructor(
    scene: Phaser.Scene,
    private x: number,
    private y: number,
    private w: number,
    items: MenuItem[],
    private rowH = 54,
  ) {
    this.g = scene.add.graphics();
    items.forEach((item, i) => {
      const ry = y + i * rowH;
      const label = text(scene, x + 54, ry + (item.sub ? 9 : rowH / 2), item.label, { size: 20, oy: item.sub ? 0 : 0.5, spacing: 1 });
      const sub = item.sub ? text(scene, x + 54, ry + 33, item.sub, { size: 12, color: COLORS.dim, weight: 'normal' }) : undefined;
      const key = item.key ? text(scene, x + 26, ry + rowH / 2, item.key, { size: 12, mono: true, ox: 0.5, oy: 0.5, color: COLORS.dim }) : undefined;
      this.rows.push({ item, label, sub, key, y: ry });
    });
    this.zone = scene.add.zone(x, y, w, items.length * rowH).setOrigin(0).setInteractive({ useHandCursor: true });
    this.zone.on('pointermove', (p: Phaser.Input.Pointer) => this.hoverAt(p.y));
    this.zone.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.hoverAt(p.y);
      this.activate();
    });
    const off = onKeyDown((e) => {
      if (!this.enabled) return;
      if (e.code === 'ArrowDown' || e.code === 'KeyS') this.move(1);
      else if (e.code === 'ArrowUp' || e.code === 'KeyW') this.move(-1);
      else if (e.code === 'Enter' || e.code === 'Space') this.activate();
      else {
        const hit = this.visibleRows().find((r) => r.item.key && e.code === `Key${r.item.key}`) ?? this.visibleRows().find((r) => r.item.key && e.code === `Digit${r.item.key}`);
        if (hit) {
          this.index = this.visibleRows().indexOf(hit);
          this.activate();
        }
      }
    });
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, off);
    this.layout();
  }

  setEnabled(on: boolean) {
    this.enabled = on;
  }

  /** The highlighted item. */
  get current(): MenuItem | undefined {
    return this.visibleRows()[this.index]?.item;
  }

  /** Change an item's label (found by its shortcut key). */
  setLabel(key: string, label: string) {
    const r = this.rows.find((r) => r.item.key === key);
    if (r) {
      r.item.label = label;
      r.label.setText(label);
    }
  }

  private visibleRows() {
    return this.rows.filter((r) => r.item.visible?.() ?? true);
  }

  /** Re-place rows (call after an item's visibility changes). */
  layout() {
    const vis = this.visibleRows();
    this.rows.forEach((r) => {
      const on = vis.includes(r);
      r.label.setVisible(on);
      r.sub?.setVisible(on);
      r.key?.setVisible(on);
    });
    vis.forEach((r, i) => {
      const ry = this.y + i * this.rowH;
      r.y = ry;
      r.label.setY(ry + (r.item.sub ? 9 : this.rowH / 2));
      r.sub?.setY(ry + 33);
      r.key?.setY(ry + this.rowH / 2);
    });
    this.zone.setSize(this.w, vis.length * this.rowH);
    this.index = Math.min(this.index, vis.length - 1);
    this.draw();
  }

  private hoverAt(py: number) {
    const i = Math.floor((py - this.y) / this.rowH);
    if (i >= 0 && i < this.visibleRows().length && i !== this.index) {
      this.index = i;
      sfx.select();
      this.draw();
    }
  }

  private move(d: number) {
    const n = this.visibleRows().length;
    this.index = (this.index + d + n) % n;
    sfx.select();
    this.draw();
  }

  private activate() {
    const r = this.visibleRows()[this.index];
    if (!r || !this.enabled) return;
    sfx.unlock();
    r.item.action();
  }

  draw() {
    const g = this.g.clear();
    this.visibleRows().forEach((r, i) => {
      const sel = i === this.index;
      const c = r.item.color ?? COLORS.accent;
      if (sel) {
        g.fillStyle(c, 0.1).fillRoundedRect(this.x, r.y + 3, this.w, this.rowH - 6, 10);
        g.lineStyle(1.5, c, 0.8).strokeRoundedRect(this.x, r.y + 3, this.w, this.rowH - 6, 10);
        g.fillStyle(c, 1).fillRoundedRect(this.x + 8, r.y + this.rowH / 2 - 10, 4, 20, 2);
      }
      if (r.key) keycap(g, this.x + 15, r.y + this.rowH / 2 - 11, 22, 22, sel ? c : COLORS.dim, sel ? 1 : 0.7);
      r.label.setColor(hex(sel ? 0xffffff : 0xb8bfdc));
      r.key?.setColor(hex(sel ? c : COLORS.dim)).setDepth(1);
    });
  }
}
