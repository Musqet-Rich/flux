import { expect, test } from 'vitest';

import { contextTrackerHarness } from '../test/context-tracker-harness.ts';

// ADR 0042 § 20: a routed session's rise is its manager's `context-high` entry instead of the
// red push; an unrouted one pushes at red as before. The router is stood in for by a sink that
// routes `s1` only.

const routedHarness = () => {
  const h = contextTrackerHarness();
  const routed: unknown[][] = [];
  const released: [string, boolean][] = [];
  h.tracker.connect({
    emitEphemeral: (frame) => {
      h.frames.push(frame);
    },
    push: (message) => {
      h.pushes.push(message);
      return Promise.resolve();
    },
    routeHigh: (session, level, tokens, failed) => {
      routed.push(failed === undefined ? [session, level, tokens] : [session, level, failed]);
      return session === 's1';
    },
    released: (session, pushed) => {
      released.push([session, pushed]);
    },
  });
  return { ...h, routed, released };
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

// The routed failure pushes alone, not the crossings.
const failures = (h: ReturnType<typeof routedHarness>) =>
  h.routed.filter((r) => typeof r[2] === 'string');

const failedAt = (h: ReturnType<typeof routedHarness>, session: string, fold: boolean): void => {
  h.tracker.reading(session, 200_000, undefined, false);
  h.tracker.sequenceEnded(session, { outcome: 'failed', seen: 'high', cause: 'x', fold });
};

test('a failure push is routed waking; a folded one is heard once its idle push goes', () => {
  const h = routedHarness();
  failedAt(h, 's1', false);
  failedAt(h, 's2', true);
  expect(failures(h)).toEqual([
    ['s1', 'high', 'pushed'],
    ['s2', 'high', 'folded'],
  ]);
  expect(h.sessions.context('s2').pushed).toBe('ok');
  expect(h.tracker.idleNote('s2')).toMatchObject({ force: true });
  expect(h.released).toEqual([['s2', true]]);
  expect(h.sessions.context('s2').pushed).toBe('high');
});

test('a folded push dropped with a caused exit releases unheard; a crash pushes it on its own', () => {
  const h = routedHarness();
  failedAt(h, 's1', true);
  failedAt(h, 's2', true);
  h.tracker.exited('s1', 'carries');
  expect(h.released).toEqual([]);
  h.tracker.exited('s1', 'caused');
  h.tracker.exited('s2', 'crash');
  expect(h.released).toEqual([
    ['s1', false],
    ['s2', true],
  ]);
  expect([h.sessions.context('s1').pushed, h.pushes.map((p) => p.session)]).toEqual(['ok', ['s2']]);
});

test('a still-red push after a sequence is routed waking too', () => {
  const h = routedHarness();
  h.tracker.reading('s1', 320_000, undefined, false);
  h.tracker.compacted('s1', 250_000);
  h.tracker.sequenceEnded('s1', { outcome: 'succeeded', seen: 'red', fold: false });
  h.tracker.reading('s1', 325_000, undefined, false);
  expect(h.routed.at(-1)).toEqual(['s1', 'red', 'pushed']);
});
