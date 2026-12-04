import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { heldWrites } from './held-writes.ts';
import { logFold } from './log-fold.ts';

// The box's held writes (ADR 0042 § 20) as the session screen reads them from the log: a held
// message until the box has sent it, a dropped one for good, and the operator's dropped ones on
// offer as drafts until a resend names them.

const ev = (seq: number, type: string, payload: unknown, parent?: string): FluxEvent => ({
  seq,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload,
  ...(parent === undefined ? {} : { parent }),
});

const states = (events: FluxEvent[], seqs: number[]): (string | null)[] => {
  const acc = logFold.run(events, heldWrites.fold);
  return seqs.map((seq) => heldWrites.stateOf(acc, seq));
};

const offers = (events: FluxEvent[]) => [...logFold.run(events, heldWrites.fold).offers.values()];

const file = { id: 'a1', name: 'shot.png', mime: 'image/png', size: 4, image: true };

// The order the box logs a sequence in: the held write, the nudge, its turn, the box's own
// `/compact` with a focus, its turn, then the delivered turn and the idle.
test('a held write is held through the nudge and shown sent once the compact turn has ended', () => {
  const log = [
    ev(1, 'session.state', { state: 'running' }),
    ev(2, 'msg.user', { text: 'fix the test', deferred: true }),
    ev(3, 'msg.user', { text: 'Flux: save your notes to .flux/state.md' }),
    ev(4, 'turn.ended', {}),
    ev(5, 'msg.user', { text: '/compact Keep the plan' }),
  ];
  expect(states(log, [2, 3, 5])).toEqual(['held', null, null]);
  const delivered = [...log, ev(6, 'compact.boundary', {}), ev(7, 'turn.ended', {})];
  expect(states(delivered, [2])).toEqual([null]);
});

test("the nudge turn's end delivers nothing, and an idle ends any hold", () => {
  const log = [
    ev(1, 'msg.user', { text: 'one', deferred: true }),
    ev(2, 'turn.ended', {}),
    ev(3, 'session.state', { state: 'running' }),
  ];
  expect(states(log, [1])).toEqual(['held']);
  expect(states([...log, ev(4, 'session.state', { state: 'idle' })], [1])).toEqual([null]);
});

// The box sends what is held when the compact turn ends, a write held during that turn included
// (apps/daemon/src/sequence-steps.ts `deliverNext`).
test('a write held after the compact went goes in the same batch', () => {
  const log = [
    ev(1, 'msg.user', { text: 'first', deferred: true }),
    ev(2, 'msg.user', { text: '/compact' }),
    ev(3, 'msg.user', { text: 'second', deferred: true }),
  ];
  expect(states(log, [1, 3])).toEqual(['held', 'held']);
  expect(states([...log, ev(4, 'turn.ended', {})], [1, 3])).toEqual([null, null]);
});

// A held slash command goes alone, one per turn, before the writes; a write held behind it goes
// with the batch after the command's turn.
test('held commands go one turn at a time, then the writes', () => {
  const log = [
    ev(1, 'msg.user', { text: 'first', deferred: true }),
    ev(2, 'msg.user', { text: '/model opus', deferred: true }),
    ev(3, 'msg.user', { text: '/compact', deferred: true }),
    ev(4, 'msg.user', { text: 'Flux: save your notes' }),
    ev(5, 'turn.ended', {}),
    ev(6, 'msg.user', { text: '/compact Keep the plan' }),
    ev(7, 'turn.ended', {}),
  ];
  expect(states(log.slice(0, 5), [1, 2, 3])).toEqual(['held', 'held', 'held']);
  expect(states(log, [1, 2, 3])).toEqual(['held', null, 'held']);
  const later = [...log, ev(8, 'msg.user', { text: 'second', deferred: true })];
  const commandDone = [...later, ev(9, 'turn.ended', {})];
  expect(states(commandDone, [1, 3, 8])).toEqual(['held', null, 'held']);
  expect(states([...commandDone, ev(10, 'turn.ended', {})], [1, 8])).toEqual([null, null]);
});

