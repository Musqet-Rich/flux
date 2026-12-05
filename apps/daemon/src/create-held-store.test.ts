import { expect, test } from 'vitest';

import { contextTrackerHarness } from '../test/context-tracker-harness.ts';
import { createHeldStore } from './create-held-store.ts';

// The nudge sequence's persisted record (ADR 0042 § 20): what survives a daemon restart.

const file = { id: 'a1', name: 'a.png', mime: 'image/png', size: 3, path: '/x/a.png' };

test('held writes keep their sender, kind, prompt and files, oldest first, until delivered', () => {
  const { db } = contextTrackerHarness();
  const held = createHeldStore(db);
  const manager = { kind: 'manager', manager: 'm1' } as const;
  held.hold('s1', { seq: 7, sender: manager, kind: 'write', prompt: 'b', files: [] });
  held.hold('s1', {
    seq: 5,
    sender: { kind: 'operator' },
    kind: 'command',
    prompt: '/x',
    files: [file],
  });
  held.hold('s2', { seq: 1, sender: { kind: 'other' }, kind: 'write', prompt: 'c', files: [] });
  held.hold('s2', { seq: 2, sender: { kind: 'wake' }, kind: 'write', prompt: 'd', files: [] });
  held.hold('s2', { seq: 3, sender: { kind: 'pr' }, kind: 'write', prompt: 'e', files: [] });
  held.hold('s2', { seq: 4, sender: { kind: 'script' }, kind: 'write', prompt: 'f', files: [] });
  const reopened = createHeldStore(db);
  expect(reopened.held('s1')).toEqual([
    { seq: 5, sender: { kind: 'operator' }, kind: 'command', prompt: '/x', files: [file] },
    { seq: 7, sender: manager, kind: 'write', prompt: 'b', files: [] },
  ]);
  expect(reopened.held('s2').map((w) => w.sender)).toEqual([
    { kind: 'other' },
    { kind: 'wake' },
    { kind: 'pr' },
    { kind: 'script' },
  ]);
  reopened.unhold('s1', 5);
  expect(reopened.held('s1').map((w) => w.seq)).toEqual([7]);
  reopened.release('s1');
  expect(reopened.held('s1')).toEqual([]);
  expect(reopened.sessions()).toEqual(['s2']);
});

test('a stored file list that does not parse reads as none', () => {
  const { db } = contextTrackerHarness();
  db.prepare(
    `INSERT INTO held_writes (session, seq, sender, kind, prompt, files) VALUES ('s1', 1, 'operator', 'write', 'a', 'not json'), ('s1', 2, 'operator', 'write', 'b', '[{"id":1}]')`,
  ).run();
  expect(
    createHeldStore(db)
      .held('s1')
      .map((w) => w.files),
  ).toEqual([[], []]);
});

test('the sequence row, the skip flag and the skipped ranges', () => {
  const { db } = contextTrackerHarness();
  const held = createHeldStore(db);
  expect(held.sequence('s1')).toBeNull();
  held.setSequence('s1', { phase: 'compact', landed: true });
  held.setSequence('s1', { phase: 'deliver', landed: true });
  expect(held.sequence('s1')).toEqual({ phase: 'deliver', landed: true });
  expect(held.sessions()).toEqual(['s1']);
  held.setSequence('s1', null);
  expect(held.sequence('s1')).toBeNull();
  db.prepare("INSERT INTO context_sequences (session, phase) VALUES ('s2', 'bogus')").run();
  expect(held.sequence('s2')).toEqual({ phase: 'nudge', landed: false });
  expect(held.skipNudge('s1')).toBe(false);
  held.setSkipNudge('s1', true);
  expect(held.skipNudge('s1')).toBe(true);
  held.setSkipNudge('s1', false);
  expect(held.skipNudge('s1')).toBe(false);
  held.addSkip('s1', 9, 12);
  held.addSkip('s1', 3, 5);
  expect(held.skips('s1')).toEqual([
    [3, 5],
    [9, 12],
  ]);
});
