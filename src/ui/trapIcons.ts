import Phaser from 'phaser';
import type { TrapType } from '../config';
import { drawArrow } from './icons';

/** Small schematic icon for a trap type, centred at (cx, cy). */
export function drawTrapIcon(
  g: Phaser.GameObjects.Graphics,
  type: TrapType,
  cx: number,
  cy: number,
  size: number,
  color: number,
  alpha = 1,
  dir = 1,
) {
  const s = size;
  g.fillStyle(color, alpha);
  g.lineStyle(Math.max(2, s * 0.07), color, alpha);
  switch (type) {
    case 'spike': {
      const w = s * 0.8;
      const x0 = cx - w / 2;
      const base = cy + s * 0.3;
      for (let i = 0; i < 3; i++) {
        const x = x0 + (i * w) / 3;
        g.fillTriangle(x, base, x + w / 6, cy - s * 0.3, x + w / 3, base);
      }
      break;
    }
    case 'crumble': {
      const h = s * 0.5;
      g.strokeRect(cx - h, cy - h * 0.5, h * 2, h);
      g.lineBetween(cx - h * 0.2, cy - h * 0.5, cx + h * 0.1, cy);
      g.lineBetween(cx + h * 0.1, cy, cx - h * 0.3, cy + h * 0.5);
      g.fillRect(cx - h * 0.8, cy + h * 0.7, s * 0.1, s * 0.1);
      g.fillRect(cx + h * 0.5, cy + h * 0.85, s * 0.08, s * 0.08);
      break;
    }
    case 'block': {
      const h = s * 0.32;
      g.strokeRect(cx - h, cy - s * 0.42, h * 2, h * 2);
      drawArrow(g, cx, cy + s * 0.22, Math.PI / 2, s * 0.36, color, alpha);
      break;
    }
    case 'double': {
      const h = s * 0.2;
      g.strokeRect(cx - h * 2.2, cy - s * 0.42, h * 2, h * 2);
      g.strokeRect(cx + h * 0.2, cy - s * 0.42, h * 2, h * 2);
      drawArrow(g, cx, cy + s * 0.22, Math.PI / 2, s * 0.36, color, alpha);
      break;
    }
    case 'spring': {
      const w = s * 0.5;
      const top = cy - s * 0.1;
      const pts: number[] = [];
      for (let i = 0; i <= 4; i++) pts.push(cx - w / 2 + (i * w) / 4, top + (i % 2 ? s * 0.12 : -s * 0.12));
      g.beginPath();
      g.moveTo(pts[0], pts[1]);
      for (let i = 2; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]);
      g.strokePath();
      g.fillRect(cx - w / 2, cy + s * 0.2, w, s * 0.08);
      drawArrow(g, cx + dir * s * 0.1, cy - s * 0.36, dir > 0 ? 0 : Math.PI, s * 0.4, color, alpha);
      break;
    }
  }
}
