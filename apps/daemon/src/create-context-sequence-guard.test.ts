import { expect, test } from 'vitest';

import { sequenceHarness } from '../test/sequence-host.ts';

// The sequence's side of the compaction guard (ADR 0063 § 6.5): each tool call it checks is
// counted from the warning, and the deny threshold is read from the tracker while a warning is
// pending; a `chain` manager and a box with warnings off are never guarded.

const limits = { stepMs: 600_000, commandMs: 30_000, warns: true };

const warned = async (h = sequenceHarness(limits)) => {
  h.setStarted(true);
  h.read(180_000);
  await h.sequence.reading();
  return h;
};

test('calls are counted from the warning, and none before it', async () => {
  const h = sequenceHarness(limits);
  h.setStarted(true);
  h.read(100_000);
  expect(h.sequence.toolCalled()).toEqual({ sinceWarning: null, overDeny: false });
  await warned(h);
  const counts = Array.from({ length: 6 }, () => h.sequence.toolCalled().sinceWarning);
  expect(counts).toEqual([1, 2, 3, 4, 5, 6]);
});

test('the count goes with the warning, when the compaction takes it', async () => {
  const h = await warned();
  h.sequence.toolCalled();
  h.setStarted(false);
  await h.sequence.turnEnded({ fromSend: true, unconsumed: false, errored: false, sources: [] });
  expect(h.sequence.toolCalled().sinceWarning).toBeNull();
});

test('over the deny threshold a warned call is due at once; with no warning pending nothing is', async () => {
  const h = sequenceHarness(limits);
  h.setStarted(true);
  h.read(200_001);
  expect(h.sequence.toolCalled()).toEqual({ sinceWarning: null, overDeny: false });
  await h.sequence.reading();
  expect(h.sequence.toolCalled()).toEqual({ sinceWarning: 1, overDeny: true });
  h.tracker.settings.set({ contextDenyTokens: 250_000 });
  expect(h.sequence.toolCalled().overDeny).toBe(false);
});

test('a warning carried into the next turn starts a fresh grace', async () => {
  const h = await warned();
  for (let i = 0; i < 6; i += 1) h.sequence.toolCalled();
  await h.sequence.turnEnded({ fromSend: true, unconsumed: true, errored: false, sources: [] });
  expect(h.sequence.toolCalled().sinceWarning).toBe(1);
});

test('with warnings off, or for a chain manager, nothing is guarded', () => {
  const off = sequenceHarness();
  off.read(300_000);
  expect(off.sequence.toolCalled()).toEqual({ sinceWarning: null, overDeny: false });
  const chain = sequenceHarness(limits);
  chain.tracker.db.prepare('UPDATE sessions SET chain = 1 WHERE session = ?').run('s1');
  chain.tracker.tracker.auto?.connect({ chainGate: true });
  chain.read(300_000);
  expect(chain.sequence.toolCalled()).toEqual({ sinceWarning: null, overDeny: false });
});

test("a known window caps the deny threshold at 85% of it, and a pending compaction's size is not read", async () => {
  const h = await warned();
  h.tracker.tracker.reading('s1', 171_000, 200_000);
  expect(h.sequence.toolCalled().overDeny).toBe(true);
  h.tracker.tracker.reading('s1', 169_000, 200_000);
  expect(h.sequence.toolCalled().overDeny).toBe(false);
  h.tracker.tracker.reading('s1', 250_000, 1_000_000);
  expect(h.sequence.toolCalled().overDeny).toBe(true);
  h.tracker.tracker.compacted('s1', 30_000);
  expect(h.sequence.toolCalled().overDeny).toBe(false);
});
