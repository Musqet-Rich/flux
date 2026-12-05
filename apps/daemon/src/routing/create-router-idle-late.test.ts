import { expect, test } from 'vitest';

import { quietRig } from '../../test/quiet-rig.ts';
import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// § 22's late `idle` (ADR 0042, R4) against the rest of the router: the process ending, new work,
// `{self}` turns, and the inbox's requeue and move, which must never let it hide a report.

const { minute, done, fromG, withTask, kinds } = quietRig;

// `c` ends a turn from `g` with a task open: a done queued, an idle pending.
const pendingIdle = () => {
  const rig = quietRig.create();
  const t = routerHarness(true, rig.options);
  withTask(t, 'c');
  return { rig, t };
};

// The wake carrying `g`'s in-flight entries fails, so they go back to `queued`.
const failWake = (t: RouterHarness): void => {
  for (const e of t.inbox.entries('g', ['in_flight'])) {
    t.inbox.settle('g', e.wakeSeq ?? 0, 'failed');
  }
};

// The kinds of `manager`'s queued entries about `child`.
const queuedAbout = (t: RouterHarness, manager: string, child: string) =>
  t.inbox.entries(manager, ['queued']).flatMap((e) => (e.child === child ? [e.kind] : []));

const idleOnly = [['c', 'idle', 'queued', true, false]];
const doneQueued = ['c', 'done', 'queued', true, false];

test('a timer that fires a little before its time still raises the idle', () => {
  const { rig, t } = pendingIdle();
  rig.advance(30 * minute - 1);
  rig.fire();
  expect(kinds(t, 'g').slice(1)).toEqual(idleOnly);
});

test("a process that exits by itself raises the idle; one the operator ends doesn't", () => {
  const ending = pendingIdle();
  ending.t.router.exited('c', false);
  expect(kinds(ending.t, 'g').slice(1)).toEqual(idleOnly);
  const closing = pendingIdle();
  closing.t.router.exited('c', true);
  closing.rig.advance(60 * minute);
  expect(kinds(closing.t, 'g')).toEqual([doneQueued]);
});

test("an exit a nudge sequence carries on past leaves none of the old process's tasks open", () => {
  const { t } = pendingIdle();
  t.turn('c', { ...fromG(t), notifies: done, end: 'open' });
  t.router.exited('c', false);
  t.finish('c');
  expect(kinds(t, 'g')).toEqual([
    ['c', 'done', 'superseded', true, false],
    ['c', 'done', 'queued', true, true],
  ]);
});

test('new work takes back a queued idle and the flag; a {self} turn keeps the idle pending', () => {
  const { rig, t } = pendingIdle();
  t.turn('c', { provenance: ['self'], writes: [t.self('/compact')] });
  rig.advance(30 * minute);
  expect(kinds(t, 'g').slice(1)).toEqual(idleOnly);
  t.turn('c', { ...fromG(t), notifies: done });
  t.turn('c', { ...fromG(t), end: 'open' });
  expect(kinds(t, 'g').map((e) => e.slice(1))).toEqual([
    ['done', 'superseded', true, false],
    ['idle', 'dropped', true, false],
    ['done', 'queued', true, false],
  ]);
});

test('a requeued done is never absorbed by a later idle queued beside it', () => {
  const { rig, t } = pendingIdle();
  t.wake('g', ['e1']);
  rig.advance(30 * minute);
  failWake(t);
  expect(kinds(t, 'g')).toEqual([doneQueued, ...idleOnly]);
});

test("an archive's move keeps a done and the later idle beside it", () => {
  const { rig, t } = pendingIdle();
  rig.advance(30 * minute);
  t.sessions.setArchived('g', true);
  t.router.archived('g');
  // Beside them, the archive's own note about the move.
  expect(queuedAbout(t, 'fm', 'c')).toEqual(['done', 'idle', 'note']);
});
