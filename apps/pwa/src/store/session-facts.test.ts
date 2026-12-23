import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { heldWrites } from './held-writes.ts';
import type { LogFold } from './log-fold.ts';
import { logFold } from './log-fold.ts';
import { pendingComments } from './pending-comments.ts';
import { selfTurns } from './self-turns.ts';
import { sessionFacts } from './session-facts.ts';
import { sessionPr } from './session-pr.ts';
import { wakeTurns } from './wake-turns.ts';

let seq = 0;
const ev = (type: string, payload: unknown, parent?: string): FluxEvent => {
  seq += 1;
  const base = { seq, ts: '2026-01-01T00:00:00Z', session: 's1', type, payload };
  return parent === undefined ? base : { ...base, parent };
};
const changed = (...paths: string[]): FluxEvent =>
  ev('files.changed', { files: paths.map((path) => ({ path, status: 'M' })) });
const progress = (description: string, tokens?: number): FluxEvent =>
  ev('task.progress', { taskId: 't1', description, ...(tokens === undefined ? {} : { tokens }) });

const factsOf = (events: FluxEvent[]) => {
  const facts = sessionFacts.empty();
  sessionFacts.take(facts, events);
  return facts;
};

test('leaves out tool traffic, raw lines, limits and a subagent’s own messages', () => {
  const facts = factsOf([
    ev('tool.start', { toolUseId: 'u', name: 'Bash', input: {} }),
    ev('tool.end', { toolUseId: 'u', output: 'x', isError: false }),
    ev('raw', { agent: 'claude', data: {} }),
    ev('rate_limit', { windows: [] }),
    ev('msg.user', { text: 'prompt' }, 'u1'),
    ev('msg.assistant', { text: 'reply' }, 'u1'),
  ]);
  expect(facts.list).toEqual([]);
  expect(facts.latest.size).toBe(0);
  expect(facts.lastSeq).toBe(seq);
});

// What is kept is told by exclusion, so a type the app learns later is not lost to its folds.
test('keeps every other type, one it does not know included, and a nested task', () => {
  const events = [
    ev('msg.user', { text: 'go' }),
    ev('some.future.type', { x: 1 }),
    ev('some.future.type', { x: 2 }, 'u1'),
    ev(
      'task.started',
      { taskId: 't2', toolUseId: 'u2', description: 'd', background: false },
      'u1',
    ),
  ];
  expect(factsOf(events).list).toEqual(events);
});

test('keeps the newest changed files and task progress only, with the last token count', () => {
  const facts = factsOf([changed('a'), changed('a', 'b'), progress('one', 5), progress('two')]);
  expect(facts.list).toEqual([]);
  expect(facts.latest.size).toBe(2);
  expect(sessionFacts.changedFiles(facts)?.map((f) => f.path)).toEqual(['a', 'b']);
  expect(sessionFacts.progressOf(facts, 't1')).toEqual({
    taskId: 't1',
    description: 'two',
    tokens: 5,
  });
  expect(sessionFacts.progressOf(facts, 't2')).toBeNull();
  expect(sessionFacts.changedFiles(sessionFacts.empty())).toBeNull();
});

test('events already taken are skipped', () => {
  const events = [ev('msg.user', { text: 'a' }), ev('msg.user', { text: 'b' })];
  const facts = factsOf(events);
  sessionFacts.take(facts, [...events, ev('msg.user', { text: 'c' })]);
  expect(facts.list).toHaveLength(3);
});

const comment = (id: string) => ({
  commentId: id,
  ref: { path: 'a', rev: 'worktree' },
  text: id,
});

// The facts stand in for the log: each fold that reads them must come out as over the log itself.
test('every fold over the facts ends as it does over the whole log', () => {
  const at = seq;
  const noise = (): FluxEvent[] => [
    ev('tool.start', { toolUseId: 'u', name: 'Bash', input: {} }),
    ev('msg.user', { text: 'sub', from: 'self' }, 'u1'),
    ev('msg.assistant', { text: 'sub' }, 'u1'),
    ev('raw', { agent: 'claude', data: {} }),
    ev('tool.end', { toolUseId: 'u', output: 'x', isError: false }),
  ];
  const events = [
    ev('msg.user', { text: '/compact' }),
    ...noise(),
    ev('turn.started', { provenance: ['self'], writes: [at + 1] }),
    ev('comment.added', comment('c1')),
    ev('comment.added', comment('c2')),
    ...noise(),
    ev('msg.user', { text: 'held', deferred: true }),
    ev('comment.sent', { commentIds: ['c1'], msgSeq: at + 15 }),
    ...noise(),
    ev('write.dropped', { seq: at + 15, by: 'operator', reason: 'cleared' }),
    ev('turn.ended', { reason: 'completed' }),
    ev('wake', { entries: [] }),
    ev('turn.started', { provenance: ['wake'], writes: [] }),
    ...noise(),
    ev('pr.published', { url: 'https://example.test/1', identifier: '1', draft: false }),
    ev('session.state', { state: 'idle' }),
  ];
  const { list } = factsOf(events);
  const same = <T>(fold: LogFold<T>): void => {
    // `version` only marks a change within one fold, from a counter all folds share.
    const read = (from: readonly FluxEvent[]) => ({ ...logFold.run(from, fold), version: 0 });
    expect(read(list)).toEqual(read(events));
  };
  same(pendingComments);
  same(heldWrites.fold);
  same(selfTurns.fold);
  same(wakeTurns.fold);
  same(sessionPr);
  expect([...logFold.run(list, pendingComments).added.keys()]).toEqual(['c2', 'c1']);
  expect(logFold.run(list, heldWrites.fold).offers.size).toBe(1);
  expect(logFold.run(list, sessionPr)).not.toBeNull();
});
