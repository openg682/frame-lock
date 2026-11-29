/**
 * Handmade levels, 40 x 18 tiles each (an even count, so both players run equally often).
 *
 *   #  solid tile          ^  spike
 *   P  runner spawn        G  goal door (stands on the tile below)
 *   a–z  trick pieces: look like normal tiles until a trick moves them
 *   1–9  hidden spikes: invisible until a trick reveals them
 *   .  empty
 *
 * Tricks are the level's own surprises. Neither player is warned, but they
 * fire at the same spot every time (and reset when the runner dies), so the
 * runner can learn them.
 */
export type TrickAction =
  /** Move a group by (dx, dy) tiles over ms (a digit group moves hidden spikes). `crush`: kills the runner it lands on. */
  | { do: 'slide'; g: string; dx: number; dy: number; ms: number; delay?: number; crush?: boolean }
  | { do: 'drop'; g: string; delay?: number }
  | { do: 'vanish'; g: string; delay?: number }
  | { do: 'appear'; g: string; delay?: number }
  | { do: 'spikes'; g: string; delay?: number }
  /** Move the door to (dx, dy) tiles from its map spot. `arc`: fly there in an arc this many tiles high. */
  | { do: 'door'; dx: number; dy: number; ms: number; delay?: number; arc?: number };

export interface Trick {
  /** Tile rect [c0, r0, c1, r1] (inclusive) the runner touches to fire it, once per life. */
  zone: [number, number, number, number];
  /** Only armed once the trick at this index has fired. */
  after?: number;
  /** Re-arms this long (ms) after firing, once the runner has left the zone (lifts you can ride again). */
  rearmMs?: number;
  actions: TrickAction[];
}

/**
 * A trick group that blinks solid / ghost on a fixed rhythm: solid while
 * (levelTime + phase) % period < on, so its solid window starts at period - phase.
 */
export interface Blink {
  g: string;
  period: number;
  on: number;
  phase: number;
}

export interface LevelDef {
  name: string;
  /** Runner time limit (real seconds). */
  timeLimitSec: number;
  rows: string[];
  tricks: Trick[];
  /** Tile rects where the runner's controls lag (DESYNC_INPUT_LAG_MS). */
  desync: [number, number, number, number][];
  blink: Blink[];
}

