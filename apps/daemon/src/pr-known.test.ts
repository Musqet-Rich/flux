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

// Just enough of a state to keep.
const state = { headSha: 'a', labels: [], checks: { state: null, runs: [] } } as unknown as PrState;

test("a read keeps its state and time, and a null one GitHub's refusal", () => {
  const known = prKnown();
  known.see(ref(1), state, 't1', 'FORBIDDEN');
  expect(known.get(ref(1))).toEqual({ state, at: 't1' });
  known.see(ref(1), null, 't2', 'FORBIDDEN');
  expect(known.get(ref(1))).toEqual({ state: null, at: 't2', refused: 'FORBIDDEN' });
});
