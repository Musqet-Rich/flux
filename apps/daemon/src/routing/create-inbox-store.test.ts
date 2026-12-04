import { expect, test, vi } from 'vitest';

import { createEventLog } from '../create-event-log.ts';
import { createSessionStore } from '../create-session-store.ts';
import { DaemonError } from '../daemon-error.ts';
import { openDatabase } from '../open-database.ts';
import { createInboxStore } from './create-inbox-store.ts';
import type { InboxEntry, NewEntry } from './inbox-entry.ts';

const session = (id: string, chain: boolean) => ({
  session: id,
  title: id,
  repo: '/repos/app',
  worktree: `/repos/app/.flux/${id}`,
  branch: `flux/${id}`,
  base: 'abc123',
  harness: 'claude' as const,
  ...(chain ? { manager: true, chain: true } : {}),
});

// A real database with a `chain` manager `m`, a plain session `p` and a child `c`, a clock that
// moves a minute per entry, and a log for the `routed` events.
const setup = () => {
  const db = openDatabase(':memory:');
  const clock = { t: 0 };
  const now = (): Date => new Date(Date.UTC(2026, 11, 4, 10) + clock.t);
  const log = createEventLog({ db, now });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq, now });
  sessions.create(session('m', true));
  sessions.create(session('p', false));
  sessions.create(session('c', false));
  const inbox = createInboxStore(db, now);
  const routed = (stored: InboxEntry): void => {
    const { manager, id, kind, waking } = stored;
    log.append(stored.child, {
      type: 'routed',
      payload: { target: manager, entryId: id, kind, waking },
    });
  };
  const add = (entry: Partial<NewEntry> & { id: string; kind: string }): InboxEntry | null => {
    clock.t += 60_000;
    return inbox.add({ manager: 'm', child: 'c', waking: false, text: 'x', ...entry }, routed);
  };
  const states = (): Record<string, string> =>
    Object.fromEntries(
      inbox
        .entries('m', ['queued', 'in_flight', 'delivered', 'escalated', 'superseded', 'dropped'])
        .map((e) => [e.id, e.state]),
    );
  return { db, log, inbox, add, states, routed };
};

test('nothing is written for a manager that is not chain, as with the gate off', () => {
  const t = setup();
  const emit = vi.fn<(stored: InboxEntry) => void>();
  const entry = { id: 'e1', manager: 'p', child: 'c', kind: 'done', waking: true, text: 'x' };
  expect(t.inbox.add(entry, emit)).toBeNull();
  expect(t.inbox.add({ ...entry, manager: 'gone' }, emit)).toBeNull();
  expect(emit).not.toHaveBeenCalled();
  expect(t.db.prepare('SELECT COUNT(*) AS n FROM inbox').get()).toEqual({ n: 0 });
});

test('an entry and its routed event land together, or neither does', () => {
  const t = setup();
  const stored = t.add({ id: 'e1', kind: 'done', waking: true, replySeq: 7, operator: 'go' });
  expect(stored).toMatchObject({
    state: 'queued',
    replySeq: 7,
    operator: 'go',
    askId: null,
    history: '',
    supersedes: [],
    failures: 0,
    createdAt: '2026-12-04T10:01:00.000Z',
  });
  expect(t.log.read('c', 0).events.map((e) => e.payload)).toEqual([
    { target: 'm', entryId: 'e1', kind: 'done', waking: true },
  ]);
  const fail = (entry: InboxEntry): void => {
    t.routed(entry);
    throw new DaemonError('internal', 'push down');
  };
  expect(() =>
    t.inbox.add({ id: 'e2', manager: 'm', child: 'c', kind: 'ask', waking: true, text: '?' }, fail),
  ).toThrow('push down');
  expect(t.states()).toEqual({ e1: 'queued' });
  expect(t.log.lastSeq('c')).toBe(1);
});

test('a newer state entry supersedes the queued one, keeping waking and its history', () => {
  const t = setup();
  t.add({ id: 'e1', kind: 'crashed', waking: true });
  t.add({ id: 'q1', kind: 'ask', askId: 'a1', waking: true });
  t.add({ id: 'n1', kind: 'write.dropped' });
  t.add({ id: 'e2', kind: 'stopped' });
  const last = t.add({ id: 'e3', kind: 'done' });
  t.add({ id: 'o1', kind: 'done', child: 'other' });
  expect(last).toMatchObject({
    waking: true,
    history: 'crashed 10:01 → stopped 10:04 → done 10:05',
    supersedes: ['e1', 'e2'],
  });
  expect(t.states()).toEqual({
    e1: 'superseded',
    q1: 'queued',
    n1: 'queued',
    e2: 'superseded',
    e3: 'queued',
    o1: 'queued',
  });
});

test('context-high supersedes only its older note, keeping its flags; in_flight is untouched', () => {
  const t = setup();
  t.add({ id: 'h1', kind: 'context-high', waking: true, operatorPushed: true });
  t.add({ id: 'd1', kind: 'done' });
  t.inbox.start('m', ['d1'], 3);
  t.add({ id: 'd2', kind: 'blocked', waking: true });
  const high = t.add({ id: 'h2', kind: 'context-high', stuckExempt: true });
  expect(high).toMatchObject({
    waking: true,
    operatorPushed: true,
    stuckExempt: true,
    supersedes: ['h1'],
  });
  expect(t.states()).toEqual({ h1: 'superseded', d1: 'in_flight', d2: 'queued', h2: 'queued' });
});

test('a wake binds its entries, and its turn decides where they go', () => {
  const t = setup();
  t.add({ id: 'w', kind: 'blocked', waking: true });
  t.add({ id: 'a', kind: 'ask', askId: 'a1' });
  t.add({ id: 'n', kind: 'note', child: 'c2' });
  t.add({ id: 'd', kind: 'done', child: 'c2' });
  t.inbox.start('m', ['w', 'a', 'n', 'd'], 5);
  expect(t.inbox.entries('m', ['in_flight']).map((e) => e.wakeSeq)).toEqual([5, 5, 5, 5]);
  t.inbox.settle('m', 5, 'interrupted');
  expect(t.states()).toEqual({ w: 'queued', a: 'queued', n: 'delivered', d: 'delivered' });
  t.inbox.start('m', ['w', 'a'], 9);
  t.inbox.settle('m', 9, 'failed');
  expect(t.inbox.entries('m', ['queued']).map((e) => [e.id, e.failures, e.wakeSeq])).toEqual([
    ['w', 1, null],
    ['a', 1, null],
  ]);
  t.inbox.start('m', ['w'], 12);
  t.inbox.settle('m', 12, 'delivered');
  expect(t.states()).toMatchObject({ w: 'delivered', a: 'queued' });
});

test('an entry escalates once, and a settled ask drops its entries in every inbox', () => {
  const t = setup();
  t.add({ id: 'a', kind: 'ask', askId: 'a1', waking: true });
  t.add({ id: 'b', kind: 'blocked', waking: true });
  expect(t.inbox.escalate('m', 'b')).toBe(true);
  expect(t.inbox.escalate('m', 'b')).toBe(false);
  expect(t.inbox.dropAsk('a1').map((e) => [e.id, e.state])).toEqual([['a', 'dropped']]);
  expect(t.inbox.dropAsk('a1')).toEqual([]);
  expect(t.states()).toEqual({ a: 'dropped', b: 'escalated' });
});
