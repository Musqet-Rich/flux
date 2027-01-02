import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { BadRelay } from '../../test/bad-relay.ts';
import { badRelay } from '../../test/bad-relay.ts';
import { person } from '../../test/people.ts';
import type { RoomOfBox } from '../../test/room-world.ts';
import { roomOfBox } from '../../test/room-world.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

// A box that has one other.
const withOther = async ({ url }: BadRelay): Promise<RoomOfBox> => {
  const { key } = await person();
  return roomOfBox(url, ({ members }) => members.add({ key, type: 'full', name: undefined }));
};

test('once this box is at the relay again it calls the others soon, however long the pause was', async () => {
  const relay = await badRelay();
  const { callers } = relay;
  await withOther(relay);
  const hosting = await callers.next();
  await hosting.letIn();
  await hosting.ping();
  const pauses = vi.spyOn(globalThis, 'setTimeout');
  const last = (): number | undefined => pauses.mock.lastCall?.[1];
  // Not so long that the relay counts as away.
  for (const longest of [3000, 3500, 5500, 9500]) {
    vi.advanceTimersByTime(longest);
    // oxlint-disable-next-line eslint/no-await-in-loop
    const call = await callers.next();
    const count = pauses.mock.calls.length;
    call.socket.terminate();
    // oxlint-disable-next-line eslint/no-await-in-loop
    await vi.waitFor(() => {
      expect(pauses.mock.calls.length).toBeGreaterThan(count);
    });
  }
  expect(last()).toBeGreaterThanOrEqual(8000);
  // It loses its room, and comes back before the end of that pause.
  hosting.socket.terminate();
  await vi.waitFor(() => {
    expect(last()).toBeLessThanOrEqual(1000);
  });
  vi.advanceTimersByTime(1000);
  const again = await callers.next();
  expect(again.path).toBe(hosting.path);
  await again.letIn();
  await again.ping();
  vi.advanceTimersByTime(3000);
  expect((await callers.next()).path).not.toBe(hosting.path);
});

test('a box that its own relay does not let in calls the others at the one that is chosen then', async () => {
  const [dead, next] = [await badRelay(), await badRelay()];
  const { choose } = await withOther(dead);
  const own = await dead.callers.next();
  vi.advanceTimersByTime(10_000);
  await dead.nobody();
  choose(next.url);
  // Sooner than it moves there itself.
  vi.advanceTimersByTime(4000);
  expect((await next.callers.next()).path).not.toBe(own.path);
  await next.nobody();
});
