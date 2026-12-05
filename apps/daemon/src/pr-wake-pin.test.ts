import { afterEach, expect, test, vi } from 'vitest';

import { contextTrackerHarness } from '../test/context-tracker-harness.ts';
import { prWakePin } from './pr-wake-pin.ts';
import { prWakeStore } from './pr-wake-store.ts';

// The poller's pin over the real pr_wake store (ADR 0058).

afterEach(() => {
  vi.restoreAllMocks();
});

test("a session's pending background wait pins its PR, whatever the repo's case", () => {
  const store = prWakeStore(contextTrackerHarness().db);
  const pinned = prWakePin(store);
  store.put({
    session: 's1',
    ref: { owner: 'Musqet-Rich', name: 'Flux', number: 5 },
    until: 'merged',
    started: 1,
    deadline: 9,
  });
  expect([
    pinned('s1', { owner: 'musqet-rich', name: 'flux', number: 5 }),
    pinned('s1', { owner: 'musqet-rich', name: 'flux', number: 6 }),
    pinned('s2', { owner: 'Musqet-Rich', name: 'Flux', number: 5 }),
  ]).toEqual([true, false, false]);
});

test('a store that will not read pins the PR, and says so', () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const pinned = prWakePin({
    of: () => {
      throw new Error('locked');
    },
  });
  expect(pinned('s1', { owner: 'o', name: 'r', number: 1 })).toBe(true);
  expect(logged.mock.calls).toEqual([
    ["flux daemon: PR poller: reading s1's background waits: Error: locked"],
  ]);
});
