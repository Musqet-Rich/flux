import type { Random } from '../src/log/test/random.ts';
import type { DyingStore } from './dying-store.ts';
import type { RunningBox } from './start-box.ts';
import type { TrialTeam } from './trial-team.ts';

// A trial while it runs: what its steps can do.
export interface TrialRun {
  readonly dice: Random;
  readonly team: TrialTeam;
  readonly box: () => RunningBox;
  readonly dying: DyingStore;
  readonly pass: (time: number) => void;
  readonly steps: string[];
  // What went wrong in any fluxd until it was closed, but for its kill.
  readonly troubles: readonly string[];
  // What was seen to be wrong at once.
  readonly wrong: string[];
  // The account of all is used up for so long.
  readonly runOut: (time: number) => void;
  readonly isOut: () => boolean;
  readonly now: () => number;
  // The process of this agent dies, if it is between two turns.
  readonly dieAtRest: (session: string) => boolean;
  // It opens a turn by itself and ends it, if it is in none.
  readonly takeOwnTurn: (session: string) => boolean;
  // Those that start their work again each time, until all of them give in.
  readonly stubborn: Set<string>;
  // Those that no manager gives an order to for now.
  readonly leftAlone: Set<string>;
  readonly giveIn: () => void;
  readonly startAgain: (after: number) => Promise<void>;
}
