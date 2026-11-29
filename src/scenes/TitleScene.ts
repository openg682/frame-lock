import Phaser from 'phaser';
import { music } from '../systems/Music';
import { CONFIG, COLORS } from '../config';
import { match, type GameMode } from '../systems/Match';
import { LEVELS } from '../levels';
import { onKeyDown } from '../systems/Keys';
import { sfx } from '../systems/Sfx';
import { net } from '../net/Net';
import { canStopServers, stopServers } from '../systems/Shutdown';
import { DISPLAY_FONT, Menu, filmEdges, panel, screenBackdrop, text, hex } from '../ui/theme';
import { IS_TOUCH } from '../systems/Tilt';
import { install } from '../systems/Install';

/**
 * Local split-screen defeats the point (the devil could just look at the
 * runner's half), so it's hidden: dev builds only, with ?local in the URL.
 */
const SHOW_LOCAL = import.meta.env.DEV && new URLSearchParams(location.search).has('local');

/** What each menu entry means, shown on the card beside the menu (by shortcut key). */
const ABOUT: Record<string, { title: string; color: number; lines: string[] }> = {
  O: {
    title: 'PLAY ONLINE',
    color: COLORS.good,
    lines: [
      'Two devices: phones, tablets or computers.',
      'Each player sees only their own role.',
      `The devil watches the runner ${(CONFIG.DEVIL_DELAY_MS / 1000).toFixed(1)}s late.`,
      'The host picks real-time or turn-based.',
    ],
  },
  '1': {
    title: 'REAL-TIME (dev)',
    color: COLORS.accent,
    lines: ['Local split-screen, for testing only.'],
  },
  '2': {
    title: 'TURN-BASED (dev)',
    color: COLORS.energy,
    lines: ['Local split-screen, for testing only.'],
  },
  H: {
    title: 'HOW TO PLAY',
    color: 0xb8bfdc,
    lines: ['Controls for both roles, every trap,', 'the turn-based keys and scoring.'],
  },
  M: {
    title: 'MUSIC',
    color: 0xb8bfdc,
    lines: [
      'Original synth themes, made in code.',
      'They go out of sync with you: purple',
      'zones drag the beat, and the devil',
      "hears the runner's drums half a second late.",
    ],
  },
  I: {
    title: 'INSTALL AS AN APP',
    color: COLORS.accent,
    lines: [
      'Adds FRAME LOCK to your home screen.',
      'It opens fullscreen with no address bar,',
      'which is much better for landscape',
      'play on a phone.',
    ],
  },
  Q: {
    title: 'STOP',
    color: COLORS.danger,
    lines: ['Closes the game and both servers', '(the dev server and the online relay).'],
  },
};

/** Title: logo, a runner hopping with its delayed ghost behind it, and the mode menu. */
export class TitleScene extends Phaser.Scene {
  private runner!: Phaser.GameObjects.Image;
  private ghost!: Phaser.GameObjects.Image;
  private history: { t: number; x: number; y: number }[] = [];
  private logo: Phaser.GameObjects.Text[] = [];
  private menu!: Menu;
  private aboutG!: Phaser.GameObjects.Graphics;
  private aboutTitle!: Phaser.GameObjects.Text;
  private aboutBody!: Phaser.GameObjects.Text;
  private shownAbout = '';
  private canStop = false;
  private busy = false;

  constructor() {
    super('Title');
  }

