import { expect, test } from 'vitest';

import { contextTrackerHarness } from '../test/context-tracker-harness.ts';
import { createCommentStore } from './create-comment-store.ts';
import { createHeldStore } from './create-held-store.ts';
import { dropHeldWrites } from './drop-held-writes.ts';

// Held writes that will never be delivered (ADR 0042 § 20): each logged as `write.dropped`, the
// operator's comments pending again, nothing left to deliver.

test("each held write is logged dropped with its sender, and the operator's comments return", () => {
  const { db, log } = contextTrackerHarness();
  const held = createHeldStore(db);
  const comments = createCommentStore(db);
  const ref = { path: 'a.ts', rev: 'worktree' };
  const mine = comments.add('s1', ref, 'mine');
  const theirs = comments.add('s1', ref, 'theirs');
  const message = (text: string, commentIds: string[]) =>
    log.append('s1', { type: 'msg.user', payload: { text, commentIds } }).seq;
  const op = message('a', [mine.commentId]);
  const mgr = message('b', [theirs.commentId]);
  const cmd = log.append('s1', { type: 'msg.user', payload: { text: '/model x' } }).seq;
  comments.markSent([mine.commentId], op);
  comments.markSent([theirs.commentId], mgr);
  const operator = { kind: 'operator' } as const;
  held.hold('s1', { seq: op, sender: operator, kind: 'write', prompt: 'a', files: [] });
  held.hold('s1', {
    seq: mgr,
    sender: { kind: 'manager', manager: 'm1' },
    kind: 'write',
    prompt: 'b',
    files: [],
  });
  held.hold('s1', { seq: cmd, sender: operator, kind: 'command', prompt: '/model x', files: [] });
  held.setSequence('s1', { phase: 'nudge', landed: false });
  const emitted: unknown[] = [];
  const deps = {
    log,
    held,
    comments,
    emit: (e: { payload: unknown }) => void emitted.push(e.payload),
  };
  const dropped = dropHeldWrites(deps, 's1', 'clear');
  expect(dropped.map((w) => w.seq)).toEqual([op, mgr, cmd]);
  expect(emitted).toEqual([
    { seq: op, by: 'operator', reason: 'clear' },
    { seq: mgr, by: 'manager', manager: 'm1', reason: 'clear' },
    { seq: cmd, by: 'operator', reason: 'clear' },
  ]);
  expect(comments.pending('s1').map((c) => c.commentId)).toEqual([mine.commentId]);
  expect(held.held('s1')).toEqual([]);
  expect(held.sequence('s1')).toBeNull();
});
