import { expect, test, vi } from 'vitest';

import { inboxHarness } from '../../test/inbox-harness.ts';
import { DaemonError } from '../daemon-error.ts';
import type { InboxEntry } from './inbox-entry.ts';

test('nothing is written for a manager that is not chain, as with the gate off', () => {
  const t = inboxHarness();
  const emit = vi.fn<(stored: InboxEntry) => void>();
  const entry = { id: 'e1', manager: 'p', child: 'c', kind: 'done', waking: true, text: 'x' };
  expect(t.inbox.add(entry, emit)).toBeNull();
  expect(t.inbox.add({ ...entry, manager: 'gone' }, emit)).toBeNull();
  expect(emit).not.toHaveBeenCalled();
  expect(t.db.prepare('SELECT COUNT(*) AS n FROM inbox').get()).toEqual({ n: 0 });
});

test('an entry and its routed event land together, or neither does', () => {
  const t = inboxHarness();
  const stored = t.add({ id: 'e1', kind: 'done', waking: true, replySeq: 7, operator: 'go' });
  expect(stored).toMatchObject({
    state: 'queued',
    replySeq: 7,
    operator: 'go',
    askId: null,
    history: '',
    supersedes: [],
    failures: 0,
    arrivedAt: '2026-12-04T10:01:00.000Z',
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
  const t = inboxHarness();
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
    arrivedAt: '2026-12-04T10:01:00.000Z',
    createdAt: '2026-12-04T10:05:00.000Z',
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
  const t = inboxHarness();
  t.add({ id: 'h1', kind: 'context-high', waking: true, operatorPushed: true });
  t.add({ id: 'd1', kind: 'done' });
  t.start(['d1']);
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

test('an unflagged entry that absorbed a flag-woken one loses that waking with the flag (G36)', () => {
  const t = inboxHarness();
  t.add({ id: 'e1', kind: 'needs', waking: true, idle: true, idleWoke: true });
  const absorbed = t.add({ id: 'e2', kind: 'info' });
  expect(absorbed).toMatchObject({ waking: true, idle: false, idleWoke: true });
  t.inbox.unidle('c');
  expect(t.entry('e2')).toMatchObject({ waking: false, idleWoke: false, state: 'queued' });
});

test('a digest entry keeps its § 6 flush; progress turns due only while queued', () => {
  const t = inboxHarness();
  t.add({ id: 'b1', kind: 'done', digest: 'batch', batch: 7 });
  t.add({ id: 'p1', kind: 'done', child: 'p', digest: 'progress' });
  t.add({ id: 'p2', kind: 'info', child: 'other', digest: 'progress' });
  t.start(['p2']);
  t.inbox.progressDue('m');
  const flush = ['b1', 'p1', 'p2'].map((id) => [t.entry(id)?.batch, t.entry(id)?.progress]);
  expect(flush).toEqual([
    [7, null],
    [null, 'due'],
    [null, 'waiting'],
  ]);
});

const wakeOf = (t: ReturnType<typeof inboxHarness>, id: string): number =>
  t.entry(id)?.wakeSeq ?? 0;

test('a due progress flush survives the entry that supersedes it, and a requeue', () => {
  const t = inboxHarness();
  t.add({ id: 'p1', kind: 'done', digest: 'progress' });
  t.inbox.progressDue('m');
  expect(t.add({ id: 'p2', kind: 'info', digest: 'progress' })?.progress).toBe('due');
  t.start(['p2']);
  t.add({ id: 'p3', kind: 'stopped', waking: true });
  t.inbox.settle('m', wakeOf(t, 'p2'), 'failed');
  expect([t.entry('p2')?.state, t.entry('p3')?.progress]).toEqual(['superseded', 'due']);
});
