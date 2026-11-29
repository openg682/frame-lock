import Phaser from 'phaser';
import { music } from '../systems/Music';
import { IS_TOUCH, tilt } from '../systems/Tilt';
import { CONFIG, COLORS } from '../config';
import { onKeyDown } from '../systems/Keys';
import { sfx } from '../systems/Sfx';
import { net } from '../net/Net';
import { canStopServers, stopServers } from '../systems/Shutdown';
import { Menu, panel, screenBackdrop, text } from '../ui/theme';

/**
 * In-game menu (ESC). Pauses a local game; online the match keeps running
 * underneath, since the other device is still playing.
 */
export class MenuScene extends Phaser.Scene {
  private busy = false;

  constructor() {
    super('Menu');
  }

  create() {
    this.busy = false;
    const W = CONFIG.GAME_W;
    const H = CONFIG.GAME_H;
    const cx = W / 2;
    const online = net.online;
    this.add.rectangle(0, 0, W, H, 0x05060b, 0.78).setOrigin(0).setInteractive(); // swallow clicks
    const g = this.add.graphics();
    const pw = 460;
    const ph = IS_TOUCH ? 486 : 382;
    const px = cx - pw / 2;
    const py = IS_TOUCH ? 110 : 170;
    panel(g, px, py, pw, ph, { radius: 18, fill: 0x0c0e19, alpha: 0.98 });
    g.fillStyle(COLORS.accent, 1).fillRoundedRect(px, py, pw, 5, { tl: 18, tr: 18, bl: 0, br: 0 });
    text(this, cx, py + 30, online ? 'MENU' : 'PAUSED', { size: 34, ox: 0.5, weight: '900', spacing: 4 });
    text(this, cx, py + 76, online ? 'the match keeps running on the other device' : 'the game is paused', {
      size: 12,
      color: COLORS.dim,
      ox: 0.5,
      weight: 'normal',
    });
    const note = text(this, cx, py + ph - 26, '', { size: 12, color: COLORS.dim, ox: 0.5, weight: 'normal' });

    let canStop = false;
    const resume = () => {
      if (this.busy) return;
      sfx.select();
      this.scene.resume('Game');
      this.scene.stop();
    };
    const menu: Menu = new Menu(this, px + 30, py + 104, pw - 60, [
      { label: 'RESUME', key: 'R', action: resume },
      {
        label: `CONTROLS: ${tilt.mode === 'tilt' ? 'TILT' : 'BUTTONS'}`,
        key: 'K',
        color: COLORS.accent,
        visible: () => IS_TOUCH,
        action: (): void => {
          tilt.setMode(tilt.mode === 'tilt' ? 'buttons' : 'tilt');
          if (tilt.mode === 'tilt' && tilt.status !== 'ready') tilt.enableOnNextTap(() => {});
          menu.setLabel('K', `CONTROLS: ${tilt.mode === 'tilt' ? 'TILT' : 'BUTTONS'}`);
        },
      },
      {
        label: `TILT SENSITIVITY: ${tilt.levelName}`,
        key: 'V',
        color: COLORS.accent,
        visible: () => IS_TOUCH,
        action: (): void => menu.setLabel('V', `TILT SENSITIVITY: ${tilt.cycleLevel()}`),
      },
      {
        label: `MUSIC: ${music.muted ? 'OFF' : 'ON'}`,
        key: 'M',
        color: 0xb8bfdc,
        action: (): void => menu.setLabel('M', `MUSIC: ${music.toggleMute() ? 'ON' : 'OFF'}`),
      },
      {
        label: 'QUIT TO TITLE',
        key: 'T',
        color: 0xb8bfdc,
        action: () => {
          if (this.busy) return;
          sfx.select();
          net.disconnect();
          this.scene.stop('Game');
          this.scene.start('Title');
        },
      },
      {
        label: 'STOP GAME & CLOSE SERVERS',
        key: 'Q',
        color: COLORS.danger,
        visible: () => canStop,
        action: () => {
          if (this.busy) return;
          this.busy = true;
          menu.setEnabled(false);
          note.setText('closing the servers…');
          net.disconnect();
          stopServers().then((ok) => {
            this.scene.stop('Game');
            this.scene.start('Stopped', { ok });
          });
        },
      },
    ], 52);
    canStopServers().then((ok) => {
      canStop = ok;
      if (this.scene.isActive()) menu.layout();
    });

    const off = onKeyDown((e) => {
      if (e.code === 'Escape') resume();
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, off);
  }
}

/** Shown once the servers have been asked to close. */
export class StoppedScene extends Phaser.Scene {
  constructor() {
    super('Stopped');
  }

  create(data: { ok?: boolean }) {
    const W = CONFIG.GAME_W;
    const H = CONFIG.GAME_H;
    const cx = W / 2;
    this.cameras.main.setBackgroundColor(COLORS.screenBg);
    screenBackdrop(this, W, H);
    if (data.ok) {
      text(this, cx, 290, 'GAME STOPPED', { size: 56, ox: 0.5, weight: '900', spacing: 4 });
      text(this, cx, 368, 'The servers are closed. You can close this tab.', { size: 17, color: COLORS.dim, ox: 0.5, weight: 'normal' });
    } else {
      text(this, cx, 280, "COULDN'T CLOSE THE SERVERS", { size: 38, color: COLORS.danger, ox: 0.5, weight: '900', spacing: 2 });
      text(this, cx, 350, 'This only works on the computer running them.\nStop them from the terminal instead (Ctrl+C).', {
        size: 17,
        color: COLORS.dim,
        ox: 0.5,
        align: 'center',
        weight: 'normal',
      });
    }
    music.stop();
    // nothing left to animate: stop the game loop once this frame is drawn
    this.time.delayedCall(150, () => this.game.loop.sleep());
  }
}
