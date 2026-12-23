import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { logFold } from './log-fold.ts';
import { selfTurns } from './self-turns.ts';

// Which messages the box sent the agent itself (ADR 0042 § 4), read from the `turn.started` that
// follows them: the rows a `self` turn took, in the orders the box logs them.

const ev = (seq: number, type: string, payload: unknown, parent?: string): FluxEvent => ({
  seq,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload,
  ...(parent === undefined ? {} : { parent }),
});

const user = (seq: number, text: string, deferred?: boolean): FluxEvent =>
  ev(seq, 'msg.user', deferred === undefined ? { text } : { text, deferred });

const turn = (seq: number, ...provenance: string[]): FluxEvent =>
  ev(seq, 'turn.started', { provenance });

const selfRows = (events: FluxEvent[]): number[] => {
  const acc = logFold.run(events, selfTurns.fold);
  return events.filter((e) => selfTurns.isSelfRow(acc, e)).map((e) => e.seq);
};

test("a nudge sequence's steps are the box's, the held write and the operator's are not", () => {
  const log = [
    user(1, 'go'),
    turn(2, 'operator'),
    user(3, 'carry on', true),
    user(4, 'Flux: your context is 160k tokens.'),
    turn(5, 'self'),
    user(6, '/compact read .flux/state.md first'),
    turn(7, 'self'),
    turn(8, 'operator'),
  ];
  expect(selfRows(log)).toEqual([4, 6]);
});

test("a manager's /compact is the box's; the operator's own /compact stays theirs", () => {
  const log = [
    user(1, '/compact'),
    turn(2, 'operator'),
    user(3, '/compact keep it'),
    turn(4, 'self'),
  ];
  expect(selfRows(log)).toEqual([3]);
});

test("the agent's own /compact, logged mid-turn, is taken by its turn past a folded write", () => {
  const log = [
    user(1, 'go'),
    turn(2, 'manager:m1'),
    user(3, '/compact keep the plan'),
    user(4, 'also this'),
    ev(5, 'turn.ended', {}),
    turn(6, 'self'),
  ];
  expect(selfRows(log)).toEqual([3]);
});

test("with no /compact waiting, the earliest message in the box's voice is the self turn's", () => {
  const log = [user(1, 'Flux: you have compacted.'), user(2, 'and this'), turn(3, 'self')];
  expect(selfRows(log)).toEqual([1]);
  expect(selfRows([user(1, 'a'), user(2, 'b'), turn(3, 'self')])).toEqual([2]);
});

test('a turn that also carries another source, or none, marks nothing', () => {
  const log = [
    user(1, 'Flux: hi'),
    turn(2, 'self', 'operator'),
    user(3, 'later'),
    turn(4),
    turn(5, 'self'),
  ];
  const nested = [user(1, '/compact'), ev(2, 'turn.started', { provenance: ['self'] }, 'task1')];
  expect(selfRows(log)).toEqual([]);
  expect(selfRows(nested)).toEqual([]);
});

// ADR 0063 § 6: the warning is read inside a running turn, and the resume turn carries the warned
// turn's senders, so no `self` turn takes either; their `from` says they are the box's.
test("a row from `self` is the box's wherever it sits; the operator's is not", () => {
  const log = [
    user(1, 'go'),
    turn(2, 'manager:m1'),
    ev(3, 'msg.user', { text: 'Flux: your context is 160k tokens.', from: 'self' }),
    ev(4, 'msg.user', { text: 'also this', from: 'operator' }),
    user(5, '/compact read .flux/state.md first'),
    turn(6, 'self'),
    ev(7, 'msg.user', { text: 'Flux: you have compacted.', from: 'self' }),
    turn(8, 'manager:m1', 'self'),
  ];
  expect(selfRows(log)).toEqual([3, 5, 7]);
});

test("a self-update's message to a child that resumes itself is the box's, the turn it starts is not", () => {
  const log = [
    ev(1, 'msg.user', { text: 'Flux: Flux was updated to 2.0.2.', from: 'update' }),
    turn(2, 'update'),
    ev(3, 'msg.user', { text: 'and the docs', from: 'operator' }),
  ];
  expect(selfRows(log)).toEqual([1]);
});
