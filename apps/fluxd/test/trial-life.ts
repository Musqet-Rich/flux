import type { Agent } from '../src/agent/agent.ts';
import { awakeClock } from '../src/away/awake-clock.ts';
import { DiskFullError } from '../src/log/disk-full-error.ts';
import { PullRequestLooks } from '../src/pull-requests/pull-request-looks.ts';
import { Patience } from '../src/team/patience.ts';
import type { DyingStore } from './dying-store.ts';
import type { RunningBox } from './start-box.ts';
import { trialBeside } from './trial-beside.ts';
import { twoAgents } from './two-agents.ts';
import { watchedBox } from './watched-box.ts';

export interface TrialLife {
  readonly box: RunningBox;
  // As `box-sessions.ts` has it every five seconds. Gives back whether it found that the computer slept.
  readonly beat: () => boolean;
  // Gives back what went wrong in it, but for its kill.
  readonly close: () => Promise<string[]>;
}

interface Living {
  readonly agent: Agent;
  readonly folder: string;
  readonly now: () => number;
  // What the processors of the computer have counted: they count on only while it is awake.
  readonly processors: () => number;
  readonly around: DyingStore['around'];
  readonly outside: Parameters<typeof trialBeside>[0]['outside'];
}

// One fluxd in this folder, from its start to its end.
export const trialLife = (living: Living): TrialLife => {
  const { agent, folder, now, outside } = living;
  const awake = awakeClock(folder, now, living.processors);
  awake.beat();
  const features = ['only-to-know', 'fresh'];
  let log: RunningBox['store'] | undefined;
  const patience = new Patience();
  const looks = new PullRequestLooks();
  const box = watchedBox(agent, folder, {
    now,
    // The watch writes to the same one, which refuses all once fluxd was killed.
    around: (store) => (log = living.around(store)),
    awake,
    patience,
    agents: twoAgents(agent),
    features,
    pullRequests: looks,
  });
  const beside = trialBeside({ outside, box, log: log ?? box.store, looks, patience, now });
  return {
    box,
    beat: () => {
      const isWoken = awake.beat();
      if (isWoken) {
        box.sessions.woke();
        box.sessions.look();
      } else if (box.sessions.isTakenUp()) {
        awake.up();
        box.sessions.retry();
      }
      beside.look();
      return isWoken;
    },
    close: async () => {
      const troubles = await beside.end();
      await box.sessions.close();
      box.store.close();
      return [...box.troubles, ...troubles]
        .filter((one) => !(one instanceof DiskFullError))
        .map(String);
    },
  };
};
