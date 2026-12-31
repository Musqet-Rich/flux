import type { Agent } from '../src/agent/agent.ts';
import { DiskFullError } from '../src/log/disk-full-error.ts';
import { type DyingStore, dyingStore } from './dying-store.ts';
import { BOX } from './box-log.ts';
import { type SameWakes, sameWakes } from './same-wakes.ts';
import type { RunningBox } from './start-box.ts';
import type { TrialClock } from './trial-clock.ts';
import { watchedBox } from './watched-box.ts';

export interface TrialBox {
  // The one that runs now.
  readonly box: () => RunningBox;
  readonly dying: DyingStore;
  // What went wrong in any fluxd until it was closed, but for its kill, and where what it keeps of a manager
  // was not what a full look says.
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
  isCompared = false,
): TrialBox => {
  const dying = dyingStore();
  const options = { now, around: dying.around };
  const begin = (): [RunningBox, SameWakes | undefined] => {
    const { store, attachments, ...others } = watchedBox(agent, folder, options);
    const parts = { log: store, attachments, box: BOX, now };
    const same = isCompared ? sameWakes(parts) : undefined;
    return [{ store, attachments, ...others }, same];
  };
  let [box, same] = begin();
  const troubles: string[] = [];
  const close = async (): Promise<void> => {
    await box.sessions.close();
    same?.end();
    box.store.close();
    const own = box.troubles.filter((one) => !(one instanceof DiskFullError)).map(String);
    troubles.push(...own, ...(same?.differs ?? []));
  };
  return {
    box: () => box,
    dying,
    troubles,
    close,
    pass: (time) => {
      add(time);
      box.sessions.retry();
      same?.beat();
    },
    startAgain: async (after) => {
      await close();
      add(after);
      [box, same] = begin();
      box.sessions.look();
    },
  };
};
