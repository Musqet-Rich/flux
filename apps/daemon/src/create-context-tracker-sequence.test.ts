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
  baseline: null,
  rearm: { notified: false, nudged: false },
  ...over,
});

test('a write is nudged once per level, and not while a compaction is still to be read', () => {
  const h = contextTrackerHarness();
  h.tracker.reading('s1', 100_000);
  expect(h.tracker.nudgeDue('s1')).toBe(false);
  h.tracker.reading('s1', 160_000);
  expect(h.tracker.nudgeDue('s1')).toBe(true);
  h.tracker.compacted('s1', 40_000);
  expect(h.tracker.nudgeDue('s1')).toBe(false);
  h.tracker.reading('s1', 170_000);
  // Any successful compaction raises `nudged` to its size's level: no second, useless sequence.
  expect(h.sessions.context('s1')).toMatchObject({ nudged: 'high', baseline: 170_000 });
  expect(h.tracker.nudgeDue('s1')).toBe(false);
});

test('a reading inside a sequence moves the mark and nothing else', () => {
  const h = contextTrackerHarness();
  expect(h.tracker.reading('s1', 320_000, undefined, true)).toBe('red');
  expect(h.routed).toEqual([]);
  expect(h.sessions.context('s1')).toMatchObject({ tokens: 320_000, level: 'red', notified: 'ok' });
  expect(h.frames.at(-1)).toEqual({
    type: 'session.context',
    session: 's1',
    contextTokens: 320_000,
    contextLevel: 'red',
  });
});

// ADR 0060 § 1: a failure is context housekeeping, never pushed; a routed session's manager gets
// a waking entry (the router's `contextHigh`, `failed`).
test("a sequence's compaction that leaves the session red is a failure, less the input sent", () => {
  const h = contextTrackerHarness();
  h.tracker.reading('s1', 320_000);
  h.tracker.compacted('s1', 250_000);
  h.tracker.sequenceEnded('s1', { outcome: 'succeeded', seen: 'red' });
  h.tracker.sent('s1', 15_000);
  h.tracker.reading('s1', 325_000);
  expect(h.routed).toEqual([
    ['s1', 'red', 320_000, false],
    ['s1', 'red', 310_000, true],
  ]);
  expect(h.sessions.context('s1')).toMatchObject({ baseline: 310_000, notified: 'red' });
  expect(h.frames.some((f) => 'ring' in f)).toBe(false);
});

test('the input estimate brings a compaction under the line: no failure', () => {
  const h = contextTrackerHarness();
  h.tracker.reading('s1', 320_000);
  h.tracker.compacted('s1', 40_000);
  h.tracker.sequenceEnded('s1', { outcome: 'succeeded', seen: 'red' });
  h.tracker.sent('s1', 55_000);
  h.tracker.reading('s1', 340_000);
  expect(h.routed).toHaveLength(1);
  // 285k is amber, but within 20% of red, so red stays done for both columns.
  expect(h.sessions.context('s1')).toMatchObject({
    level: 'red',
    notified: 'red',
    nudged: 'red',
    baseline: 285_000,
  });
});

test('a failed compaction is a failure at its level, and re-arms from its size', () => {
  const h = contextTrackerHarness();
  h.tracker.reading('s1', 200_000);
  h.tracker.sequenceEnded('s1', { outcome: 'failed', seen: 'high' });
  expect(h.routed.at(-1)).toEqual(['s1', 'high', 200_000, true]);
  expect(h.sessions.context('s1')).toMatchObject({ nudged: 'high', baseline: 200_000 });
  // An ok session, or an archived one, is no failure.
  h.tracker.reading('s2', 10_000);
  h.tracker.sequenceEnded('s2', { outcome: 'failed', seen: 'ok' });
  h.sessions.setArchived('s1', true);
  h.tracker.sequenceEnded('s1', { outcome: 'failed', seen: 'high' });
  expect(h.routed).toHaveLength(2);
});

test('growth of 50k past the compaction re-arms a level still held, once per column', () => {
  const h = contextTrackerHarness();
  h.tracker.reading('s1', 320_000);
  h.tracker.compacted('s1', 280_000);
  h.tracker.reading('s1', 290_000);
  // Landing at 290k under a 300k red: red stays done (not 20% under), amber is the size's own.
  expect(h.sessions.context('s1')).toMatchObject({ notified: 'red', nudged: 'high' });
  const reds = () => h.routed.filter(([, level]) => level === 'red').length;
  h.tracker.reading('s1', 335_000);
  expect(reds()).toBe(1);
  h.tracker.reading('s1', 341_000);
  expect(reds()).toBe(2);
  expect(h.tracker.nudgeDue('s1')).toBe(true);
  h.tracker.reading('s1', 400_000);
  expect(reds()).toBe(2);
});

test('a clear lowers every column and forgets the baseline', () => {
  const h = contextTrackerHarness();
  h.tracker.reading('s1', 320_000);
  h.tracker.sequenceEnded('s1', { outcome: 'failed', seen: 'red' });
  h.tracker.cleared('s1');
  expect(h.sessions.context('s1')).toMatchObject({
    nudged: 'ok',
    notified: 'ok',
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
  const c = state({ notified: 'red', nudged: 'ok' });
  const after = contextRearm.postCompaction(c, 60_000, 50_000, 30_000, t);
  expect(after.size).toBe(50_000);
  expect(after.next).toMatchObject({ notified: 'ok', nudged: 'ok' });
});

// The failure counts as told: a reading after it at the same level routes nothing more.
test('a failure raises what was told, so the next reading at its level is not routed again', () => {
  const h = contextTrackerHarness();
  h.tracker.reading('s1', 320_000, undefined, true);
  h.tracker.sequenceEnded('s1', { outcome: 'failed', seen: 'red' });
  h.tracker.reading('s1', 321_000);
  expect(h.routed).toEqual([['s1', 'red', 320_000, true]]);
});
