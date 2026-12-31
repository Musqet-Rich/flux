import type { Agent } from '../src/agent/agent.ts';
import { DiskFullError } from '../src/log/disk-full-error.ts';
import { type DyingStore, dyingStore } from './dying-store.ts';
import type { RunningBox } from './start-box.ts';
import type { TrialClock } from './trial-clock.ts';
import { watchedBox } from './watched-box.ts';

export interface TrialBox {
  // The one that runs now.
  readonly box: () => RunningBox;
  readonly dying: DyingStore;
  // What went wrong in any fluxd until it was closed, but for its kill.
  readonly troubles: string[];
  // The time goes on by so much, and what waited for it is done.
  readonly pass: (time: number) => void;
  // The next fluxd, in the same folder, so long after the last one.
  readonly startAgain: (after: number) => Promise<void>;
  readonly close: () => Promise<void>;
}

// A fluxd in this folder that can be killed and started again, on a clock that only a test moves.
export const trialBox = (
  agent: Agent,
  folder: string,
  { now, add }: Pick<TrialClock, 'now' | 'add'>,
): TrialBox => {
  const dying = dyingStore();
  const options = { now, around: dying.around };
  let box = watchedBox(agent, folder, options);
  const troubles: string[] = [];
  const close = async (): Promise<void> => {
    await box.sessions.close();
    box.store.close();
    troubles.push(...box.troubles.filter((one) => !(one instanceof DiskFullError)).map(String));
  };
  return {
    box: () => box,
    dying,
    troubles,
    close,
    pass: (time) => {
      add(time);
      box.sessions.retry();
    },
    startAgain: async (after) => {
      await close();
      add(after);
      box = watchedBox(agent, folder, options);
      box.sessions.look();
    },
  };
};
