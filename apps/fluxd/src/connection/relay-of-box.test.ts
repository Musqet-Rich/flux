import { keyPair, memberId } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { BadRelay } from '../../test/bad-relay.ts';
import { badRelay } from '../../test/bad-relay.ts';
import type { Change } from '../log/facts.ts';
import { type Arrival, arrival } from './arrival.ts';
import { relayOfBox } from './relay-of-box.ts';

let end = (): void => {};

// The sockets are real, and only the timers are moved by hand.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});
afterEach(() => {
  end();
  vi.useRealTimers();
});

interface Housed {
  first: BadRelay;
  second: BadRelay;
  // Chooses other relays, and tells of a change of such a kind.
  choose: (relays: readonly BadRelay[], kind?: string) => void;
  hosted: () => number;
  listeners: () => number;
  arrival: Arrival;
}

const nothing = (): void => {};

const housed = async (): Promise<Housed> => {
  const [first, second] = [await badRelay(), await badRelay()];
  const own = await keyPair.make();
  let relays = [first.url.origin, second.url.origin];
  let rooms = 0;
  const arrived = arrival(() => relays);
  const listeners = new Set<(change: Change) => void>();
  end = relayOfBox({
    box: await memberId.of(own.publicKey),
    own,
    warn: nothing,
    relays: () => relays,
    arrival: arrived,
    store: {
      watch: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    },
    hosting: () => {
      rooms += 1;
      return {
        joined: nothing,
        left: nothing,
        data: () => Promise.resolve(),
        over: () => {
          rooms -= 1;
        },
      };
    },
  });
  return {
    first,
    second,
    choose: (chosen, kind = 'setting') => {
      relays = chosen.map(({ url }) => url.origin);
      const none = new Set<string>();
      const others = { sessions: none, logs: none, commands: none, settings: none, mended: [] };
      const change = { ...others, kinds: new Set([kind]), isUnclear: false };
      for (const listener of listeners) listener(change);
    },
    hosted: () => rooms,
    listeners: () => listeners.size,
    arrival: arrived,
  };
};

test('it is at the first of its relays, and only there', async () => {
  const { first, second, hosted } = await housed();
  await (await first.callers.next()).letIn();
  await vi.waitFor(() => {
    expect(hosted()).toBe(1);
  });
  expect(second.callers.size()).toBe(0);
});

test('when another is chosen it moves, but the app that did it gets its answer first', async () => {
  const { first, second, choose, hosted } = await housed();
  const before = await first.callers.next();
  await before.letIn();
  await before.ping();
  choose([second, first]);
  vi.advanceTimersByTime(4000);
  await before.ping();
  expect(hosted()).toBe(1);
  vi.advanceTimersByTime(1000);
  expect(hosted()).toBe(0);
  expect(await before.closed).toBe(1000);
  await (await second.callers.next()).letIn();
  expect(first.callers.size()).toBe(0);
});

test('it moves each time another is chosen', async () => {
  const { first, second, choose } = await housed();
  await (await first.callers.next()).letIn();
  choose([second]);
  vi.advanceTimersByTime(5000);
  await (await second.callers.next()).letIn();
  choose([first]);
  vi.advanceTimersByTime(5000);
  await (await first.callers.next()).letIn();
  expect(second.callers.size()).toBe(0);
});

test('it stays while the first one is the same, or something else has changed', async () => {
  const { first, second, choose, hosted } = await housed();
  const caller = await first.callers.next();
  await caller.letIn();
  await caller.ping();
  choose([first]);
  vi.advanceTimersByTime(5000);
  choose([second], 'queue');
  vi.advanceTimersByTime(5000);
  await caller.ping();
  expect(hosted()).toBe(1);
  expect([first.callers.size(), second.callers.size()]).toEqual([0, 0]);
});

test('closed, it goes nowhere any more, also if it was about to move', async () => {
  const { first, second, choose, listeners } = await housed();
  const caller = await first.callers.next();
  await caller.letIn();
  choose([second]);
  end();
  expect(await caller.closed).toBe(1000);
  vi.advanceTimersByTime(60_000);
  expect(second.callers.size()).toBe(0);
  expect(listeners()).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

const stays = new AbortController().signal;

test('it is where its link leads only once it is in its room there', async () => {
  const { first, second, choose, arrival: arrived } = await housed();
  expect(arrived.isThere()).toBe(false);
  const began = arrived.within(40, stays);
  await (await first.callers.next()).letIn();
  expect(await began).toBe(true);
  expect(arrived.isThere()).toBe(true);
  choose([second]);
  expect(arrived.isThere()).toBe(false);
  const moved = arrived.within(40, stays);
  vi.advanceTimersByTime(5000);
  await (await second.callers.next()).letIn();
  expect(await moved).toBe(true);
  expect(arrived.isThere()).toBe(true);
});

test('chosen and taken back before it moved, it is there still', async () => {
  const { first, second, choose, arrival: arrived } = await housed();
  const began = arrived.within(40, stays);
  await (await first.callers.next()).letIn();
  await began;
  choose([second]);
  const back = arrived.within(40, stays);
  choose([first]);
  expect(await back).toBe(true);
});

test('its room is over: it is not there until it is in again', async () => {
  const { first, arrival: arrived } = await housed();
  const began = arrived.within(40, stays);
  const caller = await first.callers.next();
  await caller.letIn();
  await began;
  caller.socket.close();
  await vi.waitFor(() => {
    expect(arrived.isThere()).toBe(false);
  });
  const again = arrived.within(40, stays);
  vi.advanceTimersByTime(1000);
  await (await first.callers.next()).letIn();
  expect(await again).toBe(true);
});
