import Phaser from 'phaser';
import { CONFIG, COLORS, DERIVED } from '../config';
import type { Level } from '../systems/Level';
import type { InputState, JumpPress } from '../systems/RunnerInput';
import { sfx } from '../systems/Sfx';

const approach = (v: number, target: number, step: number) =>
  v < target ? Math.min(v + step, target) : Math.max(v - step, target);

/**
 * Real-time platformer controller: acceleration, coyote time, jump buffering
 * and variable jump height. Arcade physics integrates; we only steer velocity.
 */
export class Runner {
  /** Physics object (never drawn: scaling it would resize the body). */
  readonly sprite: Phaser.Physics.Arcade.Image;
  readonly body: Phaser.Physics.Arcade.Body;
  /** What players see; squashes and stretches freely. */
  readonly view: Phaser.GameObjects.Image;
  /** Knocked by a spring: no control until this runs out (ms). */
  stunMs = 0;

  private dust: Phaser.GameObjects.Particles.ParticleEmitter;
  private coyote = 0;
  private buffer = 0;
  /** The buffered press was made while grounded (a late, desynced press still jumps). */
  private bufferedGrounded = false;
  private prevJump = false;
  private wasGround = true;
  private shown = true;
  private readonly bounds = new Phaser.Geom.Rectangle();

  constructor(scene: Phaser.Scene, private level: Level) {
    this.sprite = scene.physics.add.image(level.spawn.x, level.spawn.y, 'runner');
    this.body = this.sprite.body as Phaser.Physics.Arcade.Body;
    this.body.setSize(CONFIG.RUNNER_W, CONFIG.RUNNER_H);
    this.body.setMaxVelocity(1000, CONFIG.MAX_FALL_SPEED);
    this.body.setCollideWorldBounds(true);
    this.sprite.setVisible(false);
    this.view = scene.add.image(level.spawn.x, level.spawn.y, 'runner').setDepth(10);
    this.dust = scene.add.particles(0, 0, 'pixel', {
      speed: { min: 20, max: 70 },
      angle: { min: 180, max: 360 },
      lifespan: 280,
      scale: { start: 1, end: 0 },
      alpha: { start: 0.7, end: 0 },
      tint: 0xb8c4d6,
      emitting: false,
    });
    this.dust.setDepth(9);
  }

  /** Everything this runner draws (the devil camera ignores all of it). */
  get objects(): Phaser.GameObjects.GameObject[] {
    return [this.sprite, this.view, this.dust];
  }

  get onGround(): boolean {
    return this.body.blocked.down || this.body.touching.down;
  }

  get stunned(): boolean {
    return this.stunMs > 0;
  }

  getBounds(): Phaser.Geom.Rectangle {
    const b = this.body;
    return this.bounds.setTo(b.x, b.y, b.width, b.height);
  }

  /** Can a jump start right now (on the ground or within coyote time)? */
  get canJump(): boolean {
    return this.onGround || this.coyote > 0;
  }

  /**
   * Steer for this frame. Physics has already stepped.
   * `input` is the held state in effect; `press` is a jump press arriving now
   * (possibly late, from a desync zone). A press made while grounded still
   * jumps when it arrives, even mid-air: the body answers late.
   */
  update(dtMs: number, input: InputState, press: JumpPress | null) {
    const dt = dtMs / 1000;
    const ground = this.onGround;
    this.coyote = ground ? CONFIG.COYOTE_MS : this.coyote - dtMs;
    if (press) {
      this.buffer = CONFIG.JUMP_BUFFER_MS;
      this.bufferedGrounded = press.grounded;
    } else {
      this.buffer -= dtMs;
    }

    if (ground && !this.wasGround) {
      this.squash(1.25, 0.75, 140);
      this.dust.explode(6, this.sprite.x, this.body.bottom);
      sfx.step();
    }
    this.wasGround = ground;

    if (this.stunMs > 0) {
      this.stunMs -= dtMs;
      if (this.stunMs <= 0) this.view.clearTint();
      this.prevJump = input.jump;
      return;
    }

    // horizontal
    const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    // tilt gives an analog speed; keys give full speed
    const speed = input.axis !== undefined && dir !== 0 ? Math.abs(input.axis) * CONFIG.RUN_SPEED : CONFIG.RUN_SPEED;
    const vx = this.body.velocity.x;
    let accel: number;
    if (dir !== 0) {
      accel = ground ? CONFIG.RUN_ACCEL : CONFIG.AIR_ACCEL;
      if (vx * dir < 0) accel *= CONFIG.TURN_BOOST; // reversing: snap around, on the ground or mid-jump
    } else {
      accel = ground ? CONFIG.RUN_DECEL : CONFIG.AIR_ACCEL * CONFIG.AIR_DRAG;
    }
    this.body.setVelocityX(approach(vx, dir * speed, accel * dt));
    if (dir) this.view.setFlipX(dir < 0);

    // jump (buffered + coyote)
    if (this.buffer > 0 && (this.coyote > 0 || this.bufferedGrounded)) {
      this.body.setVelocityY(-DERIVED.JUMP_VELOCITY);
      this.buffer = 0;
      this.bufferedGrounded = false;
      this.coyote = 0;
      this.squash(0.8, 1.25, 160);
      sfx.jump();
    }
    // variable height: let go early to hop
    if (!input.jump && this.prevJump && this.body.velocity.y < 0) {
      this.body.setVelocityY(this.body.velocity.y * CONFIG.JUMP_CUT);
    }
    this.prevJump = input.jump;
  }

  /** Launched sideways by a spring; controls return after KNOCK_STUN_MS. */
  knock(dir: number) {
    this.body.setVelocity(dir * CONFIG.KNOCK_VX, -CONFIG.KNOCK_VY);
    this.stunMs = CONFIG.KNOCK_STUN_MS;
    this.coyote = 0;
    this.view.setTint(COLORS.runnerFrozen);
  }

  setShown(on: boolean) {
    this.shown = on;
    this.view.setVisible(on);
  }

  /** Call once per frame after physics. */
  syncView() {
    this.view.setPosition(this.sprite.x, this.sprite.y + (CONFIG.RUNNER_H * (1 - this.view.scaleY)) / 2);
    this.view.setVisible(this.shown);
  }

  private squash(sx: number, sy: number, ms: number) {
    const tweens = this.view.scene.tweens;
    tweens.killTweensOf(this.view);
    this.view.setScale(sx, sy);
    tweens.add({ targets: this.view, scaleX: 1, scaleY: 1, duration: ms, ease: 'Quad.Out' });
  }

  respawn() {
    this.stunMs = 0;
    this.coyote = 0;
    this.buffer = 0;
    this.bufferedGrounded = false;
    this.prevJump = true;
    this.wasGround = true;
    this.body.setAllowGravity(true);
    this.body.reset(this.level.spawn.x, this.level.spawn.y);
    this.view.clearTint().setScale(1);
    this.setShown(true);
  }
}
