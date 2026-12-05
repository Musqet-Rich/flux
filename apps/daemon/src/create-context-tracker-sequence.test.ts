import { expect, test } from 'vitest';

import { contextTrackerHarness } from '../test/context-tracker-harness.ts';
import { contextRearm } from './context-rearm.ts';
import type { ContextState } from './create-session-store.ts';

// The tracker's side of the nudge sequence (ADR 0042 § 20): what a write is nudged for, readings
// inside a sequence, a sequence's failed or still-red compaction, the input estimate taken off
// the first reading after a compaction, and the growth re-arm from the compaction's size.

const t = { high: 150_000, red: 300_000 };

const state = (over: Partial<ContextState>): ContextState => ({
  tokens: null,
  held: null,
  level: 'ok',
  window: null,
  notified: 'ok',
  compactedAt: null,
  nudged: 'ok',
  pushed: 'ok',
  baseline: null,
  rearm: { notified: false, nudged: false },
  ...over,
});

test('a write is nudged once per level, and not while a compaction is still to be read', () => {
  const h = contextTrackerHarness();
  h.tracker.reading('s1', 100_000, undefined, false);
  expect(h.tracker.nudgeDue('s1')).toBe(false);
  h.tracker.reading('s1', 160_000, undefined, false);
  expect(h.tracker.nudgeDue('s1')).toBe(true);
  h.tracker.compacted('s1', 40_000);
  expect(h.tracker.nudgeDue('s1')).toBe(false);
  h.tracker.reading('s1', 170_000, undefined, false);
  // Any successful compaction raises `nudged` to its size's level: no second, useless sequence.
  expect(h.sessions.context('s1')).toMatchObject({ nudged: 'high', baseline: 170_000 });
  expect(h.tracker.nudgeDue('s1')).toBe(false);
});

test('a reading inside a sequence moves the mark and nothing else', () => {
  const h = contextTrackerHarness();
  expect(h.tracker.reading('s1', 320_000, undefined, false, true)).toBe('red');
  expect(h.pushes).toEqual([]);
  expect(h.sessions.context('s1')).toMatchObject({ tokens: 320_000, level: 'red', notified: 'ok' });
  expect(h.frames.at(-1)).toEqual({
    type: 'session.context',
    session: 's1',
    contextTokens: 320_000,
    contextLevel: 'red',
  });
});

test("a sequence's compaction that leaves the session red pushes once, less the input sent", () => {
  const h = contextTrackerHarness();
  h.tracker.reading('s1', 320_000, undefined, false);
  h.tracker.compacted('s1', 250_000);
  h.tracker.sequenceEnded('s1', { outcome: 'succeeded', seen: 'red', fold: false });
  h.tracker.sent('s1', 15_000);
  h.tracker.reading('s1', 325_000, undefined, false);
  expect(h.pushes.map((p) => p.summary)).toEqual([
    'Context is 320k tokens, past the 300k red line. Compact or clear the session.',
    'Still red after compacting: context is 310k tokens.',
  ]);
  expect(h.sessions.context('s1')).toMatchObject({ baseline: 310_000, notified: 'red' });
  expect(h.frames.at(-1)).toMatchObject({ ring: true });
});

test('the input estimate brings a compaction under the line: no still-red push', () => {
  const h = contextTrackerHarness();
  h.tracker.reading('s1', 320_000, undefined, false);
  h.tracker.compacted('s1', 40_000);
  h.tracker.sequenceEnded('s1', { outcome: 'succeeded', seen: 'red', fold: false });
  h.tracker.sent('s1', 55_000);
  h.tracker.reading('s1', 340_000, undefined, true);
  expect(h.pushes).toHaveLength(1);
  // 285k is amber, but within 20% of red, so red stays done for both columns.
  expect(h.sessions.context('s1')).toMatchObject({
    level: 'red',
    notified: 'red',
    nudged: 'red',
    baseline: 285_000,
  });
});

