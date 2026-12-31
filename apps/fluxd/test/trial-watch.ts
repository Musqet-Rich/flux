import { randomUUID } from 'node:crypto';

import type { PullRequestLooks } from '../src/pull-requests/pull-request-looks.ts';
import { watchPullRequests } from '../src/pull-requests/watch-pull-requests.ts';
import { BOX } from './box-log.ts';
import type { RunningBox } from './start-box.ts';
import type { TrialGithub } from './trial-github.ts';

export interface TrialWatch {
  // Asks GitHub about all that is open, if the last time was a minute ago.
  readonly look: () => void;
  // Gives back what went wrong.
  readonly end: () => Promise<unknown[]>;
}

interface Watching {
  readonly hub: Pick<TrialGithub, 'open'>;
  readonly looks: PullRequestLooks;
  readonly box: RunningBox;
  // The one that refuses all once fluxd was killed.
  readonly log: RunningBox['store'];
  readonly now: () => number;
}

// Nobody waits for this one. To want a look at it has the others looked at as well.
const nobodys = 'github.com/nobody/nothing#1';

// What `run-box.ts` has beside the sessions, on the clock of a trial.
export const trialWatch = ({ hub, looks, box, log, now }: Watching): TrialWatch => {
  const troubles: unknown[] = [];
  const end = watchPullRequests({
    github: hub.open(),
    looks,
    box: BOX,
    live: () => {},
    newId: randomUUID,
    poke: box.sessions.poke,
    log,
    now,
    fault: (error) => {
      troubles.push(error);
    },
  });
  return {
    look: () => {
      void looks.look(nobodys);
    },
    end: async () => {
      await end();
      return troubles;
    },
  };
};
