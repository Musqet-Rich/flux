import { expect, test } from 'vitest';

import { contextTrackerHarness } from '../test/context-tracker-harness.ts';

// ADR 0042 § 20: a routed session's rise is its manager's `context-high` entry; nothing about
// context is pushed (ADR 0060 § 1). The harness's router stand-in records each rise offered.

test('each rise past what was told is offered to the router, an archived session excepted', () => {
  const { tracker, sessions, routed } = contextTrackerHarness();
  tracker.reading('s1', 160_000);
  tracker.reading('s1', 170_000);
  tracker.reading('s1', 310_000);
  sessions.setArchived('s2', true);
  tracker.reading('s2', 310_000);
  expect(routed).toEqual([
    ['s1', 'high', 160_000, false],
    ['s1', 'red', 310_000, false],
  ]);
});

test("a threshold change's rise is routed too, silently", () => {
  const { tracker, settings, routed } = contextTrackerHarness();
  tracker.reading('s1', 140_000);
  settings.set({ contextHighTokens: 120_000 });
  tracker.relevelAll();
  expect(routed).toEqual([['s1', 'high', 140_000, false]]);
});
