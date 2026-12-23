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
    t.inbox.add(
      { id: 'e2', manager: 'm', child: 'c', kind: 'stuck', waking: true, text: '?' },
      fail,
    ),
  ).toThrow('push down');
  expect(t.states()).toEqual({ e1: 'queued' });
  expect(t.log.lastSeq('c')).toBe(1);
});

// What a manager owes an answer to, or must hear of, is never folded into a later report.
const kept = ['needs', 'blocked', 'done', 'stopped', 'crashed'];
const states = [...kept, 'info', 'restarted'];
const pairs = kept.flatMap((older) => states.map((newer) => ({ older, newer })));

test.each(pairs)("an unread $older stays beside the child's newer $newer", ({ older, newer }) => {
  const t = inboxHarness();
  t.add({ id: 'e1', kind: older, waking: true, text: 'which base?', replySeq: 4 });
  t.add({ id: 'e2', kind: newer, replySeq: 9 });
  const queued = t.inbox.entries('m', ['queued']);
  expect(queued).toMatchObject([
    { id: 'e1', waking: true, text: 'which base?', replySeq: 4 },
    { id: 'e2', waking: false, replySeq: 9, history: '', supersedes: [] },
  ]);
});

test('several needs from one child all stay, one a storm demoted included, oldest first', () => {
  const t = inboxHarness();
  t.add({ id: 'q1', kind: 'needs', waking: true });
  t.inbox.demote('c');
  t.add({ id: 'q2', kind: 'needs', waking: true });
  t.add({ id: 'b', kind: 'blocked', waking: true });
  t.add({ id: 'i', kind: 'info' });
  t.add({ id: 'd', kind: 'done', waking: true });
  expect(t.inbox.entries('m', ['queued']).map((e) => e.id)).toEqual(['q1', 'q2', 'b', 'd']);
  expect(t.entry('d')?.supersedes).toEqual(['i']);
});

test('newer state entries replace routine progress, with its history, and nothing else', () => {
  const t = inboxHarness();
  t.add({ id: 'e1', kind: 'info' });
  t.add({ id: 'q1', kind: 'stuck', waking: true });
  t.add({ id: 'n1', kind: 'write.dropped' });
  t.add({ id: 'e2', kind: 'info' });
  t.add({ id: 'o1', kind: 'done', child: 'other' });
  const last = t.add({ id: 'e3', kind: 'done' });
  expect(last).toMatchObject({
    waking: false,
    history: 'info 10:01 → info 10:04 → done 10:06',
    supersedes: ['e1', 'e2'],
    arrivedAt: '2026-12-04T10:01:00.000Z',
    createdAt: '2026-12-04T10:06:00.000Z',
  });
  expect(t.states()).toEqual({
    e1: 'superseded',
    q1: 'queued',
    n1: 'queued',
    e2: 'superseded',
    o1: 'queued',
    e3: 'queued',
  });
});

test('a restarted entry is replaced only by a newer one', () => {
  const t = inboxHarness();
  t.add({ id: 'r1', kind: 'restarted', waking: true });
  t.add({ id: 'd', kind: 'done', waking: true });
  expect(t.states()).toEqual({ r1: 'queued', d: 'queued' });
  t.add({ id: 'r2', kind: 'restarted' });
  expect(t.states()).toEqual({ r1: 'superseded', d: 'queued', r2: 'queued' });
  expect(t.entry('r2')?.waking).toBe(true);
});

test('a waking entry takes neither arrival nor failures from the digest one it replaces', () => {
  const t = inboxHarness();
  t.add({ id: 'i', kind: 'info' });
  t.start(['i']);
  t.inbox.settle('m', 1, 'failed');
  expect(t.add({ id: 'd', kind: 'done', waking: true })).toMatchObject({
    supersedes: ['i'],
    failures: 0,
    arrivedAt: '2026-12-04T10:02:00.000Z',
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

test('a digest entry keeps its § 6 flush; progress turns due only while queued', () => {
  const t = inboxHarness();
  t.add({ id: 'b1', kind: 'done' });
  t.add({ id: 'p1', kind: 'done', child: 'p', digest: 'progress' });
  t.add({ id: 'p2', kind: 'info', child: 'other', digest: 'progress' });
  t.start(['p2']);
  t.inbox.progressDue('m');
  const flush = ['b1', 'p1', 'p2'].map((id) => t.entry(id)?.progress);
  expect(flush).toEqual([null, 'due', 'waiting']);
});

const wakeOf = (t: ReturnType<typeof inboxHarness>, id: string): number =>
  t.entry(id)?.wakeSeq ?? 0;

test('a due progress flush survives the entry that supersedes it, and a requeue', () => {
  const t = inboxHarness();
  t.add({ id: 'p1', kind: 'info', digest: 'progress' });
  t.inbox.progressDue('m');
  expect(t.add({ id: 'p2', kind: 'info', digest: 'progress' })?.progress).toBe('due');
  t.start(['p2']);
  t.add({ id: 'p3', kind: 'stopped', waking: true });
  t.inbox.settle('m', wakeOf(t, 'p2'), 'failed');
  expect([t.entry('p2')?.state, t.entry('p3')?.progress]).toEqual(['superseded', 'due']);
});
