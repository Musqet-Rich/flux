import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { arrival } from './arrival.ts';
import type { RoomEvents } from './room.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const relay = 'https://relay.example.com';
const stays = new AbortController().signal;
const over = vi.fn<() => void>();
const nothing = (): void => {};
const events: RoomEvents = {
  joined: nothing,
  left: nothing,
  data: () => Promise.resolve(),
  over,
};
const room = { send: nothing, drop: nothing };

test('whoever waits is told no when the time is up, and not before', async () => {
  const { within } = arrival(() => [relay]);
  const told = vi.fn<(isThere: boolean) => void>();
  const waited = within(40, stays).then(told);
  await vi.advanceTimersByTimeAsync(39_999);
  expect(told).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await waited;
  expect(told).toHaveBeenCalledExactlyOnceWith(false);
});

test('whoever goes waits no longer, and leaves no timer', async () => {
  const { within } = arrival(() => [relay]);
  const leaves = new AbortController();
  const waited = within(40, leaves.signal);
  leaves.abort();
  expect(await waited).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
  expect(await within(40, leaves.signal)).toBe(false);
});

test('all who wait are told, and only of the relay that is asked for', async () => {
  const { at, within, isThere } = arrival(() => [relay, 'https://two.example.com']);
  const all = Promise.all([within(40, stays), within(40, stays)]);
  const other = at('https://two.example.com', () => events)(room);
  expect(isThere()).toBe(false);
  other.over();
  expect(over).toHaveBeenCalledOnce();
  at(relay, () => events)(room);
  expect(await all).toEqual([true, true]);
  expect(vi.getTimerCount()).toBe(0);
});
