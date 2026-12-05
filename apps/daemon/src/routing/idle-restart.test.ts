import { expect, test } from 'vitest';

import { quietRig } from '../../test/quiet-rig.ts';
import type { RouterHarness } from '../../test/router-harness.ts';

// § 19's deferred `stopped` across a daemon restart (ADR 0042 §§ 12, 22): a captain's late `idle`,
// waiting on a background task, is kept in its routing marks, so the next start releases it, the
// process (and its task) being gone. The daemon's own stop closes every agent without dropping
// it; any other close or an archive drops it as before. Tree: fm > g > c.

const idles = (t: RouterHarness) =>
  t.entries('g').flatMap((e) => (e.kind === 'idle' ? [[e.waking, e.text]] : []));

test('a late idle waiting when the daemon stops is released at the next start', () => {
  const { t } = quietRig.pendingIdle();
  expect(idles(t)).toEqual([]);
  t.router.stopping();
  t.router.closed('c');
  t.router.started([]);
  expect(idles(t)).toEqual([[true, 'idle: the process ended with a background task open']]);
  t.router.started([]);
  expect(idles(t)).toHaveLength(1);
});

test('a close that is not the daemon’s stop drops it, so a start releases nothing', () => {
  const { t } = quietRig.pendingIdle();
  t.router.closed('c');
  t.router.started([]);
  expect(idles(t)).toEqual([]);
});

test('an ask takes it back before the stop', () => {
  const { t } = quietRig.pendingIdle();
  t.setState('c', 'waiting_user');
  t.setState('c', 'idle');
  t.router.stopping();
  t.router.closed('c');
  t.router.started([]);
  expect(idles(t)).toEqual([]);
});

test('between the stop and the closes, a lapse that raises it still clears the mark', () => {
  const { rig, t } = quietRig.pendingIdle();
  t.router.stopping();
  rig.advance(30 * quietRig.minute);
  expect(idles(t)).toEqual([[true, '']]);
  t.router.closed('c');
  t.router.started([]);
  expect(idles(t)).toHaveLength(1);
});

test('one not quiet at the start says the process ended when it is raised later', () => {
  const { rig, t } = quietRig.pendingIdle();
  t.router.stopping();
  t.router.closed('c');
  rig.c.held.add('c');
  t.router.started([]);
  expect(idles(t)).toEqual([]);
  rig.c.held.delete('c');
  t.router.quietChanged('c');
  expect(idles(t)).toEqual([[true, 'idle: the process ended with a background task open']]);
});

test('an exit the operator caused releases it as digest, saying the process ended', () => {
  const { t } = quietRig.pendingIdle();
  t.router.exited('c', true);
  expect(idles(t)).toEqual([[false, 'idle: the process ended with a background task open']]);
});