// An idle ends the sequence, so a turn ending in the next one sends nothing until its own
// `/compact`; so does a nudge starting a new one without an idle between.
test('a new sequence waits for its own compaction', () => {
  const afterIdle = [
    ev(1, 'msg.user', { text: '/compact' }),
    ev(2, 'turn.ended', {}),
    ev(3, 'session.state', { state: 'idle' }),
    ev(4, 'msg.user', { text: 'next', deferred: true }),
    ev(5, 'turn.ended', {}),
  ];
  expect(states(afterIdle, [4])).toEqual(['held']);
  const afterNudge = [
    ev(1, 'msg.user', { text: '/compact' }),
    ev(2, 'msg.user', { text: 'next', deferred: true }),
    ev(3, 'msg.user', { text: 'Flux: save your notes' }),
    ev(4, 'turn.ended', {}),
  ];
  expect(states(afterNudge, [2])).toEqual(['held']);
});

test("an operator's held `/compact` is a held write, not the box's compaction", () => {
  const log = [
    ev(1, 'msg.user', { text: 'first', deferred: true }),
    ev(2, 'msg.user', { text: '/compact', deferred: true }),
    ev(3, 'turn.ended', {}),
  ];
  expect(states(log, [1, 2])).toEqual(['held', 'held']);
});

test("a drop wins, even after the session went idle, and a subagent's lines are not the box's", () => {
  const log = [
    ev(1, 'msg.user', { text: 'one', deferred: true }),
    ev(2, 'msg.user', { text: '/compact' }, 'tool-1'),
    ev(3, 'turn.ended', {}),
    ev(4, 'session.state', { state: 'idle' }),
    ev(5, 'write.dropped', { seq: 1, by: 'operator', reason: 'interrupt' }),
  ];
  expect(states(log.slice(0, 3), [1])).toEqual(['held']);
  expect(states(log, [1])).toEqual(['dropped']);
});

test("the operator's dropped write is offered whole until a resend names it", () => {
  const log = [
    ev(1, 'msg.user', { text: 'mine', deferred: true, attachments: [file] }),
    ev(2, 'msg.user', { text: 'theirs', deferred: true }),
    ev(3, 'msg.user', { text: 'plain' }),
    ev(4, 'write.dropped', { seq: 1, by: 'operator', reason: 'restart' }),
    ev(5, 'write.dropped', { seq: 2, by: 'manager', manager: 'm1', reason: 'restart' }),
    ev(6, 'write.dropped', { seq: 3, by: 'operator', reason: 'restart' }),
  ];
  expect(offers(log)).toEqual([{ seq: 1, text: 'mine', attachments: [file], reason: 'restart' }]);
  expect(offers([...log, ev(7, 'msg.user', { text: 'mine again', draftOf: 1 })])).toEqual([]);
});

test('a step that changes nothing keeps the value, and one that does makes a new one', () => {
  const { init, step } = heldWrites.fold;
  const first = init();
  expect(step(first, ev(1, 'msg.assistant', { text: 'hi' }))).toBe(first);
  expect(step(first, ev(2, 'turn.ended', {}))).toBe(first);
  expect(step(first, ev(3, 'msg.user', { text: 'plain' }))).toBe(first);
  expect(step(first, ev(4, 'mystery', {}))).toBe(first);
  const held = step(first, ev(5, 'msg.user', { text: 'held', deferred: true }));
  expect(held).not.toBe(first);
  expect(step(held, ev(6, 'msg.user', { text: '/compact' }))).toBe(held);
  expect(step(held, ev(7, 'msg.user', { text: 'x', draftOf: 99 }))).toBe(held);
  const empty = init();
  expect(step(empty, ev(8, 'session.state', { state: 'idle' }))).toBe(empty);
});

// A manager's `/compact` may wait out a turn the harness started (ADR 0042 § 20): that turn's end
// sends nothing, and the held write goes once the `/compact`'s own `self` turn has ended.
test('a write held behind a waiting /compact stays held until the self turn after it ends', () => {
  const log = [
    ev(1, 'turn.started', { provenance: [] }),
    ev(2, 'msg.user', { text: '/compact' }),
    ev(3, 'msg.user', { text: 'carry on', deferred: true }),
    ev(4, 'turn.ended', {}),
    ev(5, 'turn.started', { provenance: ['self'] }),
  ];
  expect(states(log, [3])).toEqual(['held']);
  expect(states([...log, ev(6, 'turn.ended', {})], [3])).toEqual([null]);
});
