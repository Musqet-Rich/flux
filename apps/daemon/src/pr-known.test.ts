import { expect, test } from 'vitest';

import { prKnown } from './pr-known.ts';
import type { PrState } from './pr-poller-parse.ts';

// The poller's last read of each PR, kept for the PR tools after the PR leaves the list.

const ref = (number: number) => ({ owner: 'o', name: 'r', number });

test('keeps the latest sighting of each PR, whatever the case of its name', () => {
  const known = prKnown();
  known.see(ref(1), null, '2026-12-05T10:00:00Z');
  known.see({ owner: 'O', name: 'R', number: 1 }, null, '2026-12-05T10:01:00Z');
  expect(known.get(ref(1))).toEqual({ state: null, at: '2026-12-05T10:01:00Z' });
  expect(known.get(ref(2))).toBeUndefined();
});

test('past the cap the sighting seen longest ago goes first', () => {
  const known = prKnown(2);
  known.see(ref(1), null, 'a');
  known.see(ref(2), null, 'b');
  known.see(ref(1), null, 'c');
  known.see(ref(3), null, 'd');
  expect(known.get(ref(2))).toBeUndefined();
  expect(known.get(ref(1))?.at).toBe('c');
  expect(known.get(ref(3))?.at).toBe('d');
});

// Just enough of a state for the head's date.
const state = (headSha: string) =>
  ({ headSha, checks: { state: null, runs: [] } }) as unknown as PrState;

test('a head is dated from the first read of it, and a new head starts again', () => {
  const known = prKnown();
  known.see(ref(1), state('a'), 't1');
  known.see(ref(1), state('a'), 't2');
  expect(known.get(ref(1))).toMatchObject({ at: 't2', headSince: 't1' });
  known.see(ref(1), state('b'), 't3');
  expect(known.get(ref(1))?.headSince).toBe('t3');
  // A null read in between (GitHub said gone) forgets it.
  known.see(ref(1), null, 't4');
  known.see(ref(1), state('b'), 't5');
  expect(known.get(ref(1))?.headSince).toBe('t5');
});