test('a failed compaction pushes, or folds into the idle push, and re-arms from its size', () => {
  const h = contextTrackerHarness();
  h.tracker.reading('s1', 200_000, undefined, false);
  h.tracker.sequenceEnded('s1', {
    outcome: 'failed',
    seen: 'high',
    cause: 'the agent crashed',
    fold: true,
  });
  expect(h.pushes).toEqual([]);
  expect(h.tracker.idleNote('s1')).toEqual({
    text: 'Compaction failed (the agent crashed). Context is 200k tokens.',
    force: true,
  });
  expect(h.sessions.context('s1')).toMatchObject({ nudged: 'high', baseline: 200_000 });
  // An ok session is not pushed about a compaction that failed.
  h.tracker.reading('s2', 10_000, undefined, false);
  h.tracker.sequenceEnded('s2', { outcome: 'failed', seen: 'ok', fold: false });
  expect(h.pushes).toEqual([]);
});

test('a folded push heard after a re-level raises only what was told, capped by it', () => {
  const h = contextTrackerHarness();
  // An operator's reading: the crossing is folded too (which raises `pushed` already).
  h.tracker.reading('s2', 320_000, undefined, true);
  h.tracker.sequenceEnded('s2', { outcome: 'failed', seen: 'red', cause: 'x', fold: true });
  h.settings.set({ contextHighTokens: 350_000, contextRedTokens: 400_000 });
  h.tracker.relevelAll();
  h.tracker.idleNote('s2');
  // The re-level lowered `notified` and `pushed`; the idle push carrying the fold doesn't raise
  // them back.
  expect(h.sessions.context('s2')).toMatchObject({ notified: 'ok', pushed: 'ok' });
});

test('growth of 50k past the compaction re-arms a level still held, once per column', () => {
  const h = contextTrackerHarness();
  h.tracker.reading('s1', 320_000, undefined, false);
  h.tracker.compacted('s1', 280_000);
  h.tracker.reading('s1', 290_000, undefined, false);
  // Landing at 290k under a 300k red: red stays done (not 20% under), amber is the size's own.
  expect(h.sessions.context('s1')).toMatchObject({ notified: 'red', nudged: 'high' });
  h.tracker.reading('s1', 335_000, undefined, false);
  expect(h.pushes).toHaveLength(1);
  h.tracker.reading('s1', 341_000, undefined, false);
  expect(h.pushes).toHaveLength(2);
  expect(h.tracker.nudgeDue('s1')).toBe(true);
  h.tracker.reading('s1', 400_000, undefined, false);
  expect(h.pushes).toHaveLength(2);
});

test('a clear lowers every column and forgets the baseline', () => {
  const h = contextTrackerHarness();
  h.tracker.reading('s1', 320_000, undefined, false);
  h.tracker.sequenceEnded('s1', { outcome: 'failed', seen: 'red', fold: false });
  h.tracker.cleared('s1');
  expect(h.sessions.context('s1')).toMatchObject({
    nudged: 'ok',
    pushed: 'ok',
    baseline: null,
    rearm: { notified: false, nudged: false },
  });
});

test('the re-arm fires only past both the threshold and the baseline plus 50k', () => {
  const c = state({ notified: 'red', nudged: 'high', baseline: 290_000 });
  const armed = { ...c, rearm: { notified: true, nudged: true } };
  expect(contextRearm.grow(armed, 335_000, t, null)).toEqual(armed);
  const fired = contextRearm.grow(armed, 341_000, t, null);
  expect(fired).toMatchObject({ notified: 'high', nudged: 'ok', baseline: null });
  expect(contextRearm.grow(c, 400_000, t, null)).toMatchObject({ notified: 'red', nudged: 'high' });
  expect(contextRearm.grow(state({}), 400_000, t, null)).toEqual(state({}));
});

test('the size after a compaction is never below the boundary figure', () => {
  const c = state({ notified: 'red', nudged: 'ok', pushed: 'red' });
  const after = contextRearm.postCompaction(c, 60_000, 50_000, 30_000, t);
  expect(after.size).toBe(50_000);
  expect(after.next).toMatchObject({ notified: 'ok', nudged: 'ok', pushed: 'ok' });
});
