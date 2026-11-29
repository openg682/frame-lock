import Phaser from 'phaser';
import { music } from '../systems/Music';
import { CONFIG, COLORS } from '../config';
import { LEVELS } from '../levels';
import { match } from '../systems/Match';
import { onKeyDown } from '../systems/Keys';
import { sfx } from '../systems/Sfx';
import { net } from '../net/Net';
import { filmEdges, panel, pill, screenBackdrop, text } from '../ui/theme';

const PLAYER_COLORS = [COLORS.accent, COLORS.door];

/** Between levels: result, running totals, role swap. After the last level: the winner. */
export class ScoreScene extends Phaser.Scene {
  private shown = [0, 0];
  private totals!: Phaser.GameObjects.Text[];
  private readyAt = 0;
  private final = false;
  private announce: (() => void) | null = null;

  constructor() {
    super('Score');
  }

  create() {
    music.play('score');
    this.announce = null;
    const W = CONFIG.GAME_W;
    const H = CONFIG.GAME_H;
    const cx = W / 2;
    this.cameras.main.setBackgroundColor(COLORS.screenBg).fadeIn(250);
    screenBackdrop(this, W, H);
    const g = this.add.graphics();
    filmEdges(g, W, H);
    const r = match.results[match.results.length - 1];
    this.final = match.isLastLevel;

    // ---- headline
    const def = LEVELS[r.levelIndex];
    const modeName = match.mode === 'turns' ? 'TURN-BASED' : 'REAL-TIME';
    text(this, cx, 40, `LEVEL ${r.levelIndex + 1} OF ${LEVELS.length}  ·  ${def.name}  ·  ${modeName}`, { size: 12, color: COLORS.dim, ox: 0.5, spacing: 3 });
    const runner = match.players[r.runner];
    const head = text(this, cx, 92, r.cleared ? `${runner.name} MADE IT` : 'TIME UP', {
      size: 52,
      color: r.cleared ? PLAYER_COLORS[r.runner] : COLORS.danger,
      ox: 0.5,
      oy: 0.5,
      weight: '900',
      spacing: 3,
    });
    head.setScale(0.85);
    this.tweens.add({ targets: head, scale: 1, duration: 300, ease: 'Back.Out' });

    // stats chips
    const chips = [
      `${r.deaths} DEATH${r.deaths === 1 ? '' : 'S'}`,
      `${r.devilKills} SNIPED BY THE DEVIL`,
      r.cleared ? `${r.timeLeftS}s LEFT` : 'OUT OF TIME',
    ];
    const chipTexts = chips.map((c) => text(this, 0, 146, c, { size: 11, color: 0xc6cbe6, oy: 0.5, spacing: 2 }));
    const gapX = 14;
    const totalW = chipTexts.reduce((s, t) => s + t.width + 28, 0) + gapX * (chips.length - 1);
    let x = cx - totalW / 2;
    chipTexts.forEach((t, i) => {
      const w = t.width + 28;
      pill(g, x, 134, w, 24, i === 1 ? COLORS.devil : COLORS.panelEdge, false, 0.9);
      t.setX(x + 14);
      if (i === 1) t.setColor('#ff3e8a');
      x += w + gapX;
    });

    // ---- player cards
    this.shown = match.players.map((p, i) => p.score - (i === r.runner ? r.runnerPts : r.devilPts));
    this.totals = [];
    const cardW = 290;
    const cardY = 186;
    const cardH = 236;
    match.players.forEach((p, i) => {
      const x0 = i === 0 ? 70 : W - 70 - cardW;
      const color = PLAYER_COLORS[i];
      panel(g, x0, cardY, cardW, cardH, { radius: 16 });
      g.fillStyle(color, 1).fillRoundedRect(x0, cardY, cardW, 5, { tl: 16, tr: 16, bl: 0, br: 0 });
      text(this, x0 + cardW / 2, cardY + 26, p.name, { size: 16, color, ox: 0.5, spacing: 2 });
      const role = i === r.runner ? 'RUNNER' : 'DEVIL';
      const gained = i === r.runner ? r.runnerPts : r.devilPts;
      const rt = text(this, x0 + cardW / 2, cardY + 64, role, { size: 10, color: 0x05060b, ox: 0.5, oy: 0.5, spacing: 2 });
      pill(g, x0 + cardW / 2 - rt.width / 2 - 12, cardY + 54, rt.width + 24, 20, i === r.runner ? COLORS.accent : COLORS.devil);
      rt.setDepth(1);
      text(this, x0 + cardW / 2, cardY + 96, `+${gained}`, { size: 26, color: gained > 0 ? COLORS.good : COLORS.dim, ox: 0.5, weight: '900' });
      text(this, x0 + cardW / 2, cardY + 136, 'TOTAL', { size: 10, color: COLORS.dim, ox: 0.5, spacing: 3 });
      this.totals.push(text(this, x0 + cardW / 2, cardY + 186, '', { size: 56, color, ox: 0.5, oy: 0.5, weight: '900', mono: true }));
    });

    // ---- history table
    const tx = 380;
    const tw = W - 2 * tx;
    panel(g, tx, cardY, tw, cardH, { radius: 16 });
    text(this, tx + 18, cardY + 16, 'MATCH SO FAR', { size: 10, color: COLORS.dim, spacing: 3 });
    const rowH = 19;
    LEVELS.forEach((lv, i) => {
      const y = cardY + 40 + i * rowH;
      const res = match.results.find((x) => x.levelIndex === i);
      const now = i === r.levelIndex;
      if (now) g.fillStyle(0xffffff, 0.05).fillRoundedRect(tx + 8, y - 2, tw - 16, rowH, 5);
      const dim = res ? 0xc6cbe6 : 0x3d4366;
      text(this, tx + 20, y, `${String(i + 1).padStart(2)}  ${lv.name}`, { size: 11, color: dim, mono: true });
      if (res) {
        g.fillStyle(PLAYER_COLORS[res.runner], 1).fillCircle(tx + 218, y + 7, 4);
        text(this, tx + 228, y, `P${res.runner + 1}`, { size: 11, color: PLAYER_COLORS[res.runner], mono: true });
        text(this, tx + 268, y, res.cleared ? `cleared ${res.timeLeftS}s` : 'time up', { size: 11, color: res.cleared ? COLORS.good : COLORS.danger, mono: true });
        text(this, tx + tw - 20, y, `☠${res.deaths}  ◎${res.devilKills}`, { size: 11, color: dim, mono: true, ox: 1 });
      } else {
        text(this, tx + tw - 20, y, '—', { size: 11, color: dim, mono: true, ox: 1 });
      }
    });

    // ---- next / final
    const ny = 446;
    if (this.final) {
      const w = match.winner();
      this.announce = () => {
        sfx.fanfare();
        const color = w < 0 ? COLORS.text : PLAYER_COLORS[w];
        const t = text(this, cx, ny + 60, w < 0 ? 'DRAW' : `${match.players[w].name} WINS`, { size: 72, color, ox: 0.5, oy: 0.5, weight: '900', spacing: 4 });
        t.setScale(0.2);
        this.tweens.add({ targets: t, scale: 1, duration: 450, ease: 'Back.Out' });
        this.confetti(color);
      };
      text(this, cx, H - 52, net.online ? 'SPACE / CLICK  ·  back to the lobby' : 'SPACE / CLICK  ·  back to the title', { size: 13, color: COLORS.dim, ox: 0.5, spacing: 2 });
    } else {
      const next = match.levelIndex + 1;
      const nd = LEVELS[next];
      const nw = 620;
      panel(g, cx - nw / 2, ny, nw, 150, { radius: 16 });
      text(this, cx, ny + 22, `NEXT  ·  LEVEL ${next + 1}`, { size: 11, color: COLORS.dim, ox: 0.5, spacing: 3 });
      text(this, cx, ny + 52, nd.name, { size: 30, ox: 0.5, oy: 0.5, weight: '900', spacing: 3 });
      const nr = match.runnerOf(next);
      const nd2 = match.devilOf(next);
      let who = `${match.players[nr].name} RUNS (keyboard)   ·   ${match.players[nd2].name} IS THE DEVIL (mouse)`;
      if (net.online) who = nr === net.slot ? 'YOU RUN NEXT' : "YOU'RE THE DEVIL NEXT";
      text(this, cx, ny + 86, who, { size: 14, color: 0xc6cbe6, ox: 0.5, spacing: 1 });
      if (!net.online) {
        const swap = text(this, cx, ny + 122, '⇄   SWAP SEATS   ⇄', { size: 22, color: COLORS.energy, ox: 0.5, oy: 0.5, weight: '900', spacing: 3 });
        this.tweens.add({ targets: swap, alpha: 0.35, yoyo: true, repeat: -1, duration: 450 });
        this.time.delayedCall(500, () => sfx.swap());
      } else {
        text(this, cx, ny + 122, 'roles swap every level', { size: 12, color: COLORS.dim, ox: 0.5, oy: 0.5 });
      }
      text(this, cx, H - 52, net.isGuest ? 'SPACE / CLICK  ·  ready (the host continues)' : 'SPACE / CLICK  ·  continue', {
        size: 13,
        color: COLORS.dim,
        ox: 0.5,
        spacing: 2,
      });
    }

    this.readyAt = this.time.now + CONFIG.SCOREBOARD_INPUT_DELAY_MS;
    const off = onKeyDown((e) => {
      if (e.code === 'Space' || e.code === 'Enter') this.advance();
    });
    this.input.on('pointerdown', () => this.advance());
    const offNet = [
      // host: the guest asked to continue
      net.on('advance', () => net.isHost && this.advance(true)),
      // guest: the host moved on
      net.on('start', (m) => {
        if (!net.isGuest) return;
        match.levelIndex = Math.max(0, Number(m.level) | 0);
        if (m.mode === 'turns' || m.mode === 'realtime') match.mode = m.mode;
        this.scene.start('Game');
      }),
      net.on('lobby', () => {
        if (!net.isGuest) return;
        match.reset();
        this.scene.start('Online');
      }),
      net.on('peer', (m) => !m.connected && this.scene.start('Online', { message: 'opponent disconnected' })),
    ];
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      off();
      offNet.forEach((f) => f());
    });
  }

  private confetti(color: number) {
    const p = this.add.particles(CONFIG.GAME_W / 2, 380, 'pixel', {
      speed: { min: 200, max: 520 },
      angle: { min: 200, max: 340 },
      gravityY: 600,
      lifespan: 2200,
      scale: { start: 1.6, end: 0.6 },
      rotate: { min: 0, max: 360 },
      tint: [color, COLORS.devil, COLORS.accent, COLORS.door, 0xffffff],
      emitting: false,
    });
    p.explode(140);
    this.time.delayedCall(350, () => p.explode(90, CONFIG.GAME_W / 2 - 300, 420));
    this.time.delayedCall(600, () => p.explode(90, CONFIG.GAME_W / 2 + 300, 420));
  }

  private advance(fromPeer = false) {
    if (!fromPeer && this.time.now < this.readyAt) return;
    if (net.isGuest) {
      // The host drives the match; ask it to continue.
      net.send({ t: 'advance' });
      this.readyAt = this.time.now + 500;
      return;
    }
    this.readyAt = Infinity;
    sfx.lock();
    if (this.final) {
      match.reset();
      if (net.isHost) {
        net.send({ t: 'lobby' });
        this.scene.start('Online');
      } else {
        this.scene.start('Title');
      }
    } else {
      match.levelIndex++;
      if (net.isHost) net.send({ t: 'start', level: match.levelIndex, mode: match.mode });
      this.scene.start('Game');
    }
  }

  update(_t: number, delta: number) {
    match.players.forEach((p, i) => {
      if (this.shown[i] < p.score) {
        const before = Math.floor(this.shown[i] / 50);
        this.shown[i] = Math.min(p.score, this.shown[i] + delta * 0.9);
        if (Math.floor(this.shown[i] / 50) !== before) sfx.scoreTick();
      }
      this.totals[i].setText(String(Math.round(this.shown[i])));
    });
    if (this.announce && match.players.every((p, i) => this.shown[i] >= p.score)) {
      const go = this.announce;
      this.announce = null;
      this.time.delayedCall(350, go);
    }
  }
}
