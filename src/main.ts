import Phaser from 'phaser';
import { CONFIG } from './config';
import { BootScene } from './scenes/BootScene';
import { GameScene } from './scenes/GameScene';
import { HudScene } from './scenes/HudScene';
import { ScoreScene } from './scenes/ScoreScene';
import { TitleScene } from './scenes/TitleScene';
import { OnlineScene } from './scenes/OnlineScene';
import { MenuScene, StoppedScene } from './scenes/MenuScene';
import { HowToScene } from './scenes/HowToScene';
import { match } from './systems/Match';
import { IS_TOUCH } from './systems/Tilt';
import { music } from './systems/Music';
import { registerServiceWorker } from './systems/Install';

const game = new Phaser.Game({
  type: Phaser.WEBGL,
  parent: 'game',
  width: CONFIG.GAME_W,
  height: CONFIG.GAME_H,
  backgroundColor: '#05060b',
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  // Keyboard is read via src/systems/Keys.ts (see note there).
  input: { keyboard: false },
  physics: {
    default: 'arcade',
    arcade: { gravity: { x: 0, y: CONFIG.GRAVITY }, fps: CONFIG.PHYSICS_FPS, debug: false },
  },
  scene: [BootScene, TitleScene, OnlineScene, GameScene, HudScene, ScoreScene, MenuScene, StoppedScene, HowToScene],
});

registerServiceWorker();

// Phones: on the first tap, go fullscreen and hold landscape where the browser allows it.
// Done from the DOM event itself: browsers only grant fullscreen inside a real user gesture.
if (IS_TOUCH && !matchMedia('(display-mode: fullscreen)').matches && !matchMedia('(display-mode: standalone)').matches) {
  const goFull = () => {
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    const done = () => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape').catch(() => {});
    try {
      if (el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).then(done).catch(() => {});
      else el.webkitRequestFullscreen?.();
    } catch {
      /* not supported (iPhone Safari): the page still fits the screen */
    }
  };
  document.addEventListener('pointerup', goFull, { once: true });
}

// Dev-only handles for debugging from the console / automated smoke tests.
if (import.meta.env.DEV) Object.assign(window, { __FRAMELOCK: game, __match: match, __music: music });
