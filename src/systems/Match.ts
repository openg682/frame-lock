import { CONFIG } from '../config';
import { LEVELS } from '../levels';

export interface PlayerState {
  name: string;
  score: number;
}

export interface LevelResult {
  levelIndex: number;
  runner: number;
  devil: number;
  cleared: boolean;
  deaths: number;
  /** Deaths caused by the devil's traps. */
  devilKills: number;
  timeLeftS: number;
  runnerPts: number;
  devilPts: number;
}

/**
 * Match state shared by scenes: two players alternate roles every level.
 * Level 0: P1 runs, P2 is the devil. Level 1: swapped. And so on.
 */
export type GameMode = 'realtime' | 'turns';

class Match {
  /** Real-time, or turn-based (plan PLAN_STEPS steps, then watch them play). */
  mode: GameMode = 'realtime';
  players: PlayerState[] = [];
  levelIndex = 0;
  results: LevelResult[] = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.players = [
      { name: 'PLAYER 1', score: 0 },
      { name: 'PLAYER 2', score: 0 },
    ];
    this.levelIndex = 0;
    this.results = [];
  }

  runnerOf(levelIndex = this.levelIndex): number {
    return levelIndex % 2;
  }

  devilOf(levelIndex = this.levelIndex): number {
    return 1 - this.runnerOf(levelIndex);
  }

  get isLastLevel(): boolean {
    return this.levelIndex >= LEVELS.length - 1;
  }

  /** Score a finished level and store the result. */
  finishLevel(cleared: boolean, deaths: number, devilKills: number, timeLeftMs: number): LevelResult {
    const timeLeftS = Math.max(0, Math.ceil(timeLeftMs / 1000));
    const runnerPts = cleared ? CONFIG.SCORE_CLEAR + timeLeftS * CONFIG.SCORE_PER_SECOND_LEFT : 0;
    const devilPts =
      devilKills * CONFIG.SCORE_DEVIL_KILL + (deaths - devilKills) * CONFIG.SCORE_LEVEL_DEATH + (cleared ? 0 : CONFIG.SCORE_TIMEOUT);
    const r: LevelResult = {
      levelIndex: this.levelIndex,
      runner: this.runnerOf(),
      devil: this.devilOf(),
      cleared,
      deaths,
      devilKills,
      timeLeftS,
      runnerPts,
      devilPts,
    };
    this.players[r.runner].score += runnerPts;
    this.players[r.devil].score += devilPts;
    this.results.push(r);
    return r;
  }

  /** Plain data for sending to the online guest. */
  toData() {
    return { players: this.players, results: this.results, levelIndex: this.levelIndex, mode: this.mode };
  }

  /** Load host data (online guest). Ignores malformed input. */
  load(d: unknown) {
    const data = d as { players?: PlayerState[]; results?: LevelResult[]; levelIndex?: number; mode?: unknown };
    if (data?.mode === 'turns' || data?.mode === 'realtime') this.mode = data.mode;
    if (!data || !Array.isArray(data.players) || data.players.length !== 2 || !Array.isArray(data.results)) return;
    this.players = data.players.map((p, i) => ({ name: `PLAYER ${i + 1}`, score: Number(p.score) || 0 }));
    this.results = data.results.slice(0, LEVELS.length).map((r) => ({
      levelIndex: Number(r.levelIndex) | 0,
      runner: Number(r.runner) ? 1 : 0,
      devil: Number(r.devil) ? 1 : 0,
      cleared: !!r.cleared,
      deaths: Number(r.deaths) | 0,
      devilKills: Number(r.devilKills) | 0,
      timeLeftS: Number(r.timeLeftS) | 0,
      runnerPts: Number(r.runnerPts) | 0,
      devilPts: Number(r.devilPts) | 0,
    }));
    const li = Number(data.levelIndex) | 0;
    this.levelIndex = Math.max(0, Math.min(LEVELS.length - 1, li));
  }

  /** Index of the winner, or -1 for a draw. */
  winner(): number {
    const [a, b] = this.players;
    if (a.score === b.score) return -1;
    return a.score > b.score ? 0 : 1;
  }
}

export const match = new Match();
