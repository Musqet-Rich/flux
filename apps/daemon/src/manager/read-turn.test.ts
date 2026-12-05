import { expect, test } from 'vitest';

import { createEventLog } from '../create-event-log.ts';
import { createSessionStore } from '../create-session-store.ts';
import { openDatabase } from '../open-database.ts';
import type { ManagerControlOptions } from './manager-types.ts';
import { readTurn } from './read-turn.ts';

// The read's opening lines and its last-reply label (ADR 0046) on their own; the reported
// scenario runs end to end in manager-control-read-turn.test.ts.

const t0 = Date.parse('2026-12-05T10:00:00.000Z');
const base = { title: 't', repo: '/r', branch: 'b', base: 'HEAD', harness: 'claude' } as const;

const none = (): boolean => false;

const setup = () => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db, now: () => new Date(t0) });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  sessions.create({ ...base, session: 's', worktree: '/w/s' });
  return { log, record: () => sessions.get('s'), sessions };
};

test('the state line names each write the turn is on, with how long ago it went', () => {
  const h = setup();
  const seq = h.log.append('s', { type: 'msg.user', payload: { text: 'go' } }).seq;
  const read = {
    state: 'running' as const,
    turn: [{ seq, source: 'manager:m1' }],
    pending: [],
  };
  const ages = [5_000, 90_000, 7_200_000, 172_800_000].map((ms) =>
    readTurn.lines(h.log, h.record(), read, t0 + ms),
  );
  expect(ages).toEqual(
    ['5s', '1m', '2h', '2d'].map(
      (ago) => `state: running, on message ${String(seq)} from manager m1, delivered ${ago} ago\n`,
    ),
  );
});

test('a turn its write did not start, the pending writes, and an archived idle session', () => {
  const h = setup();
  const read = {
    state: 'running' as const,
    turn: [],
    pending: [
      { seq: 4, from: 'operator', why: 'held' as const },
      { seq: 5, from: 'self', why: 'queued' as const },
    ],
  };
  expect(readTurn.lines(h.log, h.record(), read, t0)).toBe(
    'state: running, on a turn no write started\n' +
      'held while it compacts: message 4 from operator\n' +
      'queued behind the turn: message 5 from flux\n',
  );
  h.sessions.setArchived('s', true);
  const idle = { state: 'idle' as const, turn: [], pending: [] };
  expect(readTurn.lines(h.log, h.record(), idle, t0)).toBe('state: idle (archived)\n');
  expect(readTurn.empty(idle)).toBe('(no new activity; the session is idle)');
});

test("the sequence's step is named when the box sent it with no write; a write waits when no turn runs", () => {
  const h = setup();
  const notes = { state: 'running' as const, turn: [], step: { kind: 'notes' as const, seq: 3 } };
  const compaction = { ...notes, step: { kind: 'compaction' as const, seq: 5 } };
  expect(readTurn.lines(h.log, h.record(), { ...notes, pending: [] }, t0)).toBe(
    "state: running, on flux's notes step\n",
  );
  expect(readTurn.lines(h.log, h.record(), { ...compaction, pending: [] }, t0)).toBe(
    "state: running, on flux's compaction step\n",
  );
  const sent = { ...notes, step: { kind: 'compaction' as const, seq: 2, manager: 'm1' } };
  expect(readTurn.lines(h.log, h.record(), { ...sent, pending: [] }, t0)).toBe(
    'state: running, on a compaction step (sent by manager m1)\n',
  );
  const waiting = [{ seq: 6, from: 'manager:m1', why: 'waiting' as const }];
  const idle = { state: 'idle' as const, turn: [], pending: waiting };
  expect(readTurn.lines(h.log, h.record(), idle, t0)).toBe(
    'state: idle\nwaiting for a turn: message 6 from manager m1\n',
  );
});

const label = (h: ReturnType<typeof setup>, read: Parameters<typeof readTurn.lastReply>[3]) =>
  readTurn.lastReply(h.log, 's', none, read).split('\n')[2];

const idle = { state: 'idle' as const, turn: [], pending: [] };

test("while a turn runs the reply is labelled against the turn's first write", () => {
  const h = setup();
  h.log.append('s', { type: 'msg.user', payload: { text: 'build it' } });
  h.log.append('s', { type: 'msg.assistant', payload: { text: 'built it' } });
  expect(label(h, idle)).toBe('last assistant message (seq 2, in full):');
  const on = h.log.append('s', { type: 'msg.user', payload: { text: 'go' } }).seq;
  const running = { ...idle, state: 'running' as const, turn: [{ seq: on, source: 'operator' }] };
  expect(label(h, running)).toBe(
    'last assistant message (seq 2, before the current message seq 3, in full):',
  );
  // A reply the turn has already given is its own, whatever is queued behind the turn.
  h.log.append('s', { type: 'msg.assistant', payload: { text: 'going' } });
  h.log.append('s', { type: 'msg.user', payload: { text: 'queued' } });
  expect(label(h, running)).toBe('last assistant message (seq 4, in full):');
  expect(label(h, idle)).toBe(
    'last assistant message (seq 4, a newer message seq 5 came after it, in full):',
  );
});

test('a dropped write, a skipped row and the running step are no newer message', () => {
  const h = setup();
  h.log.append('s', { type: 'msg.user', payload: { text: 'build it' } });
  h.log.append('s', { type: 'msg.assistant', payload: { text: 'built it' } });
  const kept = h.log.append('s', { type: 'msg.user', payload: { text: 'go' } }).seq;
  const gone = h.log.append('s', { type: 'msg.user', payload: { text: 'gone' } }).seq;
  const dropped = { seq: gone, by: 'operator', reason: 'interrupt' };
  h.log.append('s', { type: 'write.dropped', payload: dropped });
  const step = h.log.append('s', { type: 'msg.user', payload: { text: 'nudge' } }).seq;
  const onStep = {
    ...idle,
    state: 'running' as const,
    step: { kind: 'notes' as const, seq: step },
  };
  expect(label(h, onStep)).toBe(
    `last assistant message (seq 2, a newer message seq ${String(kept)} came after it, in full):`,
  );
  const skipped = (seq: number): boolean => seq === kept;
  expect(readTurn.lastReply(h.log, 's', skipped, onStep).split('\n')[2]).toBe(
    'last assistant message (seq 2, in full):',
  );
});

// A compaction step waiting behind a turn the harness started reads as queued, first, as a held
// write does (#231), not as what the session is on.
test('a compaction step queued behind a turn reads as queued, named as the step', () => {
  const h = setup();
  const step = { kind: 'compaction' as const, seq: 5, manager: 'm1', queued: true as const };
  const inFlight = () => ({ turn: [], queued: [{ seq: 7, source: 'operator' }], step });
  const options = { supervisor: () => ({ inFlight }) } as unknown as ManagerControlOptions;
  h.sessions.setState('s', 'running');
  const read = readTurn.of(options, h.record());
  expect(read.step).toBeUndefined();
  expect(readTurn.lines(h.log, h.record(), read, t0)).toBe(
    'state: running, on a turn no write started\n' +
      'queued behind the turn: compaction step, message 5 from manager m1\n' +
      'queued behind the turn: message 7 from operator\n',
  );
});
