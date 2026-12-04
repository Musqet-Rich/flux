import { expect, test } from 'vitest';

import { contextTrackerHarness } from '../test/context-tracker-harness.ts';

// ADR 0042 § 20: the idle push's size note, a first window, and a tracker after a restart.

// The idle push replaces the red one on the lock screen (both are tagged by session), so the
// turn's idle push says the size too, whether or not the red push went out.
test('a red push is followed by a note for the same turn idle push, once', () => {
  const { tracker, pushes } = contextTrackerHarness();
  tracker.reading('s1', 320_000, undefined, false);
  expect(pushes.map((p) => p.type)).toEqual(['context-red']);
  expect(tracker.idleNote('s1')).toEqual({ text: 'Context is 320k tokens (red).', force: false });
  expect(tracker.idleNote('s1')).toBeNull();
  expect(tracker.idleNote('s2')).toBeNull();
});

test('a compaction or the agent exiting drops a pending note', () => {
  const { tracker } = contextTrackerHarness();
  tracker.reading('s1', 320_000, undefined, false);
  tracker.compacted('s1', 20_000);
  expect(tracker.idleNote('s1')).toBeNull();
  tracker.reading('s2', 320_000, undefined, true);
  tracker.exited('s2');
  expect(tracker.idleNote('s2')).toBeNull();
});

// A session that never stored a window (its first reading, or the first after an upgrade) is
// judged by the window its reading names: only a model change makes such a rise silent.
test('a first reading red only by its window pushes', () => {
  const { tracker, pushes, summary } = contextTrackerHarness();
  tracker.reading('s1', 185_000, 200_000, false);
  expect(summary('s1')?.contextLevel).toBe('red');
  expect(pushes[0]?.summary).toContain('past the 180k red line');
});

// What has been done is in the session's columns, so a new tracker over the same database
// neither repeats the push nor forgets the window.
test('after a restart a crossing already pushed is not pushed again', () => {
  const first = contextTrackerHarness();
  first.tracker.reading('s1', 100_000, 200_000, false);
  first.tracker.reading('s1', 190_000, 200_000, false);
  expect(first.pushes).toHaveLength(1);
  const { tracker, pushes, summary } = contextTrackerHarness(first.db);
  expect(summary('s1')).toMatchObject({ contextTokens: 190_000, contextLevel: 'red' });
  tracker.reading('s1', 195_000, 200_000, false);
  expect(pushes).toEqual([]);
  // Under 80% of the 180k red line re-arms it, judged against the window stored before.
  tracker.reading('s1', 140_000, 200_000, false);
  tracker.reading('s1', 185_000, 200_000, false);
  expect(pushes).toHaveLength(1);
});
