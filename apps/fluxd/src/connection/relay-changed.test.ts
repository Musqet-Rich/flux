import { setTimeout as realPause } from 'node:timers/promises';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { realRelay } from '../../test/real-relay.ts';
import type { RoomOfBox } from '../../test/room-world.ts';
import { roomOfBox } from '../../test/room-world.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

// Lets so many seconds go by ten times as fast, as the connections are real.
const pass = async (seconds: number, isOver: () => boolean = () => false): Promise<void> => {
  if (seconds <= 0 || isOver()) return;
  vi.advanceTimersByTime(200);
  await realPause(20);
  await pass(seconds - 0.2, isOver);
};
const areLinked = (boxes: Pair): boolean => boxes.every(({ lines }) => lines.size > 0);
const haveOneLine = (boxes: Pair): boolean => boxes.every(({ lines }) => lines.size === 1);

type Pair = [RoomOfBox, RoomOfBox];

const meet = (here: RoomOfBox, there: RoomOfBox): Promise<unknown> =>
  here.box.members.add({ key: there.box.pair.publicKey, type: 'full', name: undefined });

// Two boxes at this relay that know each other, the one with the lower id first.
const twoAt = async (relay: URL): Promise<Pair> => {
  const [one, other] = [await roomOfBox(relay), await roomOfBox(relay)];
  await meet(one, other);
  await meet(other, one);
  return one.box.id < other.box.id ? [one, other] : [other, one];
};

// If both have called there are two lines. One goes once the other was heard again, which is after 25 seconds at
// the latest.
const settle = async (boxes: Pair): Promise<void> => {
  await pass(30, () => haveOneLine(boxes));
  expect(haveOneLine(boxes)).toBe(true);
};

// The second moves so many seconds after the first.
test.each<[string, (boxes: Pair) => Pair, number]>([
  ['the one with the lower id first', (boxes) => boxes, 8],
  ['the one with the higher id first', ([low, high]) => [high, low], 8],
  ['both at once', (boxes) => boxes, 0],
])(
  'two boxes find each other after each change of the relay: %s',
  async (_, inOrder, between) => {
    const relays = [await realRelay(), await realRelay(), await realRelay()] as const;
    const boxes = inOrder(await twoAt(relays[0].url));
    await pass(10, () => areLinked(boxes));
    expect(areLinked(boxes)).toBe(true);
    await settle(boxes);
    for (const { url } of relays.slice(1)) {
      boxes[0].choose(url);
      // oxlint-disable-next-line eslint/no-await-in-loop
      await pass(between);
      boxes[1].choose(url);
      // A box moves after 5 seconds, and its old lines end with that.
      // oxlint-disable-next-line eslint/no-await-in-loop
      await pass(6);
      // oxlint-disable-next-line eslint/no-await-in-loop
      await pass(14, () => areLinked(boxes));
      expect(areLinked(boxes)).toBe(true);
      // oxlint-disable-next-line eslint/no-await-in-loop
      await settle(boxes);
    }
  },
  30_000,
);
