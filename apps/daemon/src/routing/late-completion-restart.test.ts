import { expect, test } from 'vitest';

import { quietRig } from '../../test/quiet-rig.ts';
import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';

// § 6's late completion across a daemon restart (ADR 0042 § 12): a general's last judged turn is
// kept in its routing marks, so the start judges it again, unless the restart caught a session in
// its subtree mid-turn: settling's own idles produce nothing. Tree: fm > g, g2; g > c, c2.

const { done } = quietRig;

const kinds = (t: RouterHarness, manager: string) =>
  t.entries(manager).map((e) => [e.child, e.kind, e.waking, e.state]);

// c's done, its task still open, was delivered to g, whose wake turn reported progress as a
// digest; then the daemon stopped, closing every agent, so the task no longer counts after it.
const stoppedWhileWatching = (): RouterHarness => {
  const t = routerHarness(true, quietRig.create().options);
  quietRig.withTask(t, 'c');
  const ids = t.entries('g').map((e) => e.id);
  t.wake('g', ids);
  const seq = t.entries('g')[0]?.wakeSeq ?? 0;
  t.inbox.settle('g', seq, 'delivered');
  t.turn('g', { provenance: ['wake'], notifies: done });
  t.router.closed('c');
  t.router.closed('g');
  return t;
};

// The same, but c was mid-turn, so the start settled it to idle without the router seeing it.
const stoppedMidTurn = (): RouterHarness => {
  const t = routerHarness(true, quietRig.create().options);
  t.turn('c', { provenance: ['operator'], writes: [t.op('look')], end: 'open' });
  t.turn('g', { provenance: ['wake'], notifies: done });
  t.router.closed('c');
  t.router.closed('g');
  t.sessions.setState('c', 'idle');
  return t;
};

// What fm holds about g.
const fmDone = (t: RouterHarness) => kinds(t, 'fm').filter((k) => k[0] === 'g');

test('a general’s turn from before a restart is judged at the start, once', () => {
  const t = stoppedWhileWatching();
  expect(fmDone(t)).toEqual([['g', 'done', false, 'queued']]);
  t.router.started([]);
  expect(fmDone(t)).toEqual([
    ['g', 'done', false, 'superseded'],
    ['g', 'done', true, 'queued'],
  ]);
  t.router.started([]);
  expect(fmDone(t)).toHaveLength(2);
});

test('a general with a session the restart caught mid-turn in its subtree is not judged', () => {
  const t = stoppedMidTurn();
  t.router.started(['c']);
  expect(fmDone(t)).toEqual([['g', 'done', false, 'queued']]);
});

test('an archived general’s record goes with it', () => {
  const t = stoppedWhileWatching();
  t.router.archived('g');
  t.router.started([]);
  expect(fmDone(t).filter((k) => k[2] === true)).toEqual([]);
});

test('a sibling’s turn after the start doesn’t judge the cut general; the caught one’s does', () => {
  const t = stoppedMidTurn();
  t.router.started(['c']);
  t.turn('c2', { provenance: ['operator'], writes: [t.op('and you?')] });
  expect(fmDone(t)).toEqual([['g', 'done', false, 'queued']]);
  t.turn('c', { provenance: ['operator'], writes: [t.op('still there?')] });
  expect(fmDone(t)).toEqual([
    ['g', 'done', false, 'superseded'],
    ['g', 'done', true, 'queued'],
  ]);
});

test('archiving the session the start caught frees its general to be judged', () => {
  const t = stoppedMidTurn();
  t.router.started(['c']);
  t.sessions.setArchived('c', true);
  t.turn('c2', { provenance: ['operator'], writes: [t.op('and you?')] });
  expect(fmDone(t)).toEqual([
    ['g', 'done', false, 'superseded'],
    ['g', 'done', true, 'queued'],
  ]);
});
