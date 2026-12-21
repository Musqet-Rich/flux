import { expect, test } from 'vitest';

import { contextTrackerHarness } from '../test/context-tracker-harness.ts';
import { createContextTracker } from './create-context-tracker.ts';
import { createEventLog } from './create-event-log.ts';
import { createSessionStore } from './create-session-store.ts';
import { createSettingsStore } from './create-settings-store.ts';
import { openDatabase } from './open-database.ts';

// ADR 0042 § 20, the visibility half: every rule against the real session and settings stores,
// with the frames the tracker sends collected.

const setup = () => contextTrackerHarness();

const frame = (contextTokens: number | undefined, contextLevel: string) => ({
  type: 'session.context',
  session: 's1',
  ...(contextTokens === undefined ? {} : { contextTokens }),
  contextLevel,
});

test('a reading is the size; the level is sent when it changes, and the summary shows both', () => {
  const { tracker, frames, summary } = setup();
  expect(summary('s1')).not.toHaveProperty('contextTokens');
  tracker.reading('s1', 40_000);
  tracker.reading('s1', 90_000);
  expect(frames).toEqual([]);
  tracker.reading('s1', 150_001);
  expect(frames).toEqual([frame(150_001, 'high')]);
  expect(summary('s1')).toMatchObject({ contextTokens: 150_001, contextLevel: 'high' });
  // A turn's end sends the size whatever the level, and is what `turn.ended` carries.
  expect(tracker.turnEnded('s1')).toBe(150_001);
  expect(frames.at(-1)).toEqual(frame(150_001, 'high'));
});

test('a session with no reading has nothing to stamp and sends nothing at turn end', () => {
  const { tracker, frames } = setup();
  expect(tracker.turnEnded('s1')).toBeUndefined();
  expect(frames).toEqual([]);
});

// ADR 0060 § 1: context housekeeping is never pushed, so a crossing only moves the mark and what
// counts as told (`notified`, which a routed session's entries read).
test('crossing red from a reading is shown, never pushed or rung, and counts as told', () => {
  const { tracker, frames, sessions } = setup();
  tracker.reading('s1', 200_000);
  tracker.reading('s1', 312_400);
  expect(frames).toEqual([frame(200_000, 'high'), frame(312_400, 'red')]);
  expect(sessions.context('s1').notified).toBe('red');
});

// A level is lowered only by a size 20% under the threshold of the level it is lowered from, one
// level at a time, so a session hovering at red is not told again on every reading.
test('red re-arms only after a reading 20% under red', () => {
  const { tracker, sessions } = setup();
  const notified = () => sessions.context('s1').notified;
  tracker.reading('s1', 310_000);
  tracker.reading('s1', 241_000);
  expect(notified()).toBe('red');
  tracker.reading('s1', 240_000);
  expect(notified()).toBe('high');
  // One straight to 100k drops both levels: under 80% of red, then under 80% of high.
  tracker.reading('s1', 310_000);
  tracker.reading('s1', 100_000);
  expect(notified()).toBe('ok');
});

test('an archived session is levelled all the same', () => {
  const { tracker, sessions, frames } = setup();
  sessions.setArchived('s1', true);
  tracker.reading('s1', 320_000);
  expect(frames).toEqual([frame(320_000, 'red')]);
});

// A known window caps the thresholds at 75% and 90% of it, so a 200k model is red past 180k.
test('a known window caps both thresholds', () => {
  const { tracker, summary } = setup();
  tracker.reading('s1', 100_000, 200_000);
  tracker.reading('s1', 151_000, 200_000);
  expect(summary('s1')?.contextLevel).toBe('high');
  tracker.reading('s1', 181_000, 200_000);
  expect(summary('s1')?.contextLevel).toBe('red');
});

// A rise only the reading's new window produces (after /model or a restart onto another model)
// is silent; a level the new window lowers lowers `notified` with it.
test('a rise from the new window alone is silent; a fall from it lowers what was done', () => {
  const { tracker, sessions, summary } = setup();
  tracker.reading('s1', 185_000, 1_000_000);
  tracker.windowCleared('s1');
  tracker.reading('s1', 185_000, 200_000);
  expect(summary('s1')?.contextLevel).toBe('red');
  // Moving to a 1M model: the level falls to high, and so does what was told.
  tracker.reading('s1', 190_000, 1_000_000);
  expect(summary('s1')?.contextLevel).toBe('high');
  expect(sessions.context('s1').notified).toBe('high');
});

