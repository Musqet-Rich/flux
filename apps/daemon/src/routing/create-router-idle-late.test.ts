import { expect, test } from 'vitest';

import { quietRig } from '../../test/quiet-rig.ts';
import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// § 22's late `idle` (ADR 0042, R4) against the rest of the router: the process ending, new work,
// `{self}` turns, and the inbox's requeue and move, which must never let it hide a report.

const { minute, done, fromG, withTask, kinds } = quietRig;

const { pendingIdle, queuedAbout } = quietRig;
const failWake = (t: RouterHarness): void => {
  quietRig.settleWake(t);
};

const idleOnly = [['c', 'idle', 'queued', true, false]];
const doneQueued = ['c', 'done', 'queued', true, false];

test('a timer that fires a little before its time still raises the idle', () => {
  const { rig, t } = pendingIdle();
  rig.advance(30 * minute - 1);
  rig.fire();
  expect(kinds(t, 'g').slice(1)).toEqual(idleOnly);
});

test('a process that exits by itself raises the idle; one the operator ends raises it as digest', () => {
  const ending = pendingIdle();
  ending.t.router.exited('c', false);
  expect(kinds(ending.t, 'g').slice(1)).toEqual(idleOnly);
  const closing = pendingIdle();
  closing.t.router.exited('c', true);
  closing.rig.advance(60 * minute);
  expect(kinds(closing.t, 'g')).toEqual([doneQueued, ['c', 'idle', 'queued', false, false]]);
});

// § 19: a manager's own close or `/clear` makes no entry for itself; another's still does.
test('a close by the nearest live manager raises no idle for it; a close by anyone else does', () => {
  const own = pendingIdle();
  own.t.router.closing('c', 'g');
  own.t.router.exited('c', true);
  own.rig.advance(60 * minute);
  expect(kinds(own.t, 'g')).toEqual([doneQueued]);
  const other = pendingIdle();
  other.t.router.closing('c', 'fm');
  other.t.router.exited('c', true);
  expect(kinds(other.t, 'g')).toEqual([doneQueued, ['c', 'idle', 'queued', false, false]]);
});

// The mark goes when the close finishes, even with no process to end (a `/clear` of an idle one).
test("a manager's finished close leaves no mark: a later operator interrupt still raises the idle", () => {
  const { t } = pendingIdle();
  t.router.closing('c', 'g');
  t.router.closing('c', null);
  t.router.exited('c', true);
  expect(kinds(t, 'g')).toEqual([doneQueued, ['c', 'idle', 'queued', false, false]]);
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

test('new work clears the flag on a queued entry, and on one in flight if its wake fails', () => {
  const t = routerHarness(true, quietRig.create().options);
  t.turn('c', { ...fromG(t), notifies: done });
  t.turn('c2', { ...fromG(t), notifies: done });
  t.wake('g', ['e2']);
  t.turn('c', { ...fromG(t), end: 'open' });
  t.turn('c2', { ...fromG(t), end: 'open' });
  failWake(t);
  expect(kinds(t, 'g')).toEqual([doneQueued, ['c2', 'done', 'queued', true, false]]);
});

test('a late idle in flight when the child gets new work is dropped if its wake fails', () => {
  const { rig, t } = pendingIdle();
  rig.advance(30 * minute);
  t.wake('g', ['e2']);
  t.turn('c', { ...fromG(t), end: 'open' });
  failWake(t);
  expect(kinds(t, 'g').map((e) => e.slice(1, 3))).toEqual([
    ['done', 'queued'],
    ['idle', 'dropped'],
  ]);
});

test('tasks that go inside a {self} turn, or with a crash in one, still raise the idle', () => {
  const ended = pendingIdle();
  ended.t.turn('c', { provenance: ['self'], writes: [ended.t.self('/compact')], end: 'open' });
  ended.t.append('c', 'task.ended', { taskId: 'bg', status: 'completed', summary: '' });
  ended.t.finish('c');
  expect(kinds(ended.t, 'g').slice(1)).toEqual(idleOnly);
  const crashed = pendingIdle();
  crashed.t.turn('c', { provenance: ['self'], writes: [crashed.t.self('/compact')], end: 'crash' });
  expect(kinds(crashed.t, 'g').slice(1)).toEqual(idleOnly);
});

test("the turn a batch child's task end starts stays digest, flagged idle", () => {
  const rig = quietRig.create();
  const t = routerHarness(true, rig.options);
  withTask(t, 'c', 'batch');
  t.append('c', 'task.ended', { taskId: 'bg', status: 'completed', summary: 'CI green' });
  t.turn('c', { notifies: done });
  expect(kinds(t, 'g').at(-1)).toEqual(['c', 'done', 'queued', false, true]);
});

test('a write still waiting keeps the late idle back', () => {
  const { t } = pendingIdle();
  t.held.op('later')('c');
  t.router.exited('c', false);
  expect(kinds(t, 'g')).toEqual([doneQueued]);
});
