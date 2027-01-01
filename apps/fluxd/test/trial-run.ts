import type { Random } from '../src/log/test/random.ts';
import type { DyingStore } from './dying-store.ts';
import type { RunningBox } from './start-box.ts';
import type { TrialAccounts } from './trial-accounts.ts';
import type { TrialBox } from './trial-box.ts';
import type { RunKind, TrialCount } from './trial-count.ts';
import type { TrialKnown } from './trial-known.ts';
import type { TrialTeam } from './trial-team.ts';

// A trial while it runs: what its steps can do.
export interface TrialRun
  extends
    Pick<TrialAccounts, 'own' | 'runOut' | 'isOut'>,
    Pick<TrialKnown, 'noted' | 'read' | 'came'>,
    Pick<TrialBox, 'versions' | 'updates'> {
  readonly dice: Random;
  readonly team: TrialTeam;
  readonly box: () => RunningBox;
  readonly dying: DyingStore;
  readonly pass: (time: number) => void;
  readonly sleep: (time: number) => boolean;
  // When it did.
  readonly asleep: readonly { readonly from: number; readonly to: number }[];
  // Of what neither the log nor an agent knows, how it went.
  readonly count: (kind: RunKind, went: Partial<TrialCount>) => void;
  readonly steps: string[];
  // What went wrong in any fluxd until it was closed, but for its kill.
  readonly troubles: readonly string[];
  // What was seen to be wrong at once.
  readonly wrong: string[];
  readonly now: () => number;
  // The process of this agent dies, if it is between two turns.
  readonly dieAtRest: (session: string) => boolean;
  // It opens a turn by itself and ends it, if it is in none.
  readonly takeOwnTurn: (session: string) => boolean;
  // It opens a turn by itself and its process dies in that, if it is in none.
  readonly dieInOwnTurn: (session: string) => boolean;
  // Those that start their work again each time, until all of them give in.
  readonly stubborn: Set<string>;
  // Those that no manager gives an order to for now.
  readonly leftAlone: Set<string>;
  readonly giveIn: () => void;
  // After a kill.
  readonly startAgain: (after: number) => Promise<void>;
  // After an update or a way back: the fluxd before ended by itself.
  readonly startNext: (after: number) => Promise<void>;
  // Whether fluxd is updated in this trial. Without it the seeds of the short trial stay as they were.
  readonly isUpdated: boolean;
}
