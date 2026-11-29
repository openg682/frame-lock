/**
 * FRAME LOCK — every tuning value lives here.
 * Change numbers in CONFIG; DERIVED values are computed from them.
 */
export const CONFIG = {
  // ---------------------------------------------------------------- layout
  /** Tile size in pixels. */
  TILE: 32,
  /** Level width / height in tiles. */
  COLS: 40,
  ROWS: 18,
  /** Full canvas size. Views sit on top, HUD strip below. */
  GAME_W: 1280,
  GAME_H: 720,
  /** Arcade physics step rate. */
  PHYSICS_FPS: 60,
  /** Largest frame delta we accept (ms) — avoids jumps after tab switches. */
  MAX_FRAME_DELTA_MS: 50,

  // -------------------------------------------------------------- runner
  RUNNER_W: 20,
  RUNNER_H: 26,
  /** Top running speed (px/s). */
  RUN_SPEED: 220,
  /** Acceleration on the ground / in the air (px/s²). */
  RUN_ACCEL: 3400,
  AIR_ACCEL: 2400,
  /** Deceleration when no direction is held on the ground. */
  RUN_DECEL: 4400,
  /** Acceleration multiplier when pushing against your current motion (snappy turnarounds). */
  TURN_BOOST: 1.8,
  /** In the air with no direction held, slow down at AIR_ACCEL × this. */
  AIR_DRAG: 0.5,
  /** Apex of a full (held) jump, in tiles. */
  JUMP_HEIGHT_TILES: 3,
  GRAVITY: 2000,
  MAX_FALL_SPEED: 900,
  /** Releasing jump while rising multiplies vertical speed by this. */
  JUMP_CUT: 0.45,
  /** Grace after walking off a ledge during which jump still works (ms). */
  COYOTE_MS: 90,
  /** A jump pressed this long before landing still fires (ms). */
  JUMP_BUFFER_MS: 110,

  // ------------------------------------------------- out-of-sync mechanics
  /** Input lag inside desync zones (ms). */
  DESYNC_INPUT_LAG_MS: 150,
  /** The runner sees their own delayed echo — exactly what the devil sees. */
  SHOW_RUNNER_ECHO: true,
  ECHO_ALPHA: 0.32,

  // ------------------------------------------------- mobile: tilt and touch
  /**
   * Tilt sensitivity levels (LOW / MEDIUM / HIGH): degrees ignored around level
   * (dead zone) and degrees at which the runner reaches full speed.
   */
  TILT_LEVELS: [
    { name: 'LOW', dead: 3, full: 14 },
    { name: 'MEDIUM', dead: 2, full: 9 },
    { name: 'HIGH', dead: 1.5, full: 6 },
  ],
  /** Default sensitivity level (index into TILT_LEVELS). */
  TILT_DEFAULT_LEVEL: 1,
  /** >1 gives finer control near the centre (axis = k^curve); 1 is linear. */
  TILT_CURVE: 1.1,
  /** Low-pass factor per motion event (~60 Hz): higher reacts faster, lower is steadier. */
  TILT_SMOOTHING: 0.45,
  /** Tilt up past this (degrees) to jump; hold it for a higher jump. */
  TILT_JUMP_DEG: 12,
  /** ...and come back under this before it can jump again. */
  TILT_JUMP_RELEASE_DEG: 6,
  /** Calibration: how far (degrees) to tilt right before the direction is learned. */
  TILT_LEARN_DEG: 9,
  /** Devil on a touchscreen: tap a tile, then tap it again within this long to place (ms). */
  TAP_CONFIRM_MS: 2500,

  // ------------------------------------------------------ turn-based mode
  /** Steps the runner plans per turn. */
  PLAN_STEPS: 5,
  /** Length of one planned step when the turn plays (ms). */
  STEP_MS: 300,
  /** Planning time per turn (ms); unfilled steps become WAIT. */
  PLAN_TIME_MS: 15000,
  /** Once all steps are planned, the turn plays after this beat (ms) unless you undo. */
  PLAN_AUTO_GO_MS: 650,
  /** Devil energy granted at the start of every turn (no time regen in this mode). */
  TURN_ENERGY: 2,

  // ---------------------------------------------------------------- flow
  /** Level intro card before play starts (ms). */
  INTRO_MS: 1600,
  RESPAWN_DELAY_MS: 700,
  LEVEL_CLEAR_DELAY_MS: 1400,
  /** How far below the level the runner must fall to die (px). */
  FALL_DEATH_MARGIN: 24,

  // --------------------------------------------------------------- devil
  /** How far behind (ms) the devil's view of the runner is. */
  DEVIL_DELAY_MS: 500,
  /** Debug keys [ and ] adjust the delay live within this range. */
  DEVIL_DELAY_MIN_MS: 0,
  DEVIL_DELAY_MAX_MS: 3000,
  DEVIL_DELAY_STEP_MS: 250,
  /** Devil energy: max, regen per second, starting amount. */
  ENERGY_MAX: 6,
  ENERGY_REGEN_PER_S: 1,
  ENERGY_START: 3,
  /** Minimum time between two trap placements (reload). */
  PLACE_COOLDOWN_MS: 1200,
  /** Each devil trap replays on the runner's next this-many runs, at the same moment into the run. */
  TRAP_REPLAY_RUNS: 2,
  /** A replay blocked by the fairness rules keeps trying for this long (ms), then is skipped. */
  TRAP_REPLAY_PATIENCE_MS: 1500,
  /** A death this soon after a devil spring knock or crumble under the runner counts as a devil kill. */
  DEVIL_ASSIST_MS: 1500,
  /** Ghost trail length (samples) drawn on the devil view. */
  GHOST_TRAIL: 6,

  // ------------------------------------------- fairness: no impossible levels
  /** At most this many devil traps arming/active at once. */
  MAX_ACTIVE_TRAPS: 3,
  /** No traps within this many tiles of the spawn / the door. */
  SAFE_RADIUS_SPAWN: 3,
  SAFE_RADIUS_DOOR: 2,
  /** After a trap ends, its tile can't be trapped again for this long (ms). */
  CELL_RETRAP_MS: 2500,
  /** Spring knock: velocity and how long controls are lost (ms). */
  KNOCK_VX: 420,
  KNOCK_VY: 300,
  KNOCK_STUN_MS: 280,

  // --------------------------------------------------------------- match
  /** Runner points for clearing a level. */
  SCORE_CLEAR: 500,
  /** Runner points per second left on the clock when clearing. */
  SCORE_PER_SECOND_LEFT: 10,
  /** Devil points per runner death caused by a devil trap ("sniped"). */
  SCORE_DEVIL_KILL: 150,
  /** Devil points per runner death to the level itself. */
  SCORE_LEVEL_DEATH: 50,
  /** Devil points if the runner runs out of time. */
  SCORE_TIMEOUT: 300,
  /** Seconds left at which the timer starts beeping. */
  TIMER_WARN_S: 5,
  /** Ignore input on the scoreboard for this long (stops accidental skips). */
  SCOREBOARD_INPUT_DELAY_MS: 700,

  // -------------------------------------------------------------- online
  /** Relay server port (server/server.mjs). */
  NET_PORT: 8787,
  /** Host → guest state snapshots per second. */
  SNAPSHOT_HZ: 30,
  PING_INTERVAL_MS: 1000,

  // --------------------------------------------------------------- audio
  MASTER_VOLUME: 0.35,
  /** Music level under the master volume (sound effects stay at 1). */
  MUSIC_VOLUME: 0.5,
  /** Turn-based music tempo: an eighth note lasts exactly one planned step (60 / bpm / 2 = STEP_MS). */
  TURN_BPM: 100,
} as const;

