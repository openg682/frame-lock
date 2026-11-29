import Phaser from 'phaser';

/** Arrow from its centre, pointing at `angle`. */
export function drawArrow(
  g: Phaser.GameObjects.Graphics,
  cx: number,
  cy: number,
  angle: number,
  len: number,
  color: number,
  alpha = 1,
  thickness = Math.max(2, len * 0.14),
) {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const half = len / 2;
  const head = len * 0.38;
  const tipX = cx + dx * half;
  const tipY = cy + dy * half;
  const baseX = cx - dx * half;
  const baseY = cy - dy * half;
  g.lineStyle(thickness, color, alpha);
  g.lineBetween(baseX, baseY, tipX - dx * head * 0.6, tipY - dy * head * 0.6);
  // perpendicular
  const px = -dy;
  const py = dx;
  g.fillStyle(color, alpha);
  g.fillTriangle(
    tipX,
    tipY,
    tipX - dx * head + px * head * 0.55,
    tipY - dy * head + py * head * 0.55,
    tipX - dx * head - px * head * 0.55,
    tipY - dy * head - py * head * 0.55,
  );
}
