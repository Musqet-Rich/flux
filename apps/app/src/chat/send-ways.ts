import type { QueueItem } from '@flux/protocol';

type Mode = 'steer' | 'queue';

// What a press on Send comes to, said before it.
export interface SendWays {
  says: string;
  // The other way: its button, and what is said while Send is held down for it. Missing if both
  // come to the same.
  choice: { name: string; ifHeld: string } | undefined;
}

const what: Readonly<Record<Mode, string>> = {
  steer: 'the agent gets it as soon as it can, also in the middle of its work.',
  queue: 'it waits for its turn.',
};
const names: Readonly<Record<Mode, string>> = { steer: 'Steer instead', queue: 'Queue instead' };

// A steer and a queued message differ only while the agent works or others wait
// (4-session-life, 3.3), and with nothing to say there is nothing here. `asleep`: the name of its box, if that cannot be reached.
export const sendWays = (
  mode: Mode,
  {
    isWorking,
    queue,
    asleep,
  }: { isWorking: boolean; queue: readonly QueueItem[]; asleep: string | undefined },
): SendWays | undefined => {
  const other = mode === 'steer' ? 'queue' : 'steer';
  const isHeld = queue.some(({ status }) => status === 'held');
  const isChoice = isWorking || queue.length > 0;
  const parts = [
    asleep === undefined ? undefined : `${asleep} is away, so it waits until that is back.`,
    isChoice ? `Send: ${what[mode]}` : undefined,
    isHeld ? 'The held messages go on too.' : undefined,
  ].filter((part) => part !== undefined);
  if (parts.length === 0) return undefined;
  const choice = { name: names[other], ifHeld: `Let go: ${what[other]}` };
  return { says: parts.join(' '), choice: isChoice ? choice : undefined };
};
