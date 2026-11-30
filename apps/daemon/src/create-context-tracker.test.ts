import type { Ephemeral } from '@flux/protocol';
import { expect, test } from 'vitest';

import { createContextTracker } from './create-context-tracker.ts';
import { createEventLog } from './create-event-log.ts';
import type { PushMessage } from './create-notifier.ts';
import { createSessionStore } from './create-session-store.ts';
import { createSettingsStore } from './create-settings-store.ts';
import { openDatabase } from './open-database.ts';

// ADR 0042 § 20, the visibility half: every rule against the real session and settings stores,
// with the frames and pushes the tracker sends collected.

const now = new Date('2026-11-30T10:00:00.000Z');

const setup = () => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const settings = createSettingsStore({ db, reposDir: '/r' });
  for (const session of ['s1', 's2']) {
    sessions.create({
      session,
      title: session,
      repo: '/r',
      worktree: `/w/${session}`,
      branch: 'b',
      base: 'HEAD',
      harness: 'claude',
    });
  }
  const frames: Ephemeral[] = [];
  const pushes: PushMessage[] = [];
  const tracker = createContextTracker({ sessions, settings, now: () => now });
  tracker.connect({
    emitEphemeral: (message) => {
      frames.push(message);
    },
    push: (message) => {
      pushes.push(message);
      return Promise.resolve();
    },
  });
  const summary = (session: string) => sessions.list().find((s) => s.session === session);
  return { sessions, settings, tracker, frames, pushes, summary };
};

const frame = (contextTokens: number | undefined, contextLevel: string, ring = false) => ({
  type: 'session.context',
  session: 's1',
  ...(contextTokens === undefined ? {} : { contextTokens }),
  contextLevel,
  ...(ring ? { ring: true } : {}),
});

