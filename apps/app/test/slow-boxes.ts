// Boxes that take their time, or never finish. Not a test itself. For fake timers.
import { vi } from 'vitest';

import type { World } from './line-world.ts';
import { ask, listen } from './line-world.ts';
import type { ScriptedBox } from './scripted-box.ts';

const part = { type: 'members', records: [], more: true };
const isWork = ({ type }: { type: string }): boolean => type === 'req';
const gotWork = ({ calls }: ScriptedBox): boolean =>
  calls.all.some(({ got }) => got.all.some((one) => isWork(one)));
const silent = (): Promise<void> => Promise.resolve();

// What was said is sealed, carried and opened in this time, which no timer here can hurry.
const carried = async (rounds = 20): Promise<void> => {
  if (rounds === 0) return;
  await crypto.subtle.digest('SHA-256', new Uint8Array(1000));
  await carried(rounds - 1);
};

const seconds = async (count: number): Promise<void> => {
  await vi.advanceTimersByTimeAsync(count * 1000);
  await carried();
};

// Five seconds at a time, and the box says something in each, until the line is over or `until`.
const drip = async (
  box: ScriptedBox,
  isOver: () => boolean,
  says: (after: number) => object = () => part,
  after = 5,
): Promise<number> => {
  await seconds(5);
  if (isOver()) return after;
  await box.end.say(says(after));
  await carried();
  return isOver() ? after : drip(box, isOver, says, after + 5);
};

const lineOf = ({ seam, relay }: World) => {
  const heard = listen();
  const before = relay.called().length;
  const line = seam.open(heard);
  line.send(ask('work', 'command.send'));
  return { ...heard, line, called: () => relay.called().slice(before) };
};

export const slowBoxes: {
  part: typeof part;
  silent: typeof silent;
  isWork: typeof isWork;
  gotWork: typeof gotWork;
  carried: typeof carried;
  seconds: typeof seconds;
  drip: typeof drip;
  lineOf: typeof lineOf;
} = { part, silent, isWork, gotWork, carried, seconds, drip, lineOf };
