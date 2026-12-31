import type { PullRequestLooks } from '../src/pull-requests/pull-request-looks.ts';
import type { Patience } from '../src/team/patience.ts';
import type { RunningBox } from './start-box.ts';
import type { TrialOutside } from './trial-outside.ts';
import { trialWatch } from './trial-watch.ts';

interface Beside {
  readonly outside: TrialOutside;
  readonly box: RunningBox;
  // The one that refuses all once fluxd was killed.
  readonly log: RunningBox['store'];
  readonly looks: PullRequestLooks;
  readonly patience: Patience;
  readonly now: () => number;
}

export interface TrialBeside {
  // To be called all the time.
  readonly look: () => void;
  // Gives back what went wrong.
  readonly end: () => Promise<unknown[]>;
}

// What one fluxd of a trial does beside its sessions: it asks GitHub, and tells the phone.
export const trialBeside = ({ outside, patience, ...parts }: Beside): TrialBeside => {
  const watch = trialWatch({ hub: outside.hub, ...parts });
  const line = outside.phone.open(parts.box, patience);
  return {
    look: () => {
      watch.look();
      line.look();
    },
    end: async () => {
      const troubles = await watch.end();
      await line.close();
      return troubles;
    },
  };
};
