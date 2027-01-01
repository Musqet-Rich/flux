import type { Agent } from '../src/agent/agent.ts';
import { DiskFullError } from '../src/log/disk-full-error.ts';
import { PullRequestLooks } from '../src/pull-requests/pull-request-looks.ts';
import { Patience } from '../src/team/patience.ts';
import type { DyingStore } from './dying-store.ts';
import type { OpenUpdates } from '../src/update/open-updates.ts';
import type { RunningBox } from './start-box.ts';
import { trialBeside } from './trial-beside.ts';
import type { TrialVersions } from './trial-versions.ts';
import { watchedBox } from './watched-box.ts';

export interface TrialLife {
  readonly box: RunningBox;
  readonly updates: OpenUpdates['updates'];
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
  readonly versions: TrialVersions;
  readonly outside: Parameters<typeof trialBeside>[0]['outside'];
}

// One fluxd in this folder, from its start to its end.
export const trialLife = (living: Living): TrialLife => {
  const { agent, folder, now, outside } = living;
  const version = living.versions.start(living);
  const { awake } = version;
  awake.beat();
  const features = ['only-to-know', 'fresh'];
  const patience = new Patience();
  const looks = new PullRequestLooks();
  const box = watchedBox(agent, folder, {
    ...version.options,
    patience,
    features,
    pullRequests: looks,
  });
  // The watch writes to the same one, which refuses all once fluxd was killed.
  const { store: log, updates } = version.opened();
  const beside = trialBeside({ outside, box, log, looks, patience, now });
  return {
    box,
    updates,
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
      version.look();
      return isWoken;
    },
    close: async () => {
      const faults = await version.end();
      const troubles = await beside.end();
      await box.sessions.close();
      box.store.close();
      return [...box.troubles, ...troubles, ...faults]
        .filter((one) => !(one instanceof DiskFullError))
        .map(String);
    },
  };
};
