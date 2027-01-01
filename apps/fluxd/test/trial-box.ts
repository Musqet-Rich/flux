import type { Agent } from '../src/agent/agent.ts';
import { lastAwake } from '../src/away/last-awake.ts';
import { comparedLife } from './compared-life.ts';
import { type DyingStore, dyingStore } from './dying-store.ts';
import type { RunningBox } from './start-box.ts';
import type { TrialRun } from './trial-run.ts';
import type { TrialClock } from './trial-clock.ts';
import { type TrialLife, trialLife } from './trial-life.ts';
import { type TrialOutside, trialOutside } from './trial-outside.ts';
import { type TrialVersions, trialVersions } from './trial-versions.ts';

export interface TrialBox {
  // The one that runs now.
  readonly box: () => RunningBox;
  readonly dying: DyingStore;
  readonly versions: TrialVersions;
  readonly updates: () => TrialLife['updates'];
  // What went wrong in any fluxd until it was closed, but for its kill.
  readonly troubles: string[];
  // The time goes on by so much, and what waited for it is done.
  readonly pass: (time: number) => void;
  // The computer sleeps for so long, with all that runs in it. Gives back whether fluxd found that it did.
  readonly sleep: (time: number) => boolean;
  // When it did.
  readonly asleep: TrialRun['asleep'];
  // How GitHub ever showed each pull request.
  readonly said: TrialOutside['hub']['said'];
  readonly rings: TrialOutside['phone']['rings'];
  // The next fluxd, in the same folder, so long after the last one.
  readonly startAgain: (after: number) => Promise<void>;
  readonly close: () => Promise<void>;
}

interface Chance extends Pick<Parameters<typeof trialOutside>[0], 'dice' | 'isCalm'> {
  readonly isCompared: boolean | undefined;
}

// A fluxd in this folder that can be killed and started again, on a clock that only a test moves.
export const trialBox = (
  agent: Agent,
  folder: string,
  { now, add }: Pick<TrialClock, 'now' | 'add'>,
  { isCompared = false, ...chance }: Chance,
): TrialBox => {
  const dying = dyingStore();
  const outside = trialOutside({ ...chance, now });
  const versions = trialVersions();
  const [troubles, asleep]: [string[], { from: number; to: number }[]] = [[], []];
  let isAwakeFor = 0;
  lastAwake(folder).write(now());
  const processors = (): number => isAwakeFor;
  const living = { agent, folder, now, processors, around: dying.around, outside, versions };
  const start = (): TrialLife => {
    const one = trialLife(living);
    return isCompared ? comparedLife(one, now) : one;
  };
  let life = start();
  const close = async (): Promise<void> => {
    troubles.push(...(await life.close()));
  };
  return {
    box: () => life.box,
    dying,
    versions,
    updates: () => life.updates,
    troubles,
    close,
    pass: (time) => {
      isAwakeFor += time;
      add(time);
      life.beat();
    },
    asleep,
    said: outside.hub.said,
    rings: outside.phone.rings,
    sleep: (time) => {
      asleep.push({ from: now(), to: now() + time });
      add(time);
      return life.beat();
    },
    startAgain: async (after) => {
      await close();
      add(after);
      life = start();
      life.box.sessions.look();
    },
  };
};