  create() {
    music.play('title');
    const W = CONFIG.GAME_W;
    const H = CONFIG.GAME_H;
    const cx = W / 2;
    this.busy = false;
    this.shownAbout = '';
    this.canStop = false;
    this.cameras.main.setBackgroundColor(COLORS.screenBg).fadeIn(300);
    screenBackdrop(this, W, H);
    filmEdges(this.add.graphics(), W, H);

    // logo with an out-of-sync colour split
    const logoStyle = { fontFamily: DISPLAY_FONT, fontSize: '104px', fontStyle: '900', color: '#ffffff' };
    this.logo = [
      this.add.text(cx, 48, 'FRAME LOCK', { ...logoStyle, color: hex(COLORS.devil) }).setOrigin(0.5, 0).setAlpha(0.75),
      this.add.text(cx, 48, 'FRAME LOCK', { ...logoStyle, color: hex(COLORS.accent) }).setOrigin(0.5, 0).setAlpha(0.75),
      this.add.text(cx, 48, 'FRAME LOCK', logoStyle).setOrigin(0.5, 0),
    ];
    this.logo.forEach((t) => t.setLetterSpacing(4));
    text(this, cx, 172, 'ONE PLAYER RUNS  ·  ONE PLAYS THE DEVIL  ·  NOBODY IS IN SYNC', { size: 14, color: COLORS.dim, ox: 0.5, spacing: 3 });

    // demo strip
    const g = this.add.graphics();
    g.fillStyle(COLORS.tile).fillRoundedRect(300, 262, W - 600, 6, 3);
    g.fillStyle(COLORS.tileEdge).fillRoundedRect(300, 262, W - 600, 2, 1);
    this.ghost = this.add.image(0, 0, 'ghost');
    this.runner = this.add.image(0, 0, 'runner');
    text(this, cx, 278, `the devil watches the runner ${(CONFIG.DEVIL_DELAY_MS / 1000).toFixed(1)} seconds late`, {
      size: 12,
      color: COLORS.devil,
      ox: 0.5,
      spacing: 1,
    });

    // menu
    const start = (mode: GameMode) => {
      if (this.busy) return;
      this.busy = true;
      sfx.unlock();
      sfx.lock();
      net.disconnect();
      match.reset();
      match.mode = mode;
      this.cameras.main.fadeOut(200);
      this.time.delayedCall(200, () => this.scene.start('Game'));
    };
    this.menu = new Menu(this, 220, 330, 440, [
      {
        label: 'PLAY ONLINE',
        sub: 'two devices on the same Wi-Fi  ·  real-time or turn-based',
        key: 'O',
        color: COLORS.good,
        action: () => {
          if (this.busy) return;
          this.scene.start('Online');
        },
      },
      { label: 'LOCAL  ·  REAL-TIME (dev)', key: '1', visible: () => SHOW_LOCAL, action: () => start('realtime') },
      { label: 'LOCAL  ·  TURN-BASED (dev)', key: '2', color: COLORS.energy, visible: () => SHOW_LOCAL, action: () => start('turns') },
      { label: 'HOW TO PLAY', key: 'H', color: 0xb8bfdc, action: () => this.scene.start('HowTo') },
      {
        label: `MUSIC: ${music.muted ? 'OFF' : 'ON'}`,
        key: 'M',
        color: 0xb8bfdc,
        action: (): void => this.menu.setLabel('M', `MUSIC: ${music.toggleMute() ? 'ON' : 'OFF'}`),
      },
      {
        label: 'INSTALL AS AN APP',
        sub: 'fullscreen on your phone, no address bar',
        key: 'I',
        color: COLORS.accent,
        visible: () => install.available,
        action: () => this.installApp(),
      },
      {
        label: 'STOP GAME & CLOSE SERVERS',
        key: 'Q',
        color: COLORS.danger,
        visible: () => this.canStop,
        action: () => this.stop(),
      },
    ], 58);

    // about card
    this.aboutG = this.add.graphics();
    this.aboutTitle = text(this, 724, 352, '', { size: 13, spacing: 3 });
    this.aboutBody = text(this, 724, 382, '', { size: 15, color: 0xc6cbe6, weight: 'normal' }).setLineSpacing(8);

    text(this, cx, H - 52, `${LEVELS.length} LEVELS  ·  SWAP ROLES EVERY LEVEL  ·  MOST POINTS WINS`, { size: 12, color: COLORS.dim, ox: 0.5, spacing: 2 });
    text(this, cx, H - 34, IS_TOUCH ? 'tap to choose' : 'arrows / mouse to choose  ·  ENTER to start  ·  F1 debug overlay  ·  ESC in game for the menu', {
      size: 11,
      color: 0x3d4366,
      ox: 0.5,
      weight: 'normal',
    });

    canStopServers().then((ok) => {
      if (!this.scene.isActive()) return;
      this.canStop = ok;
      this.menu.layout();
    });
    const off = onKeyDown(() => sfx.unlock());
    const offInstall = install.onChange(() => this.scene.isActive() && this.menu.layout());
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      off();
      offInstall();
    });
    this.history = [];
  }

  private stop() {
    if (this.busy) return;
    this.busy = true;
    this.menu.setEnabled(false);
    this.aboutBody.setText('closing the servers…');
    net.disconnect();
    stopServers().then((ok) => this.scene.start('Stopped', { ok }));
  }

  /** Chrome/Android: the browser's install dialog. iPhone/iPad: the Add to Home Screen steps. */
  private installApp() {
    if (install.canPrompt) {
      install.prompt().then(() => this.scene.isActive() && this.menu.layout());
      return;
    }
    this.menu.setEnabled(false);
    const W = CONFIG.GAME_W;
    const H = CONFIG.GAME_H;
    const layer: Phaser.GameObjects.GameObject[] = [];
    const dim = this.add.rectangle(0, 0, W, H, 0x05060b, 0.85).setOrigin(0).setInteractive();
    const g = this.add.graphics();
    panel(g, W / 2 - 330, 150, 660, 400, { radius: 18, fill: 0x0c0e19, alpha: 0.98 });
    g.fillStyle(COLORS.accent, 1).fillRoundedRect(W / 2 - 330, 150, 660, 5, { tl: 18, tr: 18, bl: 0, br: 0 });
    layer.push(
      dim,
      g,
      text(this, W / 2, 196, 'ADD FRAME LOCK TO YOUR HOME SCREEN', { size: 20, ox: 0.5, weight: '900', spacing: 2 }),
      text(
        this,
        W / 2 - 280,
        252,
        '1.   Tap the Share button  ( □↑ )  in Safari’s toolbar\n\n' +
          '2.   Scroll down and tap  “Add to Home Screen”\n\n' +
          '3.   Tap  “Add”, then open FRAME LOCK from your home screen\n\n' +
          '4.   Turn your phone sideways and play fullscreen',
        { size: 17, color: 0xc6cbe6, weight: 'normal' },
      ),
      text(this, W / 2, 516, 'TAP ANYWHERE TO CLOSE', { size: 12, color: COLORS.dim, ox: 0.5, spacing: 3 }),
    );
    this.time.delayedCall(250, () =>
      dim.once('pointerdown', () => {
        layer.forEach((o) => o.destroy());
        this.menu.setEnabled(true);
      }),
    );
  }

  private drawAbout(key: string) {
    const a = ABOUT[key] ?? ABOUT.O;
    const g = this.aboutG.clear();
    panel(g, 700, 334, 360, 220, { radius: 14 });
    g.fillStyle(a.color, 1).fillRoundedRect(700, 334, 6, 220, { tl: 14, bl: 14, tr: 0, br: 0 });
    this.aboutTitle.setText(a.title).setColor(hex(a.color));
    this.aboutBody.setText(a.lines.join('\n'));
  }

  update(time: number) {
    const key = this.menu.current?.key ?? 'O';
    if (key !== this.shownAbout) {
      this.shownAbout = key;
      this.drawAbout(key);
    }

    // runner hops in steps; ghost replays the same motion DEVIL_DELAY_MS later
    const period = 6000;
    const p = (time % period) / period;
    const x = 320 + p * (CONFIG.GAME_W - 640);
    const hopPhase = (time / 900) % 1;
    const hop = hopPhase < 0.55 ? Math.sin((hopPhase / 0.55) * Math.PI) * 50 : 0;
    const y = 262 - CONFIG.RUNNER_H / 2 - hop;
    this.runner.setPosition(x, y);
    this.history.push({ t: time, x, y });
    const target = time - CONFIG.DEVIL_DELAY_MS;
    while (this.history.length > 2 && this.history[1].t <= target) this.history.shift();
    const h = this.history[0];
    this.ghost.setPosition(h.x, h.y).setVisible(h.t <= target);

    const jitter = Math.sin(time / 90) > 0.93 ? 7 : 2.5;
    this.logo[0].setX(CONFIG.GAME_W / 2 - jitter);
    this.logo[1].setX(CONFIG.GAME_W / 2 + jitter);
  }
}
