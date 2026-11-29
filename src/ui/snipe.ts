import Phaser from 'phaser';
import { FONT } from '../config';

const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');

/**
 * "Sniped" effect: a crosshair snaps shut on (x, y) with a label above it.
 * `hide` keeps it off the other player's camera.
 */
export function snipeFx(
  scene: Phaser.Scene,
  x: number,
  y: number,
  color: number,
  label: string,
  hide: (o: Phaser.GameObjects.GameObject) => void,
) {
  const g = scene.add.graphics().setDepth(45).setPosition(x, y);
  g.lineStyle(3, color, 1).strokeCircle(0, 0, 22);
  g.lineStyle(2, color, 1);
  g.lineBetween(-36, 0, -10, 0).lineBetween(10, 0, 36, 0).lineBetween(0, -36, 0, -10).lineBetween(0, 10, 0, 36);
  g.fillStyle(color, 1).fillCircle(0, 0, 2.5);
  g.setScale(2.8).setAlpha(0);
  const t = scene.add
    .text(x, y - 40, label, { fontFamily: FONT, fontSize: '18px', color: hex(color), fontStyle: 'bold', stroke: '#05060b', strokeThickness: 5 })
    .setOrigin(0.5, 1)
    .setDepth(46)
    .setAlpha(0);
  hide(g);
  hide(t);
  scene.tweens.add({ targets: g, scale: 1, alpha: 1, angle: 90, duration: 240, ease: 'Cubic.Out' });
  scene.tweens.add({ targets: t, alpha: 1, y: y - 50, duration: 240, ease: 'Cubic.Out' });
  scene.tweens.add({
    targets: [g, t],
    alpha: 0,
    delay: 1000,
    duration: 400,
    onComplete: () => {
      g.destroy();
      t.destroy();
    },
  });
}
