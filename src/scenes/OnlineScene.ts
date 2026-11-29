import Phaser from 'phaser';
import { music } from '../systems/Music';
import { CONFIG, COLORS } from '../config';
import { match, type GameMode } from '../systems/Match';
import { net } from '../net/Net';
import { onKeyDown } from '../systems/Keys';
import { sfx } from '../systems/Sfx';
import { filmEdges, keyLabel, panel, screenBackdrop, text, hex } from '../ui/theme';
import { IS_TOUCH, tilt } from '../systems/Tilt';

type TiltStep = 'enable' | 'center' | 'right' | 'up' | 'done';

const MODES: { id: GameMode; name: string; sub: string; color: number }[] = [
  { id: 'realtime', name: 'REAL-TIME', sub: 'run and trap live', color: COLORS.accent },
  { id: 'turns', name: 'TURN-BASED', sub: `plan ${CONFIG.PLAN_STEPS} steps per turn`, color: COLORS.energy },
];

/** Online lobby: connect to the relay, wait for the second device; the host picks the mode and starts. */
export class OnlineScene extends Phaser.Scene {
  private message = '';
  private rows: Phaser.GameObjects.Text[] = [];
  private dots!: Phaser.GameObjects.Graphics;
  private modeG!: Phaser.GameObjects.Graphics;
  private modeTexts: Phaser.GameObjects.Text[] = [];
  private modeNote!: Phaser.GameObjects.Text;
  private prompt!: Phaser.GameObjects.Text;
  private mode: GameMode = 'realtime';
  // touchscreen: tilt setup
  private tiltStep: TiltStep = 'enable';
  private tiltG?: Phaser.GameObjects.Graphics;
  private tiltMsg?: Phaser.GameObjects.Text;
  private tiltBtn?: Phaser.GameObjects.Text;
  private modeBtn?: Phaser.GameObjects.Text;
  private sensBtn?: Phaser.GameObjects.Text;

  constructor() {
    super('Online');
  }

  init(data: { message?: string }) {
    this.message = data?.message ?? '';
  }

  create() {
    music.play('title');
    const W = CONFIG.GAME_W;
    const H = CONFIG.GAME_H;
    const cx = W / 2;
    this.mode = match.mode;
    this.cameras.main.setBackgroundColor(COLORS.screenBg).fadeIn(250);
    screenBackdrop(this, W, H);
    const g = this.add.graphics();
    filmEdges(g, W, H);

    text(this, cx, 44, 'ONLINE  ·  2 DEVICES', { size: 34, ox: 0.5, weight: '900', spacing: 4, color: COLORS.good });
    text(this, cx, 94, 'Each device gets the full screen for its own role. The runner never sees trap warnings,\nand the devil feed lags by the designed delay plus real network latency.', {
      size: 13,
      color: COLORS.dim,
      ox: 0.5,
      align: 'center',
      weight: 'normal',
    }).setLineSpacing(4);

    // ---- connection panel
    const px = 150;
    const py = 160;
    const pw = 460;
    const ph = 250;
    panel(g, px, py, pw, ph, { radius: 16 });
    text(this, px + 22, py + 18, 'CONNECTION', { size: 11, color: COLORS.dim, spacing: 3 });
    this.dots = this.add.graphics();
    const labels = ['SERVER', 'ROOM', 'YOU', 'OPPONENT', 'PING'];
    this.rows = labels.map((l, i) => {
      text(this, px + 22, py + 54 + i * 36, l, { size: 11, color: COLORS.dim, spacing: 2 });
      return text(this, px + 140, py + 52 + i * 36, '', { size: 14, mono: true, color: 0xe8ecff });
    });
    // change room: both players type the same name (an installed app has no address bar for ?room=)
    const change = text(this, px + pw - 22, py + 52 + 36, IS_TOUCH ? 'CHANGE' : 'C · CHANGE', { size: 11, ox: 1, color: COLORS.accent, spacing: 2 });
    change.setInteractive({ useHandCursor: true }).on('pointerdown', () => this.changeRoom());

    // ---- mode panel
    const mx = 650;
    const mw = 480;
    panel(g, mx, py, mw, ph, { radius: 16 });
    text(this, mx + 22, py + 18, 'GAME MODE', { size: 11, color: COLORS.dim, spacing: 3 });
    this.modeG = this.add.graphics();
    this.modeTexts = [];
    MODES.forEach((m, i) => {
      const x = mx + 22 + i * 224;
      this.modeTexts.push(text(this, x + 102, py + 96, m.name, { size: 18, ox: 0.5, weight: '900', spacing: 2 }));
      this.modeTexts.push(text(this, x + 102, py + 126, m.sub, { size: 12, ox: 0.5, color: COLORS.dim, weight: 'normal' }));
      const zone = this.add.zone(x, py + 56, 210, 110).setOrigin(0).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', () => this.pick(m.id));
    });
    this.modeNote = text(this, mx + mw / 2, py + 200, '', { size: 12, ox: 0.5, color: COLORS.dim, weight: 'normal' });

    this.prompt = text(this, cx, 470, '', { size: 22, ox: 0.5, weight: '900', spacing: 2, color: COLORS.energy });
    // tap the prompt to start (host) or retry
    this.add
      .zone(cx - 360, 446, 720, 50)
      .setOrigin(0)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => (net.online ? this.startMatch() : net.connect()));

