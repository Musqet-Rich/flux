import { buildStamp, type SettingValues } from '@flux/protocol';

import type { Agent } from '../src/agent/agent.ts';
import { awakeClock } from '../src/away/awake-clock.ts';
import { lastAwake } from '../src/away/last-awake.ts';
import { runningBox } from './running-box.ts';
import type { BoxOptions, RunningBox } from './start-box.ts';
import { tempFolder } from './temp-folder.ts';

export interface AwayWorld {
  readonly box: RunningBox;
  readonly now: () => number;
  readonly set: (value: SettingValues['away']) => void;
  // As an update does before it ends fluxd.
  readonly markUpdate: () => void;
  // As if the computer slept for so long, and then woke.
  readonly sleep: (time: number) => void;
  // As if fluxd was ended in the middle of all, and started again so much later.
  readonly startAgain: (after: number, options?: BoxOptions) => Promise<RunningBox>;
}

export const awayTimes = { minute: 60_000, day: 24 * 60 * 60_000, start: 1_800_000_000_000 };

// Until its agent has said something.
export const hasBegun = (box: RunningBox, session: string): Promise<void> =>
  box.until(() => box.bodies('msg.agent', session).length > 0);

// A box that was here at this time, and notes when it was last awake.
export const awayWorld = async (agent: Agent, options: BoxOptions = {}): Promise<AwayWorld> => {
  const { in: folder = await tempFolder(), ...more }: BoxOptions & { in?: string } = options;
  let time = awayTimes.start;
  const now = (): number => time;
  lastAwake(folder).write(time);
  const run = (extra: BoxOptions = {}): Promise<RunningBox> => {
    const awake = awakeClock(folder, now);
    return runningBox(agent, { in: folder, now, awake, ...more, ...extra });
  };
  const box = await run();
  return {
    box,
    now,
    set: (value) => {
      box.store.append([{ kind: 'setting', body: { name: 'away', value } }]);
    },
    markUpdate: () => {
      lastAwake(folder).markUpdate(buildStamp.version);
    },
    sleep: (passed) => {
      time += passed;
      box.sessions.woke();
      box.sessions.look();
    },
    startAgain: async (after, extra) => {
      await box.sessions.close();
      time += after;
      return run(extra);
    },
  };
};