test('a reading is the size; the level is sent when it changes, and the summary shows both', () => {
  const { tracker, frames, summary } = setup();
  expect(summary('s1')).not.toHaveProperty('contextTokens');
  tracker.reading('s1', 40_000, undefined, false);
  tracker.reading('s1', 90_000, undefined, false);
  expect(frames).toEqual([]);
  tracker.reading('s1', 150_001, undefined, false);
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

test('crossing red from a reading pushes once and rings; staying red does not repeat it', () => {
  const { tracker, frames, pushes } = setup();
  tracker.reading('s1', 200_000, undefined, false);
  expect(pushes).toEqual([]);
  tracker.reading('s1', 312_400, undefined, false);
  expect(pushes).toEqual([
    {
      session: 's1',
      type: 'context-red',
      summary: 'Context is 312k tokens, past the 300k red line. Compact or clear the session.',
    },
  ]);
  expect(frames.at(-1)).toEqual(frame(312_400, 'red', true));
  tracker.reading('s1', 330_000, undefined, false);
  tracker.reading('s1', 290_000, undefined, false);
  tracker.reading('s1', 340_000, undefined, false);
  expect(pushes).toHaveLength(1);
  expect(frames.filter((f) => 'ring' in f)).toHaveLength(1);
});

// A level is lowered only by a size 20% under the threshold of the level it is lowered from, one
// level at a time, so a session hovering at red is not pushed on every reading.
test('red re-arms only after a reading 20% under red', () => {
  const { tracker, pushes } = setup();
  tracker.reading('s1', 310_000, undefined, false);
  tracker.reading('s1', 241_000, undefined, false);
  tracker.reading('s1', 305_000, undefined, false);
  expect(pushes).toHaveLength(1);
  tracker.reading('s1', 240_000, undefined, false);
  tracker.reading('s1', 305_000, undefined, false);
  expect(pushes).toHaveLength(2);
  // One straight to 100k drops both levels: under 80% of red, then under 80% of high.
  tracker.reading('s1', 100_000, undefined, false);
  tracker.reading('s1', 301_000, undefined, false);
  expect(pushes).toHaveLength(3);
});

test('an operator at the session gets no push and no ring; their idle push names the size', () => {
  const { tracker, frames, pushes } = setup();
  tracker.reading('s1', 320_000, undefined, true);
  expect(pushes).toEqual([]);
  expect(frames).toEqual([frame(320_000, 'red')]);
  expect(tracker.idleNote('s1')).toBe('Context is 320k tokens (red).');
  expect(tracker.idleNote('s1')).toBeNull();
  // The crossing is done: a later reading in a turn nobody is at does not push it again.
  tracker.reading('s1', 330_000, undefined, false);
  expect(pushes).toEqual([]);
});

test('with every notify toggle off nothing pushes or rings, and the crossing is still done', () => {
  const { tracker, settings, frames, pushes } = setup();
  settings.set({ notifyOnAsk: false, notifyOnIdle: false, notifyOnDone: false });
  tracker.reading('s1', 320_000, undefined, false);
  expect(frames).toEqual([frame(320_000, 'red')]);
  settings.set({ notifyOnIdle: true });
  tracker.reading('s1', 330_000, undefined, false);
  expect(pushes).toEqual([]);
});

test('with the idle push off, an operator crossing leaves no note behind', () => {
  const { tracker, settings } = setup();
  settings.set({ notifyOnIdle: false });
  tracker.reading('s1', 320_000, undefined, true);
  expect(tracker.idleNote('s1')).toBeNull();
});

test('an archived session is levelled but never pushed', () => {
  const { tracker, sessions, frames, pushes } = setup();
  sessions.setArchived('s1', true);
  tracker.reading('s1', 320_000, undefined, false);
  expect(pushes).toEqual([]);
  expect(frames).toEqual([frame(320_000, 'red')]);
});

// A known window caps the thresholds at 75% and 90% of it, so a 200k model is red past 180k.
test('a known window caps both thresholds', () => {
  const { tracker, pushes, summary } = setup();
  tracker.reading('s1', 100_000, 200_000, false);
  tracker.reading('s1', 151_000, 200_000, false);
  expect(summary('s1')?.contextLevel).toBe('high');
  tracker.reading('s1', 181_000, 200_000, false);
  expect(summary('s1')?.contextLevel).toBe('red');
  expect(pushes[0]?.summary).toContain('past the 180k red line');
});

// A rise only the reading's new window produces (after /model or a restart) is silent; a level
// the new window lowers lowers `notified` with it.
test('a rise from the new window alone is silent; a fall from it lowers what was done', () => {
  const { tracker, pushes, summary } = setup();
  tracker.reading('s1', 185_000, 200_000, false);
  expect(summary('s1')?.contextLevel).toBe('red');
  expect(pushes).toEqual([]);
  // Moving to a 1M model: the level falls to high and red is armed again at once.
  tracker.reading('s1', 190_000, 1_000_000, false);
  expect(summary('s1')?.contextLevel).toBe('high');
  tracker.reading('s1', 301_000, 1_000_000, false);
  expect(pushes).toHaveLength(1);
});

test('clearing the window re-judges without it and lowers what was done', () => {
  const { tracker, frames, pushes, summary } = setup();
  tracker.reading('s1', 100_000, 200_000, false);
  tracker.reading('s1', 190_000, 200_000, false);
  expect(pushes).toHaveLength(1);
  tracker.windowCleared('s1');
  expect(summary('s1')?.contextLevel).toBe('high');
  expect(frames.at(-1)).toEqual(frame(190_000, 'high'));
  tracker.windowCleared('s1');
  expect(frames).toHaveLength(2);
  tracker.reading('s1', 301_000, undefined, false);
  expect(pushes).toHaveLength(2);
});

// The boundary's postTokens leaves out the system prompt and tools: shown, never judged. The
// level holds, the turn's `turn.ended` carries the size before, and the first reading after is
// the post-compaction size every rule reads.
test('a compaction shows its size after, holds the level, and the next reading is judged', () => {
  const { tracker, frames, pushes, summary } = setup();
  tracker.reading('s1', 320_000, undefined, false);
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
  tracker.reading('s1', 75_000, undefined, false);
  expect(summary('s1')).toMatchObject({ contextTokens: 75_000, contextLevel: 'ok' });
  expect(tracker.turnEnded('s1')).toBe(75_000);
  tracker.reading('s1', 301_000, undefined, false);
  expect(pushes).toHaveLength(2);
});

test('a compaction with no size after (pi) keeps showing the size before', () => {
  const { tracker, summary } = setup();
  tracker.reading('s1', 160_000, undefined, false);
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

test('a clear forgets the size, re-arms red, and drops a pending note', () => {
  const { tracker, frames, pushes, summary } = setup();
  tracker.reading('s1', 320_000, undefined, true);
  tracker.compacted('s1', 20_000);
  tracker.cleared('s1');
  expect(summary('s1')).not.toHaveProperty('contextTokens');
  expect(summary('s1')).not.toHaveProperty('contextLevel');
  expect(summary('s1')?.compactedAt).toBe('2026-11-30T10:00:00.000Z');
  expect(frames.at(-1)).toEqual(frame(undefined, 'ok'));
  expect(tracker.idleNote('s1')).toBeNull();
  expect(tracker.turnEnded('s1')).toBeUndefined();
  tracker.reading('s1', 310_000, undefined, false);
  expect(pushes).toHaveLength(1);
});

// A threshold change re-levels every session at once and silently: a column above the new level
// is lowered to it (the 20% rule is for readings), one below is raised without a push.
test('a threshold change re-levels every session silently and sends each its mark', () => {
  const { tracker, settings, frames, pushes, summary } = setup();
  tracker.reading('s1', 170_000, undefined, false);
  settings.set({ contextHighTokens: 200_000 });
  tracker.relevelAll();
  expect(summary('s1')?.contextLevel).toBe('ok');
  // s2 has no size, so it is not sent.
  expect(frames.at(-1)).toEqual(frame(170_000, 'ok'));
  expect(frames).toHaveLength(2);
  // Lowering red under the size makes it red with no push; the crossing then counts as done.
  settings.set({ contextHighTokens: 100_000, contextRedTokens: 160_000 });
  tracker.relevelAll();
  expect(summary('s1')?.contextLevel).toBe('red');
  tracker.reading('s1', 175_000, undefined, false);
  expect(pushes).toEqual([]);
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
  tracker.reading('s1', 320_000, undefined, false);
  tracker.compacted('s1', 1);
  expect(sessions.context('s1').compactedAt).toMatch(/^\d{4}-/u);
  expect(sessions.context('s1').notified).toBe('red');
});
