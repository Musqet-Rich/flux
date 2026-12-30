import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { type Hosting, hosting, rounds, sent } from '../../test/hosting.ts';

// A relay that takes nothing, and one that sends without end.

// The sockets are real, and only the timers are moved by hand.
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
});
afterEach(() => {
  vi.useRealTimers();
});

const seconds = (count: number): void => {
  vi.advanceTimersByTime(count * 1000);
};

const mebibyte = new Uint8Array(1_048_576 - 100);

// Until the system takes nothing more for a relay that does not read. It may still take a message a
// moment later, and that is a sign of life. The clock stands still meanwhile.
const full = async (
  { caller, events }: Pick<Hosting, 'caller' | 'events'>,
  left: () => number,
): Promise<void> => {
  const before = left();
  for (const _ of Array.from({ length: 50 })) {
    caller.say({ type: 'guest_joined', guest: 3 });
    // oxlint-disable-next-line eslint/no-await-in-loop
    await events.next();
  }
  if (left() > before) await full({ caller, events }, left);
};

test('while something waits for the relay, only taking it is a sign of life', async () => {
  const { caller, room, over, isOver, events } = await hosting();
  let left = 0;
  const one = async (): Promise<void> => {
    await sent(room, 1, mebibyte);
    left += 1;
  };
  const send = (count: number): Promise<void[]> => Promise.all(Array.from({ length: count }, one));
  caller.socket.pause();
  const taken = send(40);
  seconds(74);
  caller.socket.resume();
  await taken;
  seconds(74);
  expect(isOver()).toBe(false);
  // This time it says something and takes nothing.
  caller.say({ type: 'guest_joined', guest: 1 });
  await events.next();
  caller.socket.pause();
  const unsent = send(40);
  // What was taken before counts no more.
  expect(isOver()).toBe(false);
  await full({ caller, events }, () => left);
  seconds(50);
  caller.say({ type: 'guest_joined', guest: 2 });
  await events.next();
  seconds(25);
  expect((await over)[0]).toBe('lost');
  // Nothing goes on waiting.
  await unsent;
});

test('a relay that takes nothing is cut off before 64 MiB are kept for it', async () => {
  const { caller, room, over, isOver } = await hosting();
  caller.socket.pause();
  let left = 0;
  const send = (): void => {
    room.send(1, mebibyte, () => {
      left += 1;
    });
  };
  for (const _ of Array.from({ length: 60 })) send();
  expect(isOver()).toBe(false);
  for (const _ of Array.from({ length: 20 })) send();
  expect(await over).toEqual(['lost', 0]);
  caller.socket.resume();
  await caller.closed;
  expect(left).toBe(80);
});

test('small messages that nobody takes count for what they cost, and not only for their bytes', async () => {
  const { caller, room, over, isOver } = await hosting();
  caller.socket.pause();
  // Until nothing more leaves here.
  for (const _ of Array.from({ length: 20 })) room.send(1, mebibyte, () => {});
  for (let guest = 0; guest < 30_000; guest += 1) room.drop(guest);
  expect(isOver()).toBe(false);
  for (let guest = 0; guest < 40_000; guest += 1) room.drop(guest);
  expect(await over).toEqual(['lost', 0]);
});

const flooded = async (count: number, sealed: Uint8Array<ArrayBuffer>): Promise<number> => {
  const { caller, room, events, isOver, hold, deal } = await hosting();
  hold();
  for (const _ of Array.from({ length: count })) caller.from(1, sealed);
  await events.next();
  await rounds({ caller, room });
  const taken = events.size() + 1;
  // Then it is us who do not listen, and not the relay that is silent.
  seconds(200);
  expect(isOver()).toBe(false);
  deal();
  for (const _ of Array.from({ length: count - 1 })) {
    // oxlint-disable-next-line eslint/no-await-in-loop
    await events.next();
  }
  return taken;
};

test('a relay that floods us is not read from until we are done', async () => {
  expect(await flooded(30, mebibyte)).toBeLessThan(6);
  // Small ones cost more than their bytes. What was read at one time still comes.
  expect(await flooded(40_000, new Uint8Array(1))).toBeLessThan(15_000);
});
