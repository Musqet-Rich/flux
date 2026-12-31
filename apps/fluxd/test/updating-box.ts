import { onTestFinished } from 'vitest';

import type { Agent } from '../src/agent/agent.ts';
import { lastAwake } from '../src/away/last-awake.ts';
import { openBox } from '../src/open-box.ts';
import type { RunningParts } from '../src/run-box.ts';
import type { UpdatesOptions } from '../src/update/open-updates.ts';
import type { WentBack } from '../src/update/went-back.ts';
import { type AsksOfBox, asksOfBox } from './asks-of-box.ts';
import { runUpdating } from './run-updating.ts';
import { markIn } from './update-world.ts';

export interface UpdatingBox extends AsksOfBox {
  readonly faults: unknown[];
  readonly updates: () => RunningParts['updates'];
  // Starts this version of fluxd, and gives what ends it. `here`: how it is updated.
  // `went`: if the operator went back to it.
  readonly start: (
    version: string,
    here: UpdatesOptions['here'],
    went?: WentBack,
  ) => Promise<() => Promise<void>>;
  readonly later: (time: number) => void;
  // Notes that the box was last awake then, so long from now, and that an update to the first version of
  // these tests ended it.
  readonly awake: (time: number) => void;
  // What the mark holds, if it is there.
  readonly mark: () => string | undefined;
}

// All that a box does by itself, in this data folder, with one fluxd after the other.
export const updatingBox = async (folder: string, agent: Agent): Promise<UpdatingBox> => {
  let time = 1_800_000_000_000;
  const now = (): number => time;
  const faults: unknown[] = [];
  const fault = (error: unknown): void => {
    faults.push(error);
  };
  let box = await openBox(folder, now);
  let isOpen = true;
  let running: RunningParts | undefined;
  const end = async (): Promise<void> => {
    if (!isOpen) return;
    await running?.end();
    box.close();
    isOpen = false;
  };
  onTestFinished(end);
  return {
    ...asksOfBox(box.id, () => box.log.store, now),
    faults,
    updates: () => running?.updates,
    start: async (version, here, went) => {
      if (!isOpen) box = await openBox(folder, now);
      isOpen = true;
      running = runUpdating({ box, agent, now, fault, updating: { here, folder, version }, went });
      return end;
    },
    later: (passed) => {
      time += passed;
    },
    awake: (passed) => {
      lastAwake(folder).write(time + passed);
      lastAwake(folder).markUpdate('3.0.0-rc.1');
    },
    mark: () => markIn(folder),
  };
};
