import { keyPair, memberId } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { BadRelay } from '../../test/bad-relay.ts';
import { badRelay } from '../../test/bad-relay.ts';
import type { Change } from '../log/facts.ts';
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
}

const nothing = (): void => {};

const housed = async (): Promise<Housed> => {
  const [first, second] = [await badRelay(), await badRelay()];
  const own = await keyPair.make();
  let relays = [first.url.origin, second.url.origin];
  let rooms = 0;
  const listeners = new Set<(change: Change) => void>();
  end = relayOfBox({
    box: await memberId.of(own.publicKey),
    own,
    warn: nothing,
    relays: () => relays,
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