    const hy = 528;
    panel(g, 150, hy, 980, 112, { radius: 16, fill: 0x0b0d18 });
    if (IS_TOUCH) this.buildTiltSetup(hy);
    else {
      // ---- setup help
      text(this, 172, hy + 16, 'SETUP', { size: 11, color: COLORS.dim, spacing: 3 });
      text(
        this,
        172,
        hy + 40,
        import.meta.env.DEV
          ? 'One computer runs  npm run server  and  npm run dev -- --host\n' +
              'Everyone opens  https://<that computer’s IP>:5173/?room=<any name>  (accept the certificate warning once).\n' +
              'Phones and tablets work too: tilt to run, tap to jump.'
          : 'Both players open this site and use the same ROOM name (press C to change it).\n' +
              'Phones and tablets: tilt to run, tap to jump. Install it as an app from the title\n' +
              'screen for fullscreen play.',
        { size: 12, mono: true, color: 0xa4abcc, weight: 'normal' },
      ).setLineSpacing(6);
      keyLabel(this, g, 1070, hy + 14, 'ESC');
      text(this, 1062, hy + 25, 'back', { size: 12, color: COLORS.dim, ox: 1, oy: 0.5, weight: 'normal' });
    }
    // back (tap)
    const back = text(this, 40, 40, IS_TOUCH ? '‹  BACK' : '', { size: 16, color: 0xb8bfdc, oy: 0.5, spacing: 2 });
    if (IS_TOUCH) {
      back.setInteractive({ useHandCursor: true }).on('pointerdown', () => {
        net.disconnect();
        this.scene.start('Title');
      });
    }

    if (!net.online) net.connect();

