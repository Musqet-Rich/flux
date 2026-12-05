import { expect, test } from 'vitest';

import { quietRig } from '../../test/quiet-rig.ts';
import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';
import { treeIndex } from '../tree/tree-index.ts';
import { digestFlush } from './digest-flush.ts';

// § 6's digest flush (ADR 0042), over the router's real stores. Tree: fm > g, g2; g > c, c2. A
// `batch` digest flushes once its batch finishes or its oldest done is 60 minutes old; a general's
// progress once its holder's subtree goes quiet through a turn that wasn't `operator`-only.

const { done, fromG, report } = quietRig;
const hour = 60 * 60_000;

// `now` defaults to before any entry arrived, so nothing has aged out.
const flushOf = (t: RouterHarness, now = 0) =>
  digestFlush({
    tree: () => treeIndex(t.sessions),
    inbox: t.inbox,
    reports: t.reports,
    now: () => now,
  });

// When the manager's first entry arrived, and the seq of the wake carrying it.
const arrived = (t: RouterHarness, manager: string): number =>
  Date.parse(t.entries(manager)[0]?.arrivedAt ?? '');

const wakeOf = (t: RouterHarness, manager: string): number => t.entries(manager)[0]?.wakeSeq ?? -1;

// A wake takes the manager's queued entries and its turn delivers them.
const deliver = (t: RouterHarness, manager: string): void => {
  t.wake(
    manager,
    t.inbox.entries(manager, ['queued']).map((e) => e.id),
  );
  t.inbox.settle(manager, wakeOf(t, manager), 'delivered');
};

// The progress marks of the manager's queued entries that carry one.
const progressOf = (t: RouterHarness, manager: string) =>
  t.inbox.entries(manager, ['queued']).flatMap((e) => (e.progress === null ? [] : [e.progress]));

const finishDone = (t: RouterHarness, session: string): void => {
  t.append(session, 'notify', done[0]);
  t.finish(session);
};

const shape = (t: RouterHarness, manager: string) =>
  t.entries(manager).map((e) => [e.child, e.kind, e.waking, e.batch, e.progress]);

test('a batch flushes once none of its children is running', () => {
  const t = routerHarness(true, quietRig.create().options);
  t.turn('c2', { ...fromG(t, 'batch'), end: 'open' });
  t.turn('c', { ...fromG(t, 'batch'), notifies: done });
  expect(shape(t, 'g')).toEqual([['c', 'done', false, 0, null]]);
  expect(flushOf(t).due('g')).toBe(false);
  finishDone(t, 'c2');
  expect(flushOf(t).due('g')).toBe(true);
});

test('the oldest batch done ages out after 60 minutes, while its batch still runs', () => {
  const t = routerHarness(true, quietRig.create().options);
  t.turn('c2', { ...fromG(t, 'batch'), end: 'open' });
  t.turn('c', { ...fromG(t, 'batch'), notifies: done });
  const ages = arrived(t, 'g') + hour;
  expect(flushOf(t).agesAt('g')).toBe(ages);
  expect(flushOf(t, ages - 1).due('g')).toBe(false);
  expect(flushOf(t, ages).due('g')).toBe(true);
});

test("a batch runs from one flush to the next: a send after a wake tags the wake's seq", () => {
  const t = routerHarness(true, quietRig.create().options);
  t.turn('c', { ...fromG(t, 'batch'), notifies: done });
  t.wake(
    'g',
    t.entries('g').map((e) => e.id),
  );
  t.turn('c2', { ...fromG(t, 'batch'), end: 'open' });
  const wake = wakeOf(t, 'g');
  expect(t.reports.batchOf('g', 'c')).toBe(0);
  expect(t.reports.batchOf('g', 'c2')).toBe(wake);
  expect(t.reports.batchChildren('g', wake)).toEqual(['c2']);
});

test("a general's progress flushes when its holder's subtree goes quiet, not by an operator turn", () => {
  const t = routerHarness(true, quietRig.create().options);
  t.turn('c', { provenance: ['operator'], writes: [t.op('look')], end: 'open' });
  t.turn('g', { provenance: ['wake'], notifies: done });
  expect(shape(t, 'fm')).toEqual([['g', 'done', false, null, 'waiting']]);
  // c2's finished batch is due in g's inbox, so g's late completion waits.
  t.turn('c2', { ...fromG(t, 'batch'), notifies: done });
  t.finish('c');
  expect(flushOf(t, arrived(t, 'fm') + 2 * hour).due('fm')).toBe(false);
  // g's due flush keeps fm's subtree busy until a wake takes it.
  expect(t.entries('fm')[0]?.progress).toBe('waiting');
  deliver(t, 'g');
  t.turn('g2', { provenance: ['manager:fm'], writes: [t.from('fm', 'check')], notifies: done });
  expect(t.entries('fm')[0]?.progress).toBe('due');
  expect(flushOf(t).due('fm')).toBe(true);
});

test('G13: a due flush keeps a manager turn with no done from a stopped, and its parent waiting', () => {
  const t = routerHarness(true, quietRig.create().options);
  t.turn('c', { ...fromG(t, 'batch'), notifies: done });
  const info = [{ level: 'info' as const, summary: report }];
  t.turn('g', { provenance: ['wake'], notifies: info });
  expect(shape(t, 'fm')).toEqual([['g', 'info', false, null, 'waiting']]);
});

test("a later each send takes a child out of its batch, so it no longer holds the batch's flush", () => {
  const t = routerHarness(true, quietRig.create().options);
  t.turn('c2', { ...fromG(t, 'batch'), end: 'open' });
  t.turn('c', { ...fromG(t, 'batch'), notifies: done });
  expect(flushOf(t).due('g')).toBe(false);
  t.from('g', 'something else')('c2');
  expect(t.reports.batchChildren('g', 0)).toEqual(['c']);
  expect(flushOf(t).due('g')).toBe(true);
});

test("a storm flush delivery reports due counts as due, for § 6's nothing due", () => {
  const t = routerHarness(true, quietRig.create().options);
  const storms = digestFlush({
    tree: () => treeIndex(t.sessions),
    inbox: t.inbox,
    reports: t.reports,
    now: () => 0,
    stormDue: (manager) => manager === 'g',
  });
  expect([storms.due('g'), storms.due('g2')]).toEqual([true, false]);
});

test('a turn the session carries straight on from marks no progress flush until it rests', () => {
  const t = routerHarness(true, quietRig.create().options);
  t.turn('c', { provenance: ['operator'], writes: [t.op('look')], end: 'open' });
  t.turn('g2', { provenance: ['manager:fm'], writes: [t.from('fm', 'go')], end: 'open' });
  t.turn('g', { provenance: ['wake'], notifies: done });
  t.finish('c');
  expect(progressOf(t, 'fm')).toEqual(['waiting']);
  // g2's turn ends but a § 20 sequence keeps it running into its next turn.
  t.append('g2', 'turn.ended', {});
  t.append('g2', 'turn.started', { provenance: ['self'] });
  expect(progressOf(t, 'fm')).toEqual(['waiting']);
  t.finish('g2');
  expect(progressOf(t, 'fm')).toEqual(['due']);
});
