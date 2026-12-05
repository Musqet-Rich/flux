import { expect, test } from 'vitest';

import type { AttentionHarness } from '../../test/attention-harness.ts';
import { attentionHarness } from '../../test/attention-harness.ts';

// The tree rows' data is on for every session, chain or not (ADR 0042 § 17), so it must be cheap:
// a turn's own events move only the unread seq, kept in memory, and write and send nothing until
// the turn ends, when the device still learns what it missed.

const changes = (t: AttentionHarness): number =>
  Number(t.db.prepare('SELECT total_changes() AS n').get()?.['n']);

// A flat session's turn of 50 events; the rows it changed in the database.
const flatTurn = (t: AttentionHarness): { wrote: number; last: number } => {
  const before = changes(t);
  t.state('p', 'running');
  let last = 0;
  for (let i = 0; i < 50; i += 1)
    last = t.append('p', 'msg.assistant', { text: `step ${String(i)}` });
  t.state('p', 'idle');
  return { wrote: changes(t) - before, last };
};

test('a 50-event flat turn sends a handful of frames and writes, not one per event', () => {
  const open = attentionHarness();
  const closed = attentionHarness(false);
  const { wrote, last } = flatTurn(open);
  const baseline = flatTurn(closed).wrote;
  const frames = open.frames.filter((f) => f.type === 'session.attention');
  expect(frames.length).toBeLessThanOrEqual(3);
  expect(wrote - baseline).toBeLessThanOrEqual(3);
  // The turn's end still carries the unread seq on, past every reply.
  expect(open.summary('p').unreadSeq).toBeGreaterThanOrEqual(last);
});

test('a session list sent mid-turn carries the unread seq the turn kept in memory', () => {
  const t = attentionHarness();
  t.state('p', 'running');
  const reply = t.append('p', 'msg.assistant', { text: 'half way' });
  expect(t.summary('p').unreadSeq).toBe(reply);
});
