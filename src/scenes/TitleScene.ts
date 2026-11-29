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

/**
 * Local split-screen defeats the point (the devil could just look at the
 * runner's half), so it's hidden: dev builds only, with ?local in the URL.
 */
const SHOW_LOCAL = import.meta.env.DEV && new URLSearchParams(location.search).has('local');

/** What each menu entry means, shown on the card beside the menu. */
const ABOUT: { title: string; color: number; lines: string[] }[] = [
  {
    title: 'PLAY ONLINE',
    color: COLORS.good,
    lines: [
      'Two devices on the same Wi-Fi: phones,',
      'tablets or computers. Each player sees',
      'only their own role. The devil watches',
      `the runner ${(CONFIG.DEVIL_DELAY_MS / 1000).toFixed(1)}s late. Host picks the mode.`,
    ],
  },
  {
    title: 'REAL-TIME',
    color: COLORS.accent,
    lines: [
      'One keyboard, one mouse, one screen.',
      'The runner races to the door.',
      `The devil places traps, but sees the runner ${(CONFIG.DEVIL_DELAY_MS / 1000).toFixed(1)}s late.`,
      'Swap seats after every level.',
    ],
  },
  {
    title: 'TURN-BASED',
    color: COLORS.energy,
    lines: [
      `The runner plans ${CONFIG.PLAN_STEPS} steps at a time.`,
      'Meanwhile the devil lays traps,',
      'guessing where those steps will land.',
      'Then the turn plays out. No reflexes needed.',
    ],
  },
  {
    title: 'HOW TO PLAY',
    color: 0xb8bfdc,
    lines: ['Controls for both roles, every trap,', 'the turn-based keys and scoring.'],
  },
  {
    title: 'STOP',
    color: COLORS.danger,
    lines: ['Closes the game and both servers', '(the dev server and the online relay).'],
  },
  {
    title: 'MUSIC',
    color: 0xb8bfdc,
    lines: [
      'Original synth themes, made in code.',
      'They go out of sync with you: purple',
      'zones drag the beat, and the devil',
      "hears the runner's drums half a second late.",
    ],
  },
];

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
  private shownAbout = -1;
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
    this.shownAbout = -1;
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
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, off);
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

  private drawAbout(i: number) {
    const a = ABOUT[i];
    const g = this.aboutG.clear();
    panel(g, 700, 334, 360, 220, { radius: 14 });
    g.fillStyle(a.color, 1).fillRoundedRect(700, 334, 6, 220, { tl: 14, bl: 14, tr: 0, br: 0 });
    this.aboutTitle.setText(a.title).setColor(hex(a.color));
    this.aboutBody.setText(a.lines.join('\n'));
  }

  update(time: number) {
    // which entry is highlighted: PLAY ONLINE, [local dev rows], HOW TO PLAY, [STOP]
    const local = SHOW_LOCAL ? 2 : 0;
    const i = this.menu.index;
    const idx = i === 0 ? 0 : i <= local ? i : i === local + 1 ? 3 : i === local + 2 ? 5 : 4;
    if (idx !== this.shownAbout) {
      this.shownAbout = idx;
      this.drawAbout(idx);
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
