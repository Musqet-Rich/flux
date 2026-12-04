import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

import { inboxHarness } from '../../test/inbox-harness.ts';
import type { InboxEntry } from './inbox-entry.ts';

test('a wake moves only entries still queued, binds them to its event, and needs one', () => {
  const t = inboxHarness();
  t.add({ id: 'w', kind: 'blocked', waking: true });
  t.add({ id: 'a', kind: 'ask', askId: 'a1' });
  t.inbox.escalate('m', 'a');
  const moved = t.start(['w', 'a', 'missing']);
  expect(moved.map((e) => [e.id, e.state, e.wakeSeq])).toEqual([['w', 'in_flight', 1]]);
  expect(t.log.read('m', 0).events.map((e) => e.payload)).toEqual([
    { entries: ['w'], superseded: [] },
  ]);
  expect(t.entry('w')).toMatchObject({ state: 'in_flight', wakeSeq: 1 });
  const emit = vi.fn<(moved: InboxEntry[]) => number>();
  expect(t.inbox.start('m', ['w', 'a'], emit)).toEqual([]);
  expect(emit).not.toHaveBeenCalled();
});

test('an interrupted wake delivers its digest entries and requeues the rest', () => {
  const t = inboxHarness();
  t.add({ id: 'w', kind: 'blocked', waking: true });
  t.add({ id: 'a', kind: 'ask', askId: 'a1' });
  t.add({ id: 'wn', kind: 'write.dropped', waking: true });
  t.add({ id: 'h', kind: 'context-high' });
  t.add({ id: 'd', kind: 'done', child: 'c2' });
  t.start(['w', 'a', 'wn', 'h', 'd']);
  t.inbox.settle('m', 1, 'interrupted');
  const after = t.states();
  expect(after).toEqual({ w: 'queued', a: 'queued', wn: 'queued', h: 'delivered', d: 'delivered' });
  t.inbox.settle('m', 1, 'interrupted');
  expect(t.states()).toEqual(after);
  expect(t.inbox.entries('m', ['queued']).map((e) => [e.failures, e.wakeSeq])).toEqual([
    [0, null],
    [0, null],
    [0, null],
  ]);
});

test('a failed wake requeues with a failure, a delivered one settles once', () => {
  const t = inboxHarness();
  t.add({ id: 'w', kind: 'blocked', waking: true });
  t.add({ id: 'a', kind: 'ask', askId: 'a1' });
  t.start(['w', 'a']);
  t.inbox.settle('m', 1, 'failed');
  t.inbox.settle('m', 1, 'failed');
  expect(t.inbox.entries('m', ['queued']).map((e) => [e.id, e.failures])).toEqual([
    ['w', 1],
    ['a', 1],
  ]);
  t.start(['w']);
  t.inbox.settle('m', 2, 'delivered');
  t.inbox.settle('m', 2, 'failed');
  expect(t.states()).toEqual({ w: 'delivered', a: 'queued' });
});

test('a requeued state entry is absorbed by the newer queued one', () => {
  const t = inboxHarness();
  t.add({ id: 'd1', kind: 'blocked', waking: true });
  t.start(['d1']);
  t.add({ id: 'd2', kind: 'done' });
  t.inbox.settle('m', 1, 'failed');
  expect(t.states()).toEqual({ d1: 'superseded', d2: 'queued' });
  expect(t.entry('d2')).toMatchObject({
    waking: true,
    failures: 1,
    supersedes: ['d1'],
    history: 'blocked 10:01 → done 10:02',
    arrivedAt: '2026-12-04T10:01:00.000Z',
  });
});

test('a requeued context-high is absorbed by the newer one, keeping its flags', () => {
  const t = inboxHarness();
  t.add({ id: 'h1', kind: 'context-high', waking: true, stuckExempt: true });
  t.start(['h1']);
  t.add({ id: 'h2', kind: 'context-high', operatorPushed: true });
  t.inbox.settle('m', 1, 'interrupted');
  expect(t.states()).toEqual({ h1: 'superseded', h2: 'queued' });
  expect(t.entry('h2')).toMatchObject({ waking: true, operatorPushed: true, stuckExempt: true });
});

test('a superseding entry keeps the most failures and the first arrival', () => {
  const t = inboxHarness();
  t.add({ id: 'd1', kind: 'crashed', waking: true });
  t.start(['d1']);
  t.inbox.settle('m', 1, 'failed');
  t.start(['d1']);
  t.inbox.settle('m', 2, 'failed');
  const d2 = t.add({ id: 'd2', kind: 'done' });
  expect(d2).toMatchObject({ failures: 2, arrivedAt: '2026-12-04T10:01:00.000Z' });
  expect(t.entry('d2')).toEqual(d2);
});

test('an in_flight entry escalated or dropped is left alone by its settle', () => {
  const t = inboxHarness();
  t.add({ id: 'a', kind: 'ask', askId: 'a1', waking: true });
  t.add({ id: 'b', kind: 'blocked', waking: true });
  t.start(['a', 'b']);
  expect(t.inbox.escalate('m', 'b')).toBe(true);
  expect(t.inbox.escalate('m', 'b')).toBe(false);
  expect(t.inbox.dropAsk('a1').map((e) => [e.id, e.state])).toEqual([['a', 'dropped']]);
  expect(t.inbox.dropAsk('a1')).toEqual([]);
  t.inbox.settle('m', 1, 'failed');
  expect(t.states()).toEqual({ a: 'dropped', b: 'escalated' });
});

test('a reopened database keeps its entries and coalesces against them', async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'flux-inbox-')), 'flux.sqlite');
  const first = inboxHarness(path);
  first.add({ id: 'd1', kind: 'blocked', waking: true, replySeq: 4 });
  first.add({ id: 'q', kind: 'ask', askId: 'a1' });
  first.db.close();
  const second = inboxHarness(path, true);
  expect(second.entry('d1')).toMatchObject({ state: 'queued', replySeq: 4 });
  second.add({ id: 'd2', kind: 'done' });
  expect(second.states()).toEqual({ d1: 'superseded', q: 'queued', d2: 'queued' });
  second.db.close();
});