test('clearing the window re-judges without it and lowers what was done', () => {
  const { tracker, frames, sessions, summary } = setup();
  tracker.reading('s1', 100_000, 200_000);
  tracker.reading('s1', 190_000, 200_000);
  tracker.windowCleared('s1');
  expect(summary('s1')?.contextLevel).toBe('high');
  expect(sessions.context('s1').notified).toBe('high');
  expect(frames.at(-1)).toEqual(frame(190_000, 'high'));
  tracker.windowCleared('s1');
  expect(frames).toHaveLength(2);
});

// The boundary's postTokens leaves out the system prompt and tools: shown, never judged. The
// level holds, the turn's `turn.ended` carries the size before, and the first reading after is
// the post-compaction size every rule reads.
test('a compaction shows its size after, holds the level, and the next reading is judged', () => {
  const { tracker, frames, sessions, summary } = setup();
  tracker.reading('s1', 320_000);
  tracker.compacted('s1', 30_000);
  expect(summary('s1')).toMatchObject({
    contextTokens: 30_000,
    contextLevel: 'red',
    compactedAt: '2026-11-30T10:00:00.000Z',
  });
  expect(tracker.turnEnded('s1')).toBe(320_000);
  expect(frames.at(-1)).toEqual(frame(30_000, 'red'));
  // A second boundary before any reading keeps the first held size.
  tracker.compacted('s1', 25_000);
  expect(tracker.turnEnded('s1')).toBe(320_000);
  tracker.reading('s1', 75_000);
  expect(summary('s1')).toMatchObject({ contextTokens: 75_000, contextLevel: 'ok' });
  expect(tracker.turnEnded('s1')).toBe(75_000);
  expect(sessions.context('s1').notified).toBe('ok');
});

test('a compaction with no size after (pi) keeps showing the size before', () => {
  const { tracker, summary } = setup();
  tracker.reading('s1', 160_000);
  tracker.compacted('s1');
  expect(summary('s1')).toMatchObject({ contextTokens: 160_000, contextLevel: 'high' });
  expect(summary('s1')?.compactedAt).toBe('2026-11-30T10:00:00.000Z');
});

test('a compaction before any reading shows its size and holds nothing', () => {
  const { tracker, summary } = setup();
  tracker.compacted('s1', 20_000);
  expect(summary('s1')).toMatchObject({ contextTokens: 20_000, contextLevel: 'ok' });
  expect(tracker.turnEnded('s1')).toBe(20_000);
});

test('a clear forgets the size and re-arms red', () => {
  const { tracker, frames, sessions, summary } = setup();
  tracker.reading('s1', 320_000);
  tracker.compacted('s1', 20_000);
  tracker.cleared('s1');
  expect(summary('s1')).not.toHaveProperty('contextTokens');
  expect(summary('s1')).not.toHaveProperty('contextLevel');
  expect(summary('s1')?.compactedAt).toBe('2026-11-30T10:00:00.000Z');
  expect(frames.at(-1)).toEqual(frame(undefined, 'ok'));
  expect(sessions.context('s1').notified).toBe('ok');
  expect(tracker.turnEnded('s1')).toBeUndefined();
});

// A threshold change re-levels every session at once and silently: a column above the new level
// is lowered to it (the 20% rule is for readings), one below is raised silently.
test('a threshold change re-levels every session silently and sends each its mark', () => {
  const { tracker, settings, frames, sessions, summary } = setup();
  tracker.reading('s1', 170_000);
  settings.set({ contextHighTokens: 200_000, contextDenyTokens: 250_000 });
  tracker.relevelAll();
  expect(summary('s1')?.contextLevel).toBe('ok');
  // s2 has no size, so it is not sent.
  expect(frames.at(-1)).toEqual(frame(170_000, 'ok'));
  expect(frames).toHaveLength(2);
  // Lowering red under the size makes it red; the crossing then counts as done.
  settings.set({ contextHighTokens: 100_000, contextRedTokens: 160_000 });
  tracker.relevelAll();
  expect(summary('s1')?.contextLevel).toBe('red');
  expect(sessions.context('s1').notified).toBe('red');
});

test('before the sinks are connected, nothing is sent and nothing breaks', () => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const settings = createSettingsStore({ db, reposDir: '/r' });
  sessions.create({
    session: 's1',
    title: 't',
    repo: '/r',
    worktree: '/w',
    branch: 'b',
    base: 'HEAD',
    harness: 'claude',
  });
  const tracker = createContextTracker({ sessions, settings });
  tracker.reading('s1', 320_000);
  tracker.compacted('s1', 1);
  expect(sessions.context('s1').compactedAt).toMatch(/^\d{4}-/u);
  expect(sessions.context('s1').notified).toBe('red');
});