export const LEVELS: LevelDef[] = [
  {
    name: 'FIRST FRAME',
    timeLimitSec: 75,
    rows: [
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '.P...#................#.......11.....G..',
      '#########aaa...#########################',
      '############...#########################',
    ],
    tricks: [
      // The floor right before the pit gives way under you.
      { zone: [9, 12, 11, 15], actions: [{ do: 'vanish', g: 'a', delay: 250 }] },
      // Spikes spring out of the floor as you approach.
      { zone: [27, 12, 28, 15], actions: [{ do: 'spikes', g: '1' }] },
      // The door hops up two tiles: jump into it.
      { zone: [34, 12, 35, 15], actions: [{ do: 'door', dx: 0, dy: -2, ms: 500 }] },
    ],
    desync: [[17, 9, 25, 15]],
    blink: [],
  },
  {
    name: 'DOUBLE TAKE',
    timeLimitSec: 75,
    rows: [
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '......................................G.',
      '...................###..ccc..2.....#####',
      '.............bbbb............####.......',
      '.P.....####.............................',
      '######..................................',
      '######^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^',
    ],
    tricks: [
      // Stand on it and it sinks toward the spikes.
      { zone: [24, 10, 26, 12], actions: [{ do: 'slide', g: 'c', dx: 0, dy: 1, ms: 700, delay: 250 }] },
      // A spike pops up on the near edge of the next platform: jump long.
      { zone: [27, 9, 29, 15], actions: [{ do: 'spikes', g: '2' }] },
    ],
    desync: [[35, 7, 39, 12]],
    blink: [{ g: 'b', period: 2000, on: 1300, phase: 0 }],
  },
  {
    name: 'CROSSFADE',
    timeLimitSec: 90,
    rows: [
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '....................d...................',
      '........................................',
      '......................................G.',
      '.....................................###',
      '........................................',
      '................................###.....',
      '..................###...................',
      '............................###.........',
      '...............##......###..............',
      '........................................',
      '...........##...........................',
      '.P..............................3.......',
      '###########^^^^^^^^^^^^^^^^^############',
      '########################################',
    ],
    tricks: [
      // A block drops onto the next platform: land beside it, not under it.
      { zone: [15, 9, 16, 11], actions: [{ do: 'drop', g: 'd', delay: 350 }] },
      // Jumping for the top? The door drops to the ground floor. Back down you go.
      { zone: [35, 3, 36, 6], actions: [{ do: 'door', dx: 0, dy: 9, ms: 700, delay: 100 }] },
      // Nearly at it... it runs left past you, and a spike springs up between you.
      {
        zone: [34, 11, 37, 15],
        after: 1,
        actions: [
          { do: 'door', dx: -9, dy: 9, ms: 650 },
          { do: 'spikes', g: '3', delay: 350 },
        ],
      },
    ],
    desync: [[21, 5, 26, 11]],
    blink: [],
  },
  {
    name: 'OUT OF SYNC',
    timeLimitSec: 90,
    rows: [
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '....................................4.G.',
      '....................................####',
      '...........................h............',
      '...........................h.....ii.....',
      '............fff.......####..####........',
      '.P.....eee.......ggg....................',
      '#####...................................',
      '#####^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^',
    ],
    tricks: [
      // A wall rises out of nowhere: hop it.
      { zone: [22, 11, 25, 13], actions: [{ do: 'appear', g: 'h', delay: 300 }] },
      // The little platform is a lift.
      { zone: [33, 10, 34, 12], actions: [{ do: 'slide', g: 'i', dx: 0, dy: -2, ms: 900, delay: 150 }] },
      // ...and the landing spot grows a spike while you ride.
      { zone: [33, 8, 34, 10], actions: [{ do: 'spikes', g: '4' }] },
    ],
    desync: [[11, 8, 20, 14]],
    // staggered beat: e, then f 650ms later, then g 650ms after that
    blink: [
      { g: 'e', period: 2000, on: 1200, phase: 0 },
      { g: 'f', period: 2000, on: 1200, phase: 1350 },
      { g: 'g', period: 2000, on: 1200, phase: 700 },
    ],
  },
  {
    name: 'LOOSE FLOOR',
    timeLimitSec: 80,
    rows: [
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '......................bbb...............',
      '......................bbb...............',
      '........................................',
      '........................................',
      '........................................',
      '.P..........................11.......G..',
      '############aaaccc######################',
      '############aaaccc######################',
    ],
    tricks: [
      // The floor ahead slides away into the dark: jump the hole it leaves...
      { zone: [9, 12, 10, 15], actions: [{ do: 'slide', g: 'a', dx: 0, dy: 4, ms: 450 }] },
      // ...except the floor past it slides left into the gap, and the hole moves right.
      { zone: [11, 12, 11, 15], actions: [{ do: 'slide', g: 'c', dx: -3, dy: 0, ms: 380, delay: 60 }] },
      // A ceiling block slams down when you walk under it, then rises again.
      {
        zone: [21, 12, 25, 15],
        actions: [
          { do: 'slide', g: 'b', dx: 0, dy: 4, ms: 260, delay: 220, crush: true },
          { do: 'slide', g: 'b', dx: 0, dy: -4, ms: 700, delay: 1100 },
        ],
      },
      { zone: [25, 12, 26, 15], actions: [{ do: 'spikes', g: '1' }] },
      // Almost there... the door runs back past you, to the far side of the spikes.
      { zone: [34, 12, 35, 15], actions: [{ do: 'door', dx: -12, dy: 0, ms: 750 }] },
    ],
    desync: [],
    blink: [],
  },
  {
    name: 'STAIRWAY',
    timeLimitSec: 90,
    rows: [
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '......................................G.',
      '....................................####',
      '........................................',
      '.................................##.....',
      '...................5....................',
      '................cccc..###...ddd.........',
      '........................................',
      '............bbb.........................',
      '........................................',
      '........aaa.............................',
      '.P......................................',
      '#######.................................',
      '#######^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^',
    ],
    tricks: [
      // Each step crumbles shortly after you land on it: keep climbing.
      { zone: [8, 11, 10, 13], actions: [{ do: 'vanish', g: 'a', delay: 450 }] },
      { zone: [12, 9, 14, 11], actions: [{ do: 'vanish', g: 'b', delay: 450 }] },
      // ...and the third one grows a spike on its far end: jump before you reach it.
      { zone: [16, 7, 19, 9], actions: [{ do: 'vanish', g: 'c', delay: 450 }, { do: 'spikes', g: '5', delay: 80 }] },
      // The next platform lifts out of reach as you approach, then comes back.
      {
        zone: [23, 6, 25, 9],
        actions: [
          { do: 'slide', g: 'd', dx: 0, dy: -2, ms: 350, delay: 100 },
          { do: 'slide', g: 'd', dx: 0, dy: 2, ms: 500, delay: 1500 },
        ],
      },
    ],
    desync: [[26, 4, 31, 9]],
    blink: [],
  },
  {
    name: 'COPYCAT',
    timeLimitSec: 90,
    rows: [
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '..................................1..G..',
      '..................................######',
      '.................2....hhh...............',
      '.P.....eee..fff..ggg....................',
      '######..................................',
      '######^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^',
    ],
    tricks: [
      // Stand on the little platform: it carries you right, through the desync zone.
      { zone: [22, 11, 24, 13], actions: [{ do: 'slide', g: 'h', dx: 9, dy: 0, ms: 2700, delay: 250 }] },
      // The edge of the landing grows a spike while you ride.
      { zone: [28, 9, 30, 13], actions: [{ do: 'spikes', g: '1' }] },
      // Made it? The door flies back to the third rhythm step...
      { zone: [35, 9, 36, 12], actions: [{ do: 'door', dx: -18, dy: 2, ms: 1300, arc: 4 }] },
      // The third rhythm step grows a spike (it blinks with the step).
      { zone: [12, 12, 14, 14], actions: [{ do: 'spikes', g: '2' }] },
      // ...so ride the lift back the way you came.
      { zone: [31, 11, 33, 13], after: 2, actions: [{ do: 'slide', g: 'h', dx: -9, dy: 0, ms: 2700, delay: 250 }] },
    ],
    desync: [[21, 8, 33, 13]],
    blink: [
      { g: 'e', period: 1800, on: 1100, phase: 0 },
      { g: 'f', period: 1800, on: 1100, phase: 1200 },
      { g: 'g', period: 1800, on: 1100, phase: 600 },
    ],
  },
  {
    name: 'LAST CUT',
    timeLimitSec: 100,
    rows: [
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '................bbb..................1.G',
      '................bbb..................###',
      '........................................',
      '.....................c..................',
      '.....................c.......ddd..eee...',
      '.........###...#####...####.............',
      '.P......................................',
      '######aa................................',
      '######aa^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^',
    ],
    tricks: [
      // The ground right before the gap falls away.
      { zone: [6, 12, 7, 15], actions: [{ do: 'drop', g: 'a', delay: 300 }] },
      // Crusher over the long platform.
      {
        zone: [15, 11, 19, 13],
        actions: [
          { do: 'slide', g: 'b', dx: 0, dy: 3, ms: 240, delay: 260, crush: true },
          { do: 'slide', g: 'b', dx: 0, dy: -3, ms: 700, delay: 1100 },
        ],
      },
      // A wall rises at the end of it.
      { zone: [18, 11, 19, 13], actions: [{ do: 'appear', g: 'c', delay: 150 }] },
      // The last lift goes up; the landing grows a spike.
      { zone: [34, 10, 36, 12], actions: [{ do: 'slide', g: 'e', dx: 0, dy: -3, ms: 900, delay: 150 }] },
      { zone: [34, 7, 36, 10], actions: [{ do: 'spikes', g: '1' }] },
      // Jump for the door: it flies up and back over your head, and the spike slides forward under you.
      {
        zone: [37, 5, 38, 8],
        actions: [
          { do: 'door', dx: -4, dy: 0, ms: 900, arc: 4 },
          { do: 'slide', g: '1', dx: 2, dy: 0, ms: 260 },
        ],
      },
    ],
    desync: [[27, 6, 33, 12]],
    blink: [{ g: 'd', period: 1800, on: 1150, phase: 0 }],
  },
  {
    name: 'AFTERIMAGE',
    timeLimitSec: 100,
    rows: [
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '......................................G.',
      '..................................##ff##',
      '.......................cc.dd............',
      '.......................cc.dd............',
      '........................................',
      '........................................',
      '.................bb.....................',
      '.............aa......########.ee........',
      '.P........1..........########...........',
      '############.........########...........',
      '############^^^^^^^^^########^^^^^^^^^^^',
    ],
    tricks: [
      // A spike springs up ahead and slides toward you: hop it.
      { zone: [5, 12, 6, 15], actions: [{ do: 'spikes', g: '1' }, { do: 'slide', g: '1', dx: -3, dy: 0, ms: 1300, delay: 150 }] },
      // The first stepping stone sinks into the spikes once you land on it.
      { zone: [13, 11, 14, 13], actions: [{ do: 'slide', g: 'a', dx: 0, dy: 3, ms: 1700, delay: 300 }] },
      // Two crushers slam one after the other. Let them both cycle before you go.
      {
        zone: [22, 10, 22, 13],
        actions: [
          { do: 'slide', g: 'c', dx: 0, dy: 3, ms: 260, delay: 250, crush: true },
          { do: 'slide', g: 'c', dx: 0, dy: -3, ms: 700, delay: 1050 },
          { do: 'slide', g: 'd', dx: 0, dy: 3, ms: 260, delay: 900, crush: true },
          { do: 'slide', g: 'd', dx: 0, dy: -3, ms: 700, delay: 1700 },
        ],
      },
      // A lift up to the top... it doesn't wait for long.
      {
        zone: [30, 11, 31, 13],
        actions: [
          { do: 'slide', g: 'e', dx: 0, dy: -5, ms: 1400, delay: 200 },
          { do: 'slide', g: 'e', dx: 0, dy: 5, ms: 500, delay: 3800 },
        ],
      },
      // Made it up? The floor between you and the door falls away, and your controls lag.
      { zone: [34, 5, 35, 7], actions: [{ do: 'vanish', g: 'f', delay: 150 }] },
    ],
    desync: [[33, 3, 39, 7]],
    blink: [{ g: 'b', period: 1600, on: 1000, phase: 0 }],
  },
  {
    name: 'FINAL FRAME',
    timeLimitSec: 120,
    rows: [
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '........................................',
      '....................................G...',
      '...................................###..',
      '........................................',
      '...............................###......',
      '................bb......................',
      '................bb.........dd...........',
      '........................................',
      '........................cc..............',
      '.P.................1..................ee',
      '######aaa...###########..........#####..',
      '######^^^^^^###########^^^^^^^^^^#####^^',
    ],
    tricks: [
      // The floor ahead slides away from you: the hole comes to meet you.
      { zone: [3, 12, 4, 15], actions: [{ do: 'slide', g: 'a', dx: 3, dy: 0, ms: 450 }] },
      // A crusher, then a spike springs up on the far side.
      {
        zone: [14, 12, 14, 15],
        actions: [
          { do: 'slide', g: 'b', dx: 0, dy: 3, ms: 260, delay: 200, crush: true },
          { do: 'slide', g: 'b', dx: 0, dy: -3, ms: 700, delay: 1000 },
          { do: 'spikes', g: '1', delay: 500 },
        ],
      },
      // Land on the top: the door drops to the floor below.
      { zone: [35, 5, 36, 7], actions: [{ do: 'door', dx: 0, dy: 8, ms: 700, delay: 100 }] },
      // Follow it down and it flies straight back up.
      { zone: [33, 12, 37, 15], after: 2, actions: [{ do: 'door', dx: 0, dy: 0, ms: 1000, arc: 2, delay: 150 }] },
      // The lift on the right goes up, waits, comes back down, and can be ridden again.
      {
        zone: [38, 12, 39, 14],
        rearmMs: 4400,
        actions: [
          { do: 'slide', g: 'e', dx: 0, dy: -7, ms: 1400, delay: 150 },
          { do: 'slide', g: 'e', dx: 0, dy: 7, ms: 700, delay: 3400 },
        ],
      },
    ],
    desync: [[23, 7, 30, 13]],
    blink: [
      { g: 'c', period: 1800, on: 1100, phase: 0 },
      { g: 'd', period: 1800, on: 1100, phase: 900 },
    ],
  },
];