/** Values that can change while the game runs (debug keys). */
export const RUNTIME = {
  devilDelayMs: CONFIG.DEVIL_DELAY_MS as number,
  debug: false,
};

export type TrapType = 'spike' | 'crumble' | 'block' | 'spring' | 'double';
export const TRAP_ORDER: TrapType[] = ['spike', 'crumble', 'block', 'spring', 'double'];

/** Trap tuning: arm delay and active time in ms; cost is devil energy. */
export const TRAPS = {
  spike: { name: 'SPIKE', cost: 2, armMs: 600, activeMs: 1800 },
  crumble: { name: 'CRUMBLE', cost: 2, armMs: 500, activeMs: 2200 },
  block: { name: 'FALL BLOCK', cost: 3, armMs: 400, activeMs: 1800 },
  spring: { name: 'SPRING', cost: 2, armMs: 500, activeMs: 2500 },
  /** Two fall blocks side by side; costs a full energy bar. */
  double: { name: '2-BLOCK', cost: 6, armMs: 400, activeMs: 1800 },
} as const satisfies Record<TrapType, { name: string; cost: number; armMs: number; activeMs: number }>;

const jumpHeightPx = CONFIG.JUMP_HEIGHT_TILES * CONFIG.TILE;

export const DERIVED = {
  /** Level size in world pixels. */
  LEVEL_W: CONFIG.COLS * CONFIG.TILE,
  LEVEL_H: CONFIG.ROWS * CONFIG.TILE,
  /** Screen y where the views end and the HUD begins. */
  HUD_Y: CONFIG.ROWS * CONFIG.TILE,
  /** Width of one half in local split-screen. */
  SPLIT_W: CONFIG.GAME_W / 2,
  /** v0 = sqrt(2 g h) */
  JUMP_VELOCITY: Math.sqrt(2 * CONFIG.GRAVITY * jumpHeightPx),
} as const;

export const COLORS = {
  bg: 0x0b0c16,
  grid: 0x161a2e,
  tile: 0x262a44,
  tileEdge: 0x5a63a8,
  tileShadow: 0x181b2e,
  prop: 0x2e2a4e,
  propEdge: 0x7d72c8,
  runner: 0x3ef0ff,
  runnerFrozen: 0xb8c4d6,
  door: 0xffd23e,
  spike: 0xff4d6d,
  desync: 0xb46bff,
  hudBg: 0x0a0b12,
  hudLine: 0x2c3157,
  /** UI panels */
  panel: 0x10121f,
  panelHi: 0x181b2d,
  panelEdge: 0x2a2f4d,
  screenBg: 0x07080f,
  good: 0x5dff9a,
  text: 0xe8ecff,
  dim: 0x5a6088,
  accent: 0x3ef0ff,
  danger: 0xff4d6d,
  devil: 0xff3e8a,
  ghost: 0xff3e8a,
  energy: 0xffb03e,
  trap: {
    spike: 0xff4d6d,
    crumble: 0xc48a4a,
    block: 0x9aa3c8,
    spring: 0x6dff8a,
    double: 0xc89bff,
  } as Record<TrapType, number>,
} as const;

export const FONT = 'ui-monospace, Menlo, Consolas, "Courier New", monospace';
