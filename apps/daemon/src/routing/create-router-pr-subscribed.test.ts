import { expect, test } from 'vitest';

import { quietRig } from '../../test/quiet-rig.ts';
import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// ADR 0063 § 7: a session subscribed to a PR is waiting on it, which wakes no one by itself. Its
// missing report, its idle (at the turn's end or later), a manager's quiet-subtree `stopped` and a
// late `stopped` go as digest; a question, a `blocked` and a `done` still wake, and so does a `pr`
// turn the PR's change starts once it is no longer subscribed. Tree: fm > g, g2; g > c, c2.

const { minute, report, done, fromG, withTask } = quietRig;

const info = [{ level: 'info' as const, summary: report }];
const blocked = [
  { level: 'blocked' as const, summary: 'status: s / needs: pick A or B / next: n' },
];

// The router with these sessions waiting on a PR, and the rig's clock and timers.
const waitingOn = (...sessions: string[]) => {
  const rig = quietRig.create();
  const waiting = new Set(sessions);
  const t = routerHarness(true, { ...rig.options, waiting: (s) => waiting.has(s) });
  return { rig, t, waiting };
};

const entries = (t: RouterHarness, manager: string) =>
  t.entries(manager).map((e) => [e.child, e.kind, e.waking, e.idle]);

test("a captain's turn with no report is digest while it waits on a PR, idle flag and all", () => {
  const { t } = waitingOn('c');
  t.turn('c', fromG(t));
  t.turn('c2', fromG(t));
  expect(entries(t, 'g')).toEqual([
    ['c', 'stopped', false, true],
    ['c2', 'stopped', true, true],
  ]);
});

test('waiting on a PR hides no question, blocked or done', () => {
  const { t } = waitingOn('c');
  t.turn('c', { ...fromG(t), notifies: blocked });
  t.turn('c', { ...fromG(t), replies: ['Shall I squash it, A or B?'] });
  t.turn('c', { ...fromG(t), notifies: done });
  expect(entries(t, 'g').map((e) => e.slice(1, 3))).toEqual([
    ['blocked', true],
    ['needs', true],
    ['done', true],
  ]);
});

test("a PR's `pr` turn, once unsubscribed, routes to the nearest live ancestor like any non-operator turn", () => {
  const { t, waiting } = waitingOn('c');
  waiting.clear();
  t.turn('c', { provenance: ['pr'], notifies: done });
  t.turn('c2', { provenance: ['pr'] });
  expect(entries(t, 'g')).toEqual([
    ['c', 'done', true, true],
    ['c2', 'stopped', true, true],
  ]);
});

test('a captain left active by a task raises its late idle as digest while it waits on a PR', () => {
  const { rig, t } = waitingOn('c');
  withTask(t, 'c');
  withTask(t, 'c2');
  rig.advance(30 * minute);
  expect(entries(t, 'g')).toEqual([
    ['c', 'done', true, false],
    ['c2', 'done', true, false],
    ['c', 'idle', false, false],
    ['c2', 'idle', true, false],
  ]);
});

// The field marshal sends the general work, which it ends with progress, its subtree quiet.
const fromFm = (t: RouterHarness, general: string): void => {
  t.turn(general, { provenance: ['manager:fm'], writes: [t.from('fm', 'go')], notifies: info });
};

test("a general's quiet-subtree stopped is still written, as digest, while it waits on a PR", () => {
  const { t } = waitingOn('g');
  fromFm(t, 'g');
  fromFm(t, 'g2');
  expect(entries(t, 'fm')).toEqual([
    ['g', 'stopped', false, false],
    ['g2', 'stopped', true, false],
  ]);
});

test('a late stopped is digest while the general waits on a PR; a late done still wakes', () => {
  const stopped = waitingOn('g');
  stopped.t.setState('c', 'running');
  const go = stopped.t.from('fm', 'go');
  stopped.t.turn('g', { provenance: ['manager:fm'], writes: [go], notifies: info });
  stopped.t.setState('c', 'idle');
  expect(entries(stopped.t, 'fm')).toEqual([['g', 'stopped', false, false]]);
  const finished = waitingOn('g');
  finished.t.turn('c', { provenance: ['operator'], writes: [finished.t.op('look')], end: 'open' });
  finished.t.turn('g', { provenance: ['wake'], notifies: done });
  finished.t.finish('c');
  expect(entries(finished.t, 'fm')).toEqual([
    ['g', 'done', false, false],
    ['g', 'done', true, false],
  ]);
});

// The daemon's own router (open-manager-stores.ts) reads a `pr_watch` row as the session waiting
// on its PR.
test("the daemon's router reads a subscription from the watch list", () => {
  const t = routerHarness(true, {}, true);
  t.subscribe('c', 7);
  t.subscribe('c', 8);
  t.turn('c', fromG(t));
  t.unsubscribe('c', 7);
  t.turn('c', fromG(t));
  t.unsubscribe('c', 8);
  t.turn('c', fromG(t));
  expect(entries(t, 'g').map((e) => e.slice(0, 3))).toEqual([
    ['c', 'stopped', false],
    ['c', 'stopped', false],
    ['c', 'stopped', true],
  ]);
});