    const offs = [
      net.on('start', (m) => {
        if (!net.isGuest) return;
        match.reset();
        match.levelIndex = Math.max(0, Number(m.level) | 0);
        if (m.mode === 'turns' || m.mode === 'realtime') match.mode = m.mode;
        this.scene.start('Game');
      }),
      // the host's mode choice, shown on the guest
      net.on('mode', (m) => {
        if (net.isGuest && (m.mode === 'turns' || m.mode === 'realtime')) this.mode = m.mode;
      }),
      net.on('peer', (m) => {
        if (m.connected && net.isHost) net.send({ t: 'mode', mode: this.mode });
      }),
    ];
    const offKeys = onKeyDown((e) => {
      sfx.unlock();
      if (e.code === 'Escape') {
        net.disconnect();
        this.scene.start('Title');
      } else if (e.code === 'Space' || e.code === 'Enter') {
        this.startMatch();
      } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'KeyA' || e.code === 'KeyD' || e.code === 'KeyM') {
        this.pick(this.mode === 'realtime' ? 'turns' : 'realtime');
      } else if (e.code === 'KeyR' && !net.online) {
        net.connect();
      } else if (e.code === 'KeyC') {
        this.changeRoom();
      }
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      offKeys();
      offs.forEach((f) => f());
    });
  }

  private changeRoom() {
    const name = window.prompt('Room name: both players type the same one', net.roomId());
    if (name === null) return;
    sfx.select();
    net.setRoom(name);
    this.message = '';
  }

  /** Host, once the second device is here: go. */
  private startMatch() {
    if (!net.isHost || !net.peer) return;
    sfx.lock();
    match.reset();
    match.mode = this.mode;
    net.send({ t: 'start', level: 0, mode: this.mode });
    this.scene.start('Game');
  }

  /**
   * Touchscreen: set up tilt before playing. iOS needs a tap to allow motion,
   * then the player shows their resting grip and tilts right once, which
   * teaches the game which way is right on this device.
   */
  private buildTiltSetup(hy: number) {
    this.tiltStep = tilt.status === 'ready' ? (tilt.learned && tilt.learnedY ? 'done' : 'center') : 'enable';
    text(this, 172, hy + 16, 'PHONE CONTROLS', { size: 11, color: COLORS.accent, spacing: 3 });
    this.tiltMsg = text(this, 172, hy + 38, '', { size: 13, color: 0xc6cbe6, weight: 'normal' }).setLineSpacing(4).setWordWrapWidth(450);
    this.tiltG = this.add.graphics();
    this.tiltBtn = text(this, 1010, hy + 56, '', { size: 16, ox: 0.5, oy: 0.5, spacing: 2, color: COLORS.accent });
    this.add
      .zone(900, hy + 30, 220, 54)
      .setOrigin(0)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.onTiltButton());
    // tilt or buttons, and sensitivity
    this.modeBtn = text(this, 700, hy + 32, '', { size: 11, ox: 0.5, oy: 0.5, spacing: 1, color: COLORS.accent });
    this.add
      .zone(640, hy + 20, 120, 24)
      .setOrigin(0)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => {
        sfx.select();
        tilt.setMode(tilt.mode === 'tilt' ? 'buttons' : 'tilt');
      });
    this.sensBtn = text(this, 830, hy + 32, '', { size: 11, ox: 0.5, oy: 0.5, spacing: 1, color: COLORS.accent });
    this.add
      .zone(770, hy + 20, 120, 24)
      .setOrigin(0)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => {
        sfx.select();
        tilt.cycleLevel();
      });
  }

  private onTiltButton() {
    sfx.unlock();
    sfx.select();
    if (tilt.mode === 'buttons') tilt.setMode('tilt'); // pressing the tilt button means they want tilt
    if (this.tiltStep === 'enable') {
      // asked when the finger lifts: iOS ignores requests made at touch-down
      tilt.enableOnNextTap((st) => {
        if (st === 'ready') this.tiltStep = 'center';
      });
    } else if (this.tiltStep === 'center') {
      tilt.center();
      this.tiltStep = 'right';
    } else if (this.tiltStep === 'right' || this.tiltStep === 'up') {
      this.tiltStep = this.tiltStep === 'right' ? 'up' : 'done'; // skip: keep the guessed direction
      if (this.tiltStep === 'up') tilt.center();
    } else {
      this.tiltStep = 'center';
    }
  }

  private drawTiltSetup(time: number) {
    const g = this.tiltG;
    if (!g || !this.tiltMsg || !this.tiltBtn || !this.modeBtn || !this.sensBtn) return;
    g.clear();
    const hy = 528;
    if (this.tiltStep === 'right' && tilt.learnRight()) {
      this.tiltStep = 'up';
      tilt.center(); // back to level before learning "up"
      sfx.trapPlace();
    } else if (this.tiltStep === 'up' && tilt.learnUp()) {
      this.tiltStep = 'done';
      sfx.trapPlace();
    }
    let msg = '';
    let btn = '';
    if (tilt.mode === 'buttons') {
      msg = 'Using on-screen buttons: ◀ ▶ to run, tap anywhere else to jump. Switch to TILT here or in the pause menu (II).';
      btn = this.tiltStep === 'done' ? 'USE TILT' : 'SET UP TILT';
    } else {
      switch (this.tiltStep) {
        case 'enable':
          msg =
            tilt.status === 'insecure'
              ? 'Tilt needs the secure address: open  https://…  (not http). Until then you get on-screen ◀ ▶ buttons.'
              : tilt.status === 'denied'
                ? `Motion access was refused${tilt.error ? ` (${tilt.error.slice(0, 60)})` : ''}. On iPhone: fully close Safari and reopen to be asked again. Or switch to BUTTONS.`
                : tilt.status === 'unsupported'
                  ? 'This browser has no motion sensor access: switch to BUTTONS.'
                  : 'As the runner: tilt left/right to run, tilt up (or tap) to jump. Tap ENABLE to allow the motion sensor.';
          btn = 'ENABLE TILT';
          break;
        case 'center':
          msg = 'Hold the phone the way you’ll play (landscape, comfortable angle), then tap CENTER.';
          btn = 'CENTER';
          break;
        case 'right':
          msg = 'Now tilt the phone to the RIGHT, like steering…';
          btn = 'SKIP';
          break;
        case 'up':
          msg = 'Back to level, then tilt the phone UP (the way you’d like to jump)…';
          btn = 'SKIP';
          break;
        case 'done':
          msg = 'Tilt is ready: left/right to run, tilt up or tap to jump (hold for higher). Re-centres at the start of every level.';
          btn = 'RECALIBRATE';
          break;
      }
    }
    this.tiltMsg.setText(msg);
    this.tiltBtn.setText(btn);
    const pulse = this.tiltStep === 'right' || this.tiltStep === 'up' ? 0.5 + 0.5 * Math.sin(time / 150) : 1;
    g.fillStyle(0x141626, 1).fillRoundedRect(900, hy + 30, 220, 54, 12);
    g.lineStyle(2, COLORS.accent, pulse).strokeRoundedRect(900, hy + 30, 220, 54, 12);
    // switches
    for (const x of [640, 770]) {
      g.fillStyle(0x141626, 1).fillRoundedRect(x, hy + 20, 120, 24, 12);
      g.lineStyle(1, COLORS.accent, 0.7).strokeRoundedRect(x, hy + 20, 120, 24, 12);
    }
    this.modeBtn.setText(tilt.mode === 'tilt' ? 'MODE: TILT' : 'MODE: BUTTONS');
    this.sensBtn.setText(`SENS: ${tilt.levelName}`);
    // live meters: left/right, and up (jump)
    if (tilt.active && tilt.mode === 'tilt') {
      const mx = 640;
      const mw = 250;
      const a = tilt.axis();
      g.fillStyle(0x05060b, 1).fillRoundedRect(mx, hy + 66, mw, 10, 5);
      g.fillStyle(COLORS.accent, 1).fillCircle(mx + mw / 2 + (a * (mw - 10)) / 2, hy + 71, 7);
      g.lineStyle(1, COLORS.dim, 1).lineBetween(mx + mw / 2, hy + 62, mx + mw / 2, hy + 80);
      const up = Phaser.Math.Clamp(tilt.offsetY / CONFIG.TILT_JUMP_DEG, 0, 1);
      g.fillStyle(0x05060b, 1).fillRoundedRect(mx, hy + 86, mw, 8, 4);
      g.fillStyle(up >= 1 ? COLORS.good : COLORS.accent, 1).fillRoundedRect(mx, hy + 86, Math.max(8, mw * up), 8, 4);
    }
  }

  /** Host only: choose the mode (shown to the guest). */
  private pick(mode: GameMode) {
    if (net.isGuest || mode === this.mode) return;
    this.mode = mode;
    match.mode = mode;
    sfx.select();
    if (net.isHost) net.send({ t: 'mode', mode });
  }

  update(time: number) {
    const px = 150;
    const py = 160;
    const d = this.dots.clear();
    const status = net.online ? (net.peer ? 'good' : 'wait') : 'bad';
    const vals = [
      net.serverUrl(),
      net.roomId(),
      net.online ? `PLAYER ${net.slot + 1}  ${net.isHost ? '(host)' : '(guest)'}` : net.status,
      net.online ? (net.peer ? 'connected' : 'waiting…') : '—',
      net.online && net.peer ? `${net.rtt.toFixed(0)} ms${net.serverLag ? `  (+${net.serverLag} ms test lag)` : ''}` : '—',
    ];
    this.rows.forEach((t, i) => t.setText(vals[i]));
    const dotColor = status === 'good' ? COLORS.good : status === 'wait' ? COLORS.energy : COLORS.danger;
    d.fillStyle(dotColor, 0.6 + 0.4 * Math.sin(time / 200)).fillCircle(px + 128, py + 52 + 3 * 36 + 9, 5);
    d.fillStyle(net.online ? COLORS.good : COLORS.danger, 1).fillCircle(px + 128, py + 52 + 2 * 36 + 9, 5);

    // mode cards
    const mg = this.modeG.clear();
    MODES.forEach((m, i) => {
      const x = 650 + 22 + i * 224;
      const sel = this.mode === m.id;
      mg.fillStyle(sel ? 0x1a1d30 : 0x0b0d18, 1).fillRoundedRect(x, py + 56, 210, 110, 12);
      mg.lineStyle(sel ? 2 : 1, sel ? m.color : COLORS.panelEdge, 1).strokeRoundedRect(x, py + 56, 210, 110, 12);
      if (sel) mg.fillStyle(m.color, 1).fillCircle(x + 18, py + 74, 5);
      this.modeTexts[i * 2].setColor(hex(sel ? m.color : 0x6a7196));
    });
    this.modeNote.setText(
      net.isGuest ? 'the host picks the mode' : net.isHost ? (IS_TOUCH ? 'tap to change' : '← / → or click to change') : 'connect to choose',
    );
    this.drawTiltSetup(time);

    let prompt = '';
    if (!net.online) prompt = this.message || (IS_TOUCH ? 'not connected  ·  tap to retry' : 'not connected  ·  R to retry');
    else if (!net.peer) prompt = this.message ? `${this.message}  ·  waiting for the second device…` : 'waiting for the second device…';
    else if (net.isHost) prompt = IS_TOUCH ? 'TAP HERE  ·  START MATCH  (you run first)' : 'SPACE  ·  START MATCH  (you run first)';
    else prompt = 'waiting for PLAYER 1 to start…  (you are the devil first)';
    this.prompt.setText(prompt).setAlpha(0.65 + 0.35 * Math.sin(time / 250));
  }
}
