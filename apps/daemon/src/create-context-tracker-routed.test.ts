import { expect, test } from 'vitest';

import { contextTrackerHarness } from '../test/context-tracker-harness.ts';

// ADR 0042 § 20: a routed session's rise is its manager's `context-high` entry instead of the
// red push; an unrouted one pushes at red as before. The router is stood in for by a sink that
// routes `s1` only.

const routedHarness = () => {
  const h = contextTrackerHarness();
  const routed: [string, string, number][] = [];
  h.tracker.connect({
    emitEphemeral: (frame) => {
      h.frames.push(frame);
    },
    push: (message) => {
      h.pushes.push(message);
      return Promise.resolve();
    },
    routeHigh: (session, level, tokens) => {
      routed.push([session, level, tokens]);
      return session === 's1';
    },
  });
  return { ...h, routed };
};

test('each rise past what was told is offered to the router; a routed one never pushes', () => {
  const { tracker, pushes, routed } = routedHarness();
  tracker.reading('s1', 160_000, undefined, false);
  tracker.reading('s1', 170_000, undefined, false);
  tracker.reading('s1', 310_000, undefined, false);
  tracker.reading('s2', 310_000, undefined, false);
  expect(routed).toEqual([
    ['s1', 'high', 160_000],
    ['s1', 'red', 310_000],
    ['s2', 'red', 310_000],
  ]);
  expect(pushes.map((p) => p.session)).toEqual(['s2']);
});

test("a threshold change's rise is routed too, silently", () => {
  const { tracker, settings, pushes, routed } = routedHarness();
  tracker.reading('s1', 140_000, undefined, false);
  settings.set({ contextHighTokens: 120_000 });
  tracker.relevelAll();
  expect(routed).toEqual([['s1', 'high', 140_000]]);
  expect(pushes).toEqual([]);
});
