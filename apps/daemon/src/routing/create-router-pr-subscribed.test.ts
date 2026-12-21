import { expect, test } from 'vitest';

import { quietRig } from '../../test/quiet-rig.ts';
import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// ADR 0063 § 5 and § 7: a session subscribed to a PR (a `pr_watch` row) waits on it by ending its
// turn idle, so its idle, at the turn's end or later, is digest. Its turns are judged as any
// other's: one ending with no report still wakes the manager (§ 5.2), since the PR may never
// change again (CI done, a review waited on) and only the manager would notice the stall.
// Tree: fm > g, g2; g > c, c2.

const { minute, fromG, withTask } = quietRig;

const none = [{ level: 'info' as const, summary: 'status: on CI / needs: none / next: merge' }];

const subscribedTo = (...sessions: string[]) => {
  const rig = quietRig.create();
  const subscribed = new Set(sessions);
  return { rig, t: routerHarness(true, { ...rig.options, subscribed: (s) => subscribed.has(s) }) };
};

const entries = (t: RouterHarness, manager: string) =>
  t.entries(manager).map((e) => [e.child, e.kind, e.waking, e.idle]);

test("a subscribed captain's needs: none report and idle are digest; another's idle wakes", () => {
  const { t } = subscribedTo('c');
  t.turn('c', { ...fromG(t), notifies: none });
  t.turn('c2', { ...fromG(t), notifies: none });
  expect(entries(t, 'g')).toEqual([
    ['c', 'info', false, true],
    ['c2', 'info', true, true],
  ]);
});

test("a subscribed captain's turn with no report still wakes its manager", () => {
  const { t } = subscribedTo('c');
  t.turn('c', fromG(t));
  expect(entries(t, 'g')).toEqual([['c', 'stopped', true, true]]);
});

test('a subscribed captain left active by a task raises its late idle as digest', () => {
  const { rig, t } = subscribedTo('c');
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

// The daemon's own router (open-manager-stores.ts) reads a `pr_watch` row as the subscription.
test("the daemon's router reads a subscription from the watch list", () => {
  const t = routerHarness(true, {}, true);
  t.subscribe('c', 7);
  t.turn('c', { ...fromG(t), notifies: none });
  t.turn('c', fromG(t));
  expect(entries(t, 'g').map((e) => e.slice(0, 3))).toEqual([
    ['c', 'info', false],
    ['c', 'stopped', true],
  ]);
});
