import Phaser from 'phaser';
import { CONFIG, COLORS, DERIVED, TRAP_ORDER, type TrapType } from '../config';
import { LEVELS } from '../levels';
import { Runner } from '../entities/Runner';
import { Level } from '../systems/Level';
import { DelayBuffer } from '../systems/DelayBuffer';
import { TrapSystem } from '../systems/Traps';
import { Tricks } from '../systems/Tricks';
import { Devil } from '../systems/Devil';
import { sfx, playSfxByName, sfxRelay } from '../systems/Sfx';
import { onKeyDown } from '../systems/Keys';
import { InputTimeline, NO_INPUT, readKeyboard, type InputState } from '../systems/RunnerInput';
import { match } from '../systems/Match';
import { net, type NetMsg } from '../net/Net';
import { snipeFx } from '../ui/snipe';
import { softGlow } from '../ui/theme';
import { readSnapshot, type Snapshot } from '../net/Snapshot';
import { KEY_TO_STEP, TurnPlan, parsePlan, predictPath, type Step } from '../systems/TurnPlan';
import { IS_TOUCH, tilt } from '../systems/Tilt';
import { music } from '../systems/Music';

/**
 * intro: level card, nothing moves. plan: turn-based mode, the runner plans
 * (the world is frozen). play: real-time play, or a turn playing out.
 */
export type Phase = 'intro' | 'plan' | 'play' | 'dead' | 'clear' | 'timeup';

interface GameInit {
  /** Override the match's level (used by tests / debugging). */
  levelIndex?: number;
}

/**
 * Real-time play. Two cameras look at one world:
 *  - the runner camera shows the truth (plus the runner's own delayed echo);
 *  - the devil camera shows the runner DEVIL_DELAY_MS late, plus trap warnings.
 * Locally both share the screen; online each device shows only its own role.
 * HudScene draws the HUD from this scene's public state.
 */
export class GameScene extends Phaser.Scene {
  level!: Level;
  runner!: Runner;
  traps!: TrapSystem;
  tricks!: Tricks;
  devil!: Devil;
  buffer!: DelayBuffer;
  phase: Phase = 'play';
  levelIndex = 0;
  deaths = 0;
  /** Deaths caused by the devil's traps ("sniped"), as opposed to the level itself. */
  devilKills = 0;
  lastDeathReason = '';
  lastDeathByDevil = false;
  /** A death before this game time counts as the devil's (spring knock, crumbled floor). */
  private devilAssistUntil = -Infinity;
  /** Loop time of the last death (for HUD effects). */
  deathAt = 0;
  /** Real ms left on the runner's clock. */
  timeLeftMs = 0;
  /** Level clock (ms since the level started). */
  gameTime = 0;
  /** Is the runner inside a desync zone (controls lag)? */
  inDesync = false;
  /** Real ms left on the level intro card. */
  introLeftMs = 0;

  // ---- turn-based mode
  turnMode = false;
  /** The runner's plan for this turn (online guest runner: their local draft while planning). */
  plan = new TurnPlan();
  /** Real ms left to plan this turn. */
  planLeftMs = 0;
  /** ms into the turn that's playing. */
  private execMs = 0;
  /** Counts down once the plan is full, then the turn plays (-1 = off). */
  autoGoMs = -1;
  private planG!: Phaser.GameObjects.Graphics;
  private sentPlan = '';
  /** Devil side: was the delayed ghost visible last frame (its vanishing = the devil sees a death). */
  private ghostWasVisible = true;

  runnerCam!: Phaser.Cameras.Scene2D.Camera;
  devilCam!: Phaser.Cameras.Scene2D.Camera;

  // ---- online play
  /** Which side this device controls: both (local), or one role (online). */
  localRole: 'both' | 'runner' | 'devil' = 'both';
  /** Online guest: no simulation, mirrors host snapshots. */
  mirror = false;
  private snapTimer = 0;
  private latestSnap: Snapshot | null = null;
  /** Host: the guest runner's held keys. */
  private remoteInput: InputState = { ...NO_INPUT };
  /** Host: a jump the guest tapped, held until the next frame uses it. */
  private remoteJumpTap = false;
  private sentInput = '';
  private inputTimer = 0;

  private inputs = new InputTimeline();
  private wasDesync = false;
  private echo!: Phaser.GameObjects.Image;
  private stateTimer = 0;
  private freezeFx?: Phaser.FX.ColorMatrix;
  private burst!: Phaser.GameObjects.Particles.ParticleEmitter;

  constructor() {
    super('Game');
  }

