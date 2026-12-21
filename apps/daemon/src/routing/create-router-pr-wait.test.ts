import { expect, test } from 'vitest';

import { quietRig } from '../../test/quiet-rig.ts';
import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// ADR 0058 § 5: a session with a pending background `flux_pr_wait` is waiting on that PR, which
// wakes no one by itself. Its missing report, its idle (at the turn's end or later), a manager's
// quiet-subtree `stopped` and a late `stopped` go as digest; a question, a `blocked` and a `done`
// still wake, and so does the `pr` turn the wait's end starts. Tree: fm > g, g2; g > c, c2.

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
  const asks = [
    {
      level: 'info' as const,
      summary: 'status: s / needs: squash, A or B? / next: n',
    },
  ];
  t.turn('c', { ...fromG(t), notifies: asks });
  t.turn('c', { ...fromG(t), notifies: done });
  expect(entries(t, 'g').map((e) => e.slice(1, 3))).toEqual([
    ['blocked', true],
    ['needs', true],
    ['done', true],
  ]);
});

test("the wait's own `pr` turn routes to the nearest live ancestor like any non-operator turn", () => {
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

// The daemon's own router (open-manager-stores.ts) reads a pending `pr_wake` row as the session
// waiting on its PR.
test("the daemon's router reads a pending background wait from the store", () => {
  const t = routerHarness(true, {}, true);
  const ref = { owner: 'o', name: 'r', number: 7 };
  const wake = { session: 'c', ref, until: 'merged' as const, started: 1, deadline: 2 };
  t.prWakeStore.put(wake);
  t.turn('c', fromG(t));
  t.prWakeStore.drop('c', ref);
  t.turn('c', fromG(t));
  expect(entries(t, 'g').map((e) => e.slice(0, 3))).toEqual([
    ['c', 'stopped', false],
    ['c', 'stopped', true],
  ]);
});
