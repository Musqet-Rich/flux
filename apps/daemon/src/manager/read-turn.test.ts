import { expect, test } from 'vitest';

import { createEventLog } from '../create-event-log.ts';
import { createSessionStore } from '../create-session-store.ts';
import { openDatabase } from '../open-database.ts';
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

test('the last reply is labelled as before the current message only when a newer one came', () => {
  const h = setup();
  h.log.append('s', { type: 'msg.user', payload: { text: 'build it' } });
  h.log.append('s', { type: 'msg.assistant', payload: { text: 'built it' } });
  expect(readTurn.lastReply(h.log, 's', none)).toBe(
    '\n\nlast assistant message (seq 2, in full):\nbuilt it',
  );
  // A step the box sent itself, skipped, is no current message; a held write in the range is.
  const step = h.log.append('s', { type: 'msg.user', payload: { text: 'nudge' } }).seq;
  const inStep = (seq: number): boolean => seq >= step;
  expect(readTurn.lastReply(h.log, 's', inStep)).toBe(
    '\n\nlast assistant message (seq 2, in full):\nbuilt it',
  );
  h.log.append('s', { type: 'msg.user', payload: { text: 'go', deferred: true } });
  expect(readTurn.lastReply(h.log, 's', inStep)).toBe(
    '\n\nlast assistant message (seq 2, before the current message seq 4, in full):\nbuilt it',
  );
});