  init(data: GameInit) {
    if (data.levelIndex !== undefined) match.levelIndex = data.levelIndex;
    this.levelIndex = match.levelIndex;
    this.deaths = 0;
    this.devilKills = 0;
    this.lastDeathReason = '';
    this.lastDeathByDevil = false;
    this.devilAssistUntil = -Infinity;
    this.phase = 'intro';
    this.introLeftMs = CONFIG.INTRO_MS;
    this.turnMode = match.mode === 'turns';
    this.plan = new TurnPlan();
    this.planLeftMs = 0;
    this.execMs = 0;
    this.autoGoMs = -1;
    this.sentPlan = '';
    this.gameTime = 0;
    this.inDesync = false;
    this.freezeFx = undefined;
    this.remoteInput = { ...NO_INPUT };
    this.sentInput = '';
    this.inputs = new InputTimeline();
  }

  create() {
    const def = LEVELS[this.levelIndex];
    const { LEVEL_W, LEVEL_H, HUD_Y, SPLIT_W } = DERIVED;
    this.timeLeftMs = def.timeLimitSec * 1000;

    // ---- roles
    this.mirror = net.isGuest;
    this.latestSnap = null;
    this.snapTimer = 0;
    this.localRole = net.online ? (match.runnerOf(this.levelIndex) === net.slot ? 'runner' : 'devil') : 'both';

    // ---- cameras
    this.runnerCam = this.cameras.main.setBackgroundColor(COLORS.bg).setBounds(0, 0, LEVEL_W, LEVEL_H);
    this.devilCam = this.cameras.add(0, 0, 1, 1).setBackgroundColor(0x140b19).setBounds(0, 0, LEVEL_W, LEVEL_H);
    if (this.localRole === 'both') {
      this.runnerCam.setViewport(0, 0, SPLIT_W, HUD_Y);
      this.devilCam.setViewport(SPLIT_W, 0, SPLIT_W, HUD_Y);
    } else if (this.localRole === 'runner') {
      this.runnerCam.setViewport(0, 0, CONFIG.GAME_W, HUD_Y);
      this.devilCam.setVisible(false);
    } else {
      this.devilCam.setViewport(0, 0, CONFIG.GAME_W, HUD_Y);
      this.runnerCam.setVisible(false);
    }
    this.runnerCam.fadeIn(250);
    this.devilCam.fadeIn(250);

    this.drawBackdrop();

    // ---- world
    this.physics.world.resume();
    this.physics.world.gravity.y = CONFIG.GRAVITY;
    this.physics.world.setBounds(0, 0, LEVEL_W, LEVEL_H, true, true, true, false);
    this.level = new Level(this, def);
    this.runner = new Runner(this, this.level);
    this.devilCam.ignore(this.runner.objects);
    this.physics.add.collider(this.runner.sprite, this.level.layer);
    this.tricks = new Tricks(this, this.level, { kill: (r) => this.die(r) });
    this.physics.add.collider(this.runner.sprite, this.tricks.group);
    this.runnerCam.startFollow(this.runner.sprite, false, 0.12, 0.12);

    this.burst = this.add.particles(0, 0, 'pixel', {
      speed: { min: 80, max: 320 },
      angle: { min: 0, max: 360 },
      lifespan: { min: 300, max: 700 },
      scale: { start: 1.4, end: 0 },
      gravityY: 500,
      tint: [COLORS.runner, 0xffffff, COLORS.danger],
      emitting: false,
    });
    this.burst.setDepth(20);
    this.devilCam.ignore(this.burst); // the devil sees the death later, on the ghost

    // ---- devil side
    const devilOnly = (o: Phaser.GameObjects.GameObject) => this.runnerCam.ignore(o);
    this.buffer = new DelayBuffer(CONFIG.DEVIL_DELAY_MAX_MS + 1000);
    this.traps = new TrapSystem(this, this.level, {
      kill: (reason) => this.die(reason, true),
      knock: (dir) => this.onKnock(dir),
      crumbled: (c, r) => this.onCrumbled(c, r),
      devilOnly,
      isReserved: (c, r) => this.tricks.isReserved(c, r),
      isSolid: (c, r) => this.level.isSolidCell(c, r) || this.tricks.occupies(c, r),
      now: () => this.gameTime,
    });
    this.devil = new Devil({
      scene: this,
      devilCam: this.devilCam,
      traps: this.traps,
      buffer: this.buffer,
      devilOnly,
      canAct: () => this.phase === 'play' || this.phase === 'dead' || this.phase === 'plan',
      lastKillByDevil: () => this.lastDeathByDevil,
      localInput: () => this.localRole !== 'runner',
      remotePlace: this.mirror ? (type, c, r, dir) => net.send({ t: 'input', k: 'place', type, c, r, dir }) : undefined,
      // A host-side devil still feels the network: add the measured one-way latency.
      extraDelay: () => (net.isHost && this.localRole === 'devil' ? net.latency : 0),
    });
    this.devilCam.startFollow(this.devil.ghostImage, false, 0.12, 0.12);

    // The runner's own echo: where the devil currently sees them.
    this.echo = this.add.image(0, 0, 'ghost').setAlpha(CONFIG.ECHO_ALPHA).setDepth(9).setVisible(false);
    this.devilCam.ignore(this.echo);

    // the guest only mirrors; the host waits for the intro card
    this.physics.world.pause();
    this.planG = this.add.graphics().setDepth(12);
    this.devilCam.ignore(this.planG);
    this.devil.timeRegen = !this.turnMode;
    this.devil.ignoreCooldown = this.turnMode;

    const offKeys = onKeyDown((e) => {
      sfx.unlock();
      if (e.code === 'Escape') {
        this.openMenu();
        return;
      }
      if (this.phase === 'plan' && this.localRole !== 'devil' && !this.scene.isPaused()) this.onPlanKey(e);
    });
    const offNet = this.setupNet();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      offKeys();
      offNet.forEach((f) => f());
      sfxRelay.hook = null;
      this.scene.stop('Hud');
      this.scene.stop('Menu');
    });
    this.input.on('pointerdown', () => sfx.unlock());

    this.scene.launch('Hud');
    this.scene.bringToTop('Hud');
    this.recordSample();
    this.ghostWasVisible = true;
    music.play(this.localRole === 'devil' ? 'devil' : 'runner', this.levelIndex);
  }

  /** Keep the music in step with the game (both online roles, host or guest). */
  private syncMusic() {
    music.update({
      role: this.localRole,
      phase: this.phase,
      inDesync: this.inDesync,
      knocked: this.isFrozen,
      timeLeftMs: this.timeLeftMs,
      turnMode: this.turnMode,
    });
    if (this.localRole === 'devil') {
      const seen = this.devil.ghostSample.visible;
      if (this.ghostWasVisible && !seen) music.devilSawDeath();
      this.ghostWasVisible = seen;
    }
  }

  // ------------------------------------------------------------------ online
  private setupNet(): (() => void)[] {
    if (!net.online) return [];
    const offs: (() => void)[] = [];
    const leave = () => this.scene.start('Online', { message: 'opponent disconnected' });
    offs.push(net.on('peer', (m) => !m.connected && leave()));
    offs.push(net.on('closed', leave));

    if (net.isHost) {
      sfxRelay.hook = (n, a) => net.send({ t: 'sfx', n, a });
      offs.push(net.on('input', (m) => this.onRemoteInput(m)));
    } else {
      offs.push(
        net.on('snap', (m) => {
          const s = readSnapshot(m);
          if (s && s.lvl === this.levelIndex) this.latestSnap = s;
        }),
      );
      offs.push(net.on('sfx', (m) => playSfxByName(String(m.n), Array.isArray(m.a) ? (m.a as number[]) : [])));
      offs.push(
        net.on('score', (m) => {
          match.load(m.m);
          this.scene.start('Score');
        }),
      );
    }
    return offs;
  }

  /** Host: inputs from the guest, applied only for the role the guest holds. */
  private onRemoteInput(m: NetMsg) {
    const guestRole = this.localRole === 'runner' ? 'devil' : 'runner';
    if (m.k === 'plan' && guestRole === 'runner') {
      if (this.phase !== 'plan') return;
      this.plan.steps = parsePlan(m.s);
      this.onPlanChanged();
      if (m.go === true) this.startExec();
    } else if (m.k === 'run' && guestRole === 'runner') {
      const a = Number(m.a);
      this.remoteInput = { left: m.l === true, right: m.r === true, jump: m.j === true, axis: Number.isFinite(a) ? Math.max(-1, Math.min(1, a)) : undefined };
      if (m.j === true) this.remoteJumpTap = true;
    } else if (m.k === 'place' && guestRole === 'devil') {
      const type = m.type as TrapType;
      const c = Number(m.c);
      const r = Number(m.r);
      if (TRAP_ORDER.includes(type) && Number.isInteger(c) && Number.isInteger(r)) {
        this.devil.placeAs(type, c, r, Number(m.dir) < 0 ? -1 : 1);
      }
    }
  }

  /** Guest runner: stream held keys to the host (on change, and as a heartbeat). */
  private sendRunnerInput(delta: number) {
    const s = readKeyboard();
    const a = s.axis !== undefined ? Math.round(s.axis * 20) / 20 : undefined;
    const key = `${+s.left}${+s.right}${+s.jump}${a ?? ''}`;
    this.inputTimer -= delta;
    if (key !== this.sentInput || this.inputTimer <= 0) {
      this.sentInput = key;
      this.inputTimer = 100;
      net.send({ t: 'input', k: 'run', l: s.left, r: s.right, j: s.jump, ...(a !== undefined ? { a } : {}) });
    }
  }

  private makeSnapshot(): Snapshot {
    const s = this.runner.sprite;
    return {
      t: 'snap',
      lvl: this.levelIndex,
      gt: Math.round(this.gameTime),
      ph: this.phase,
      x: Math.round(s.x * 10) / 10,
      y: Math.round(s.y * 10) / 10,
      vis: this.phase !== 'dead',
      st: this.runner.stunned,
      ds: this.inDesync,
      fx: this.runner.view.flipX,
      tl: Math.round(this.timeLeftMs),
      d: this.deaths,
      dk: this.devilKills,
      ldr: this.lastDeathReason,
      ldd: this.lastDeathByDevil,
      en: Math.round(this.devil.energy * 100) / 100,
      cd: Math.round(this.devil.cooldown),
      tr: this.traps.snapshot(),
      tk: this.tricks.snapshot(),
      vx: Math.round(this.runner.body.velocity.x),
      vy: Math.round(this.runner.body.velocity.y),
      it: Math.round(this.introLeftMs),
      pt: Math.round(this.planLeftMs),
      ag: Math.round(this.autoGoMs),
      pl: this.phase === 'plan' ? '' : this.plan.toString(), // never reveal a plan before it plays
      si: this.plan.index,
      tn: this.plan.turn,
    };
  }

  /** Guest: adopt the host's state and replay transitions as local effects. */
  private applySnapshot(s: Snapshot) {
    const prevPhase = this.phase;
    const wasStunned = this.runner.stunned;
    this.gameTime = s.gt;
    this.phase = s.ph;
    this.runner.body.reset(s.x, s.y);
    this.runner.body.velocity.set(s.vx, s.vy);
    this.introLeftMs = s.it;
    if (prevPhase === 'intro' && s.ph !== 'intro') this.centerTilt();
    this.planLeftMs = s.pt;
    this.autoGoMs = s.ag;
    if (s.ph === 'plan') {
      if (prevPhase !== 'plan' || this.plan.turn !== s.tn) {
        this.plan.clear();
        this.sentPlan = '';
      }
    } else if (this.turnMode) {
      this.plan.steps = parsePlan(s.pl);
      this.plan.index = s.si;
    }
    this.plan.turn = s.tn;
    this.runner.view.setFlipX(s.fx);
    this.runner.stunMs = s.st ? 1 : 0;
    if (s.st !== wasStunned) {
      if (s.st) this.runner.view.setTint(COLORS.runnerFrozen);
      else this.runner.view.clearTint();
      this.setFreezeFx(s.st);
    }
    this.inDesync = s.ds;
    this.timeLeftMs = s.tl;
    this.deaths = s.d;
    this.devilKills = s.dk;
    this.lastDeathReason = s.ldr;
    this.lastDeathByDevil = s.ldd;
    this.devil.energy = s.en;
    this.devil.cooldown = Math.max(this.devil.cooldown, s.cd);
    this.traps.applyRemote(s.tr, false);
    this.tricks.applyRemote(s.tk, s.gt);
    this.buffer.push({ t: s.gt, x: s.x, y: s.y, visible: s.vis, frozen: s.st });

    if (s.ph === 'dead' && prevPhase !== 'dead') {
      this.deathAt = this.time.now;
      this.burst.explode(40, s.x, Math.min(s.y, DERIVED.LEVEL_H - 4));
      this.runner.setShown(false);
      this.runnerCam.shake(220, 0.012);
      this.runnerCam.flash(120, 255, 60, 90);
      if (s.ldd) this.snipedFx(s.x, s.y);
    } else if (s.ph !== 'dead' && prevPhase === 'dead') {
      this.runner.setShown(true);
    }
    if (s.ph === 'clear' && prevPhase !== 'clear') this.runnerCam.flash(200, 255, 220, 120);
    if (s.ph === 'timeup' && prevPhase !== 'timeup') this.runnerCam.shake(300, 0.006);
  }

  // ------------------------------------------------------------------ update
  update(time: number, rawDelta: number) {
    const delta = Math.min(rawDelta, CONFIG.MAX_FRAME_DELTA_MS);

    if (this.mirror) {
      if (this.localRole === 'runner' && !this.turnMode) this.sendRunnerInput(delta);
      if (this.latestSnap) {
        this.applySnapshot(this.latestSnap);
        this.latestSnap = null;
      }
      this.devil.update(delta, this.gameTime, time);
      this.runner.syncView();
      this.updateEcho();
      this.drawPlanPreview();
      this.syncMusic();
      return;
    }

    // frozen phases: the level intro, and planning a turn
    if (this.phase === 'intro' || this.phase === 'plan') {
      if (this.phase === 'intro') {
        this.introLeftMs -= delta;
        if (this.introLeftMs <= 0) this.beginPlay();
      } else {
        this.planLeftMs -= delta;
        if (this.autoGoMs >= 0) {
          this.autoGoMs -= delta;
          if (this.autoGoMs < 0) this.startExec();
        }
        if (this.phase === 'plan' && this.planLeftMs <= 0) this.startExec();
      }
      this.devil.update(this.phase === 'plan' || this.phase === 'intro' ? 0 : delta, this.gameTime, time);
      this.runner.syncView();
      this.updateEcho();
      this.drawPlanPreview();
      this.syncMusic();
      this.sendSnapshots(rawDelta);
      return;
    }

    this.gameTime += delta;
    if (this.phase === 'play' || this.phase === 'dead') this.tickClock(delta);
    const bounds = this.runner.getBounds();

    switch (this.phase) {
      case 'play': {
        // Whose hands drive the runner? Online host with a remote runner: the guest's.
        let raw: InputState;
        if (this.turnMode) {
          raw = this.plan.inputAt(this.execMs, delta);
          this.execMs += delta;
        } else if (this.localRole === 'devil') {
          raw = { ...this.remoteInput, jump: this.remoteInput.jump || this.remoteJumpTap };
          this.remoteJumpTap = false;
        } else {
          raw = readKeyboard();
          // Dev-only: automated level tests drive the runner through this hook.
          const bot = import.meta.env.DEV ? (window as unknown as { __BOT?: InputState }).__BOT : undefined;
          if (bot) raw = bot;
        }
        this.inDesync = this.level.inDesync(bounds);
        if (this.inDesync !== this.wasDesync) {
          this.wasDesync = this.inDesync;
          if (this.inDesync) sfx.desync();
        }
        // inputs made in a desync zone take effect DESYNC_INPUT_LAG_MS later
        const lag = this.inDesync ? CONFIG.DESYNC_INPUT_LAG_MS : 0;
        this.inputs.push(this.gameTime, raw, lag, this.runner.canJump);
        const input = this.inputs.held(this.gameTime);
        const press = this.inputs.press(this.gameTime);
        const wasStunned = this.runner.stunned;
        this.runner.update(delta, input, press);
        if (wasStunned && !this.runner.stunned) this.setFreezeFx(false);
        this.tricks.update(delta, this.gameTime, bounds, true);
        this.traps.tick(delta, bounds, true);
        if (this.phase === 'play') this.checkOutcome();
        if (this.turnMode && this.phase === 'play' && this.execMs >= this.plan.totalMs) this.startPlan();
        break;
      }
      case 'dead': {
        this.tricks.update(delta, this.gameTime, bounds, false);
        this.traps.tick(delta, bounds, false);
        this.stateTimer -= delta;
        if (this.stateTimer <= 0) this.respawn();
        break;
      }
      case 'clear':
      case 'timeup': {
        this.traps.tick(delta, bounds, false);
        this.stateTimer -= delta;
        if (this.stateTimer <= 0) {
          match.finishLevel(this.phase === 'clear', this.deaths, this.devilKills, this.timeLeftMs);
          if (net.isHost) {
            net.send(this.makeSnapshot());
            net.send({ t: 'score', m: match.toData() });
          }
          this.scene.start('Score');
          return;
        }
        break;
      }
    }

    this.recordSample();
    this.devil.update(delta, this.gameTime, time);
    this.runner.syncView();
    this.updateEcho();
    this.drawPlanPreview();
    this.syncMusic();
    this.sendSnapshots(rawDelta);
  }

  private sendSnapshots(rawDelta: number) {
    if (!net.isHost) return;
    this.snapTimer -= rawDelta;
    if (this.snapTimer <= 0) {
      this.snapTimer = Math.max(0, this.snapTimer + 1000 / CONFIG.SNAPSHOT_HZ);
      net.send(this.makeSnapshot());
    }
  }

  // --------------------------------------------------------- turn-based mode
  /** The intro card is done: real-time play starts, or the first turn's planning. */
  private beginPlay() {
    this.centerTilt();
    if (this.turnMode) {
      this.startPlan();
    } else {
      this.phase = 'play';
      this.physics.world.resume();
      sfx.lock();
    }
  }

  /** The intro card asks the player to hold steady: take that grip as level. */
  private centerTilt() {
    if (IS_TOUCH && tilt.active && this.localRole !== 'devil') tilt.center();
  }

  private startPlan() {
    this.phase = 'plan';
    this.physics.world.pause();
    this.plan.clear();
    this.plan.turn++;
    this.planLeftMs = CONFIG.PLAN_TIME_MS;
    this.autoGoMs = -1;
    if (this.plan.turn > 1) this.devil.energy = Math.min(CONFIG.ENERGY_MAX, this.devil.energy + CONFIG.TURN_ENERGY);
  }

  private startExec() {
    if (this.phase !== 'plan') return;
    this.plan.lock();
    this.plan.index = 0;
    this.phase = 'play';
    this.execMs = 0;
    this.autoGoMs = -1;
    this.physics.world.resume();
    this.planG.clear();
    sfx.lock();
  }

  /**
   * The world is frozen while planning, so rhythm platforms can't be read by
   * watching: above each one, a dot per planned step shows if it'll be solid then.
   */
  private drawBlinkTimeline(g: Phaser.GameObjects.Graphics) {
    const T = CONFIG.TILE;
    for (const bl of this.level.def.blink) {
      const cells = this.level.propCells.get(bl.g);
      if (!cells?.length) continue;
      const c0 = Math.min(...cells.map((p) => p.c));
      const c1 = Math.max(...cells.map((p) => p.c));
      const r0 = Math.min(...cells.map((p) => p.r));
      const cx = ((c0 + c1 + 1) / 2) * T;
      const y = r0 * T - 9;
      const n = CONFIG.PLAN_STEPS;
      const w = n * 9;
      g.fillStyle(0x05060b, 0.75).fillRoundedRect(cx - w / 2 - 5, y - 6, w + 10, 12, 6);
      for (let k = 0; k < n; k++) {
        const t = this.gameTime + (k + 0.5) * CONFIG.STEP_MS;
        const phase = (((t + bl.phase) % bl.period) + bl.period) % bl.period;
        const solid = phase < bl.on;
        const x = cx - w / 2 + 4.5 + k * 9;
        if (solid) g.fillStyle(COLORS.good, 1).fillCircle(x, y, 3);
        else g.lineStyle(1.5, COLORS.danger, 0.9).strokeCircle(x, y, 2.6);
      }
    }
  }

  /** The in-game menu (ESC, or the pause button on a touchscreen). */
  openMenu() {
    if (this.scene.isActive('Menu') || this.scene.isPaused()) return;
    if (!net.online) this.scene.pause(); // online the other device keeps playing
    this.scene.launch('Menu');
    this.scene.bringToTop('Menu');
  }

  /** Plan keys: queue a step, Backspace undoes, Enter plays the turn now. */
  private onPlanKey(e: KeyboardEvent) {
    if (e.repeat) return;
    const step = KEY_TO_STEP[e.code];
    if (step) this.planAction(step);
    else if (e.code === 'Backspace') this.planAction('undo');
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') this.planAction('go');
  }

  /** A plan input from the keyboard or the touch buttons. */
  planAction(a: Step | 'undo' | 'go') {
    if (this.phase !== 'plan' || this.localRole === 'devil') return;
    if (a === 'go') {
      if (this.mirror) this.sendPlan(true);
      else this.startExec();
      return;
    }
    const changed = a === 'undo' ? this.plan.pop() : this.plan.push(a);
    if (!changed) return;
    sfx.select();
    if (this.mirror) this.sendPlan(false);
    else this.onPlanChanged();
  }

  private onPlanChanged() {
    this.autoGoMs = this.plan.full ? CONFIG.PLAN_AUTO_GO_MS : -1;
  }

  /** Online guest runner: the host holds the authoritative plan. */
  private sendPlan(go: boolean) {
    const s = this.plan.toString();
    if (s === this.sentPlan && !go) return;
    this.sentPlan = s;
    net.send({ t: 'input', k: 'plan', s, go });
  }

  /** Dotted guess at where the plan goes (runner's view only). */
  private drawPlanPreview() {
    const g = this.planG;
    g.clear();
    if (!this.turnMode || this.phase !== 'plan' || this.localRole === 'devil') return;
    this.drawBlinkTimeline(g);
    if (!this.plan.steps.length) return;
    const b = this.runner.body;
    const { points, marks } = predictPath(
      this.plan.steps,
      { x: this.runner.sprite.x, y: this.runner.sprite.y, vx: b.velocity.x, vy: b.velocity.y },
      (c, r) => this.level.isSolidCell(c, r) || this.tricks.occupies(c, r),
    );
    points.forEach((p, i) => {
      if (i % 2) g.fillStyle(COLORS.runner, 0.55).fillCircle(p.x, p.y, 2);
    });
    marks.forEach((m, i) => {
      g.lineStyle(2, COLORS.runner, 0.8).strokeCircle(m.x, m.y, 7);
      g.fillStyle(COLORS.runner, 0.9).fillCircle(m.x, m.y, 2.5);
      if (i === marks.length - 1) {
        g.lineStyle(1.5, COLORS.runner, 0.45).strokeRoundedRect(m.x - CONFIG.RUNNER_W / 2, m.y - CONFIG.RUNNER_H / 2, CONFIG.RUNNER_W, CONFIG.RUNNER_H, 4);
      }
    });
  }

  /** The runner sees where the devil sees them. */
  private updateEcho() {
    const s = this.devil.ghostSample;
    const show = CONFIG.SHOW_RUNNER_ECHO && s.visible && this.phase === 'play';
    this.echo.setVisible(show);
    if (show) this.echo.setPosition(s.x, s.y);
  }

  private tickClock(delta: number) {
    const before = Math.ceil(this.timeLeftMs / 1000);
    this.timeLeftMs = Math.max(0, this.timeLeftMs - delta);
    const after = Math.ceil(this.timeLeftMs / 1000);
    if (after !== before && after <= CONFIG.TIMER_WARN_S && after > 0) sfx.clockWarn();
    if (this.timeLeftMs <= 0) this.timeUp();
  }

  private timeUp() {
    this.setFreezeFx(false);
    this.phase = 'timeup';
    this.stateTimer = CONFIG.LEVEL_CLEAR_DELAY_MS;
    this.runner.body.setVelocity(0, 0);
    this.runner.body.setAllowGravity(false);
    this.runnerCam.shake(300, 0.006);
    sfx.timeUp();
  }

  private recordSample() {
    const s = this.runner.sprite;
    this.buffer.push({ t: this.gameTime, x: s.x, y: s.y, visible: this.phase !== 'dead', frozen: this.runner.stunned });
  }

  private respawn() {
    this.runner.respawn();
    this.tricks.reset();
    this.traps.newRun(this.gameTime);
    this.inputs.clear();
    this.inDesync = false;
    this.wasDesync = false;
    this.recordSample();
    if (this.turnMode) this.startPlan();
    else this.phase = 'play';
  }

  /** A spring hit the runner: launched, controls lost briefly ("frame dropped"). */
  private onKnock(dir: number) {
    if (this.runner.stunned) return;
    this.devilAssistUntil = this.gameTime + CONFIG.DEVIL_ASSIST_MS;
    this.runner.knock(dir);
    this.setFreezeFx(true);
    sfx.freeze();
  }

  /**
   * Desaturated "paused frame" look on the runner view. Camera post-FX ignore
   * the `active` flag, so the effect is added/removed instead of toggled.
   */
  private setFreezeFx(on: boolean) {
    const fx = this.runnerCam.postFX;
    if (!fx) return;
    if (on && !this.freezeFx) {
      this.freezeFx = fx.addColorMatrix();
      this.freezeFx.grayscale(1);
      this.freezeFx.brightness(0.85, true);
    } else if (!on && this.freezeFx) {
      fx.remove(this.freezeFx as unknown as Phaser.FX.Controller); // typings miss the Controller base
      this.freezeFx = undefined;
    }
  }

  get isFrozen(): boolean {
    return this.runner.stunned;
  }

  /** World → screen position as seen through a camera (for HUD overlays). */
  toScreen(cam: Phaser.Cameras.Scene2D.Camera, x: number, y: number): { x: number; y: number } {
    return { x: (x - cam.scrollX) * cam.zoom + cam.x, y: (y - cam.scrollY) * cam.zoom + cam.y };
  }

  /** Death / goal checks. */
  private checkOutcome() {
    const b = this.runner.getBounds();
    if (b.top > DERIVED.LEVEL_H + CONFIG.FALL_DEATH_MARGIN) this.die('FELL');
    else if (this.level.hitsHazard(b)) this.die('SPIKED');
    else if (!this.tricks.doorMoving && this.level.reachedDoor(b)) this.clearLevel();
  }

  /** A devil crumble took out a floor tile: if it was under the runner, a fall now is the devil's kill. */
  private onCrumbled(c: number, r: number) {
    const b = this.runner.getBounds();
    const T = CONFIG.TILE;
    const near = b.right > c * T - T && b.left < c * T + 2 * T && b.bottom > r * T - 2 * T && b.top < r * T + T;
    if (near) this.devilAssistUntil = this.gameTime + CONFIG.DEVIL_ASSIST_MS;
  }

  /** `byDevil`: a devil trap did it directly (a level hazard right after a devil assist also counts). */
  die(reason: string, byDevil = false) {
    if (this.phase !== 'play') return;
    this.setFreezeFx(false);
    this.phase = 'dead';
    this.deaths++;
    this.lastDeathReason = reason;
    this.lastDeathByDevil = byDevil || this.gameTime < this.devilAssistUntil;
    this.devilAssistUntil = -Infinity;
    if (this.lastDeathByDevil) {
      this.devilKills++;
      this.snipedFx(this.runner.sprite.x, this.runner.sprite.y);
    }
    this.deathAt = this.time.now;
    this.stateTimer = CONFIG.RESPAWN_DELAY_MS;
    const { x, y } = this.runner.sprite;
    this.burst.explode(40, x, Math.min(y, DERIVED.LEVEL_H - 4));
    this.runner.setShown(false);
    this.runner.stunMs = 0;
    this.runner.body.setVelocity(0, 0);
    this.runner.body.setAllowGravity(false);
    this.runnerCam.shake(220, 0.012);
    this.runnerCam.flash(120, 255, 60, 90);
    sfx.death();
  }

  /** Runner view: the devil got them. */
  private snipedFx(x: number, y: number) {
    snipeFx(this, x, y, COLORS.devil, 'SNIPED BY THE DEVIL', (o) => this.devilCam.ignore(o));
  }

  private clearLevel() {
    this.setFreezeFx(false);
    this.phase = 'clear';
    this.stateTimer = CONFIG.LEVEL_CLEAR_DELAY_MS;
    this.runner.body.setVelocity(0, 0);
    this.runner.body.setAllowGravity(false);
    this.runnerCam.flash(200, 255, 220, 120);
    sfx.win();
  }

  /** Grid, soft glows and specks over each camera's own background colour. */
  private drawBackdrop() {
    const { LEVEL_W, LEVEL_H } = DERIVED;
    const T = CONFIG.TILE;
    const g = this.add.graphics().setDepth(-10);
    softGlow(g, LEVEL_W * 0.25, LEVEL_H * 0.3, LEVEL_W * 0.6, LEVEL_H * 0.8, COLORS.accent, 0.05);
    softGlow(g, LEVEL_W * 0.75, LEVEL_H * 0.45, LEVEL_W * 0.55, LEVEL_H * 0.9, COLORS.desync, 0.05);
    g.lineStyle(1, COLORS.grid, 0.55);
    for (let x = 0; x <= LEVEL_W; x += T) g.lineBetween(x, 0, x, LEVEL_H);
    for (let y = 0; y <= LEVEL_H; y += T) g.lineBetween(0, y, LEVEL_W, y);
    g.lineStyle(1, 0x1f2542, 0.7);
    for (let x = 0; x <= LEVEL_W; x += T * 4) g.lineBetween(x, 0, x, LEVEL_H);
    for (let y = 0; y <= LEVEL_H; y += T * 4) g.lineBetween(0, y, LEVEL_W, y);
    // specks (seeded, so every level looks stable)
    const rnd = new Phaser.Math.RandomDataGenerator([`frame-${this.levelIndex}`]);
    for (let i = 0; i < 90; i++) {
      g.fillStyle(0xb8c4ff, rnd.realInRange(0.04, 0.16)).fillCircle(rnd.between(0, LEVEL_W), rnd.between(0, LEVEL_H), rnd.realInRange(0.6, 1.6));
    }
    // darker toward the floor
    g.fillGradientStyle(0x000000, 0x000000, 0x000000, 0x000000, 0, 0, 0.35, 0.35).fillRect(0, LEVEL_H * 0.5, LEVEL_W, LEVEL_H * 0.5);
    // bake it: a Graphics is re-tessellated every frame for every camera, a texture isn't
    const rt = this.add.renderTexture(0, 0, LEVEL_W, LEVEL_H).setOrigin(0).setDepth(-10);
    rt.draw(g);
    g.destroy();
  }
}
