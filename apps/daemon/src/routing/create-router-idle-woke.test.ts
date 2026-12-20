import { expect, test } from 'vitest';

import { quietRig } from '../../test/quiet-rig.ts';
import type { RouterHarness } from '../../test/router-harness.ts';
import { routerHarness } from '../../test/router-harness.ts';
import type { UnchainPlan } from '../tree/unchain.ts';

// § 22's idle flag making an entry waking (ADR 0042, R4): a quiet `each` turn whose only question
// is a § 19 repeat wakes for the idle news, and new work takes that waking back, unless something
// it absorbed woke on its own merits, through coalescing, requeue and § 15's moves.

const { fromG, settleWake, queuedAbout } = quietRig;
const needs = [{ level: 'info' as const, summary: 'status: stuck / needs: a key / next: wait' }];

// `g`'s turn on `c`: its write reached `c`, so the question is new (waking on its own).
const asked = (t: RouterHarness): void => {
  t.turn('c', { ...fromG(t), notifies: needs });
};
// A turn `g` started with no write (its provenance names it, so `g` is the `each` sender), on
// which `c` restates the question: a § 19 repeat, waking only by the idle flag.
const restated = (t: RouterHarness): void => {
  t.turn('c', { provenance: ['manager:g'], notifies: needs });
};
const newWork = (t: RouterHarness): void => {
  t.turn('c', { ...fromG(t), end: 'open' });
};
const delivered = (t: RouterHarness, id: string): void => {
  t.wake('g', [id]);
  settleWake(t, 'delivered');
};
const last = (t: RouterHarness, manager = 'g') => {
  const e = t.inbox
    .entries(manager, ['queued'])
    .findLast((x) => x.child === 'c' && x.kind !== 'note');
  return [e?.kind, e?.waking, e?.idleWoke];
};
// `c`'s queued `done` in `manager`'s inbox: waking, and flagged idle.
const doneIn = (t: RouterHarness, manager: string) => {
  const e = t.inbox.entries(manager, ['queued']).find((x) => x.child === 'c' && x.kind === 'done');
  return [e?.waking, e?.idle];
};
const fresh = () => routerHarness(true, quietRig.create().options);

test("an each sender's quiet repeat wakes for idle; new work takes the waking back", () => {
  const t = fresh();
  asked(t);
  delivered(t, 'e1');
  restated(t);
  expect(last(t)).toEqual(['needs', true, true]);
  newWork(t);
  expect(last(t)).toEqual(['needs', false, false]);
});

test('a chain of repeats stays waking only by the flag; one over a real question keeps waking', () => {
  const chain = fresh();
  asked(chain);
  delivered(chain, 'e1');
  restated(chain);
  restated(chain);
  // The second repeat absorbed the first, flag-woken as both were (G36 c).
  expect(queuedAbout(chain, 'g', 'c')).toEqual(['needs']);
  expect(last(chain)).toEqual(['needs', true, true]);
  expect(chain.inbox.entries('g', ['queued'])[0]?.history).toMatch(/^needs \S+ → needs/u);
  newWork(chain);
  expect(last(chain)).toEqual(['needs', false, false]);
  const over = fresh();
  asked(over);
  restated(over);
  expect(last(over)).toEqual(['needs', true, false]);
  newWork(over);
  expect(last(over)).toEqual(['needs', true, false]);
});

test('a real question requeued under a repeat keeps it waking after new work', () => {
  const t = fresh();
  asked(t);
  t.wake('g', ['e1']);
  restated(t);
  settleWake(t);
  newWork(t);
  expect(last(t)).toEqual(['needs', true, false]);
});

// An inbox move (a down manager's to its parent, delivery/manager-down.ts; an archived Lead's
// captains no longer follow theirs, ADR 0063 § 1).
test("an inbox move keeps which waking was the flag's", () => {
  const t = fresh();
  asked(t);
  delivered(t, 'e1');
  restated(t);
  t.inbox.move('g', 'fm');
  expect(last(t, 'fm')).toEqual(['needs', true, true]);
  newWork(t);
  expect(last(t, 'fm')).toEqual(['needs', false, false]);
  // One that absorbed a real question keeps waking in its new inbox.
  const over = fresh();
  asked(over);
  restated(over);
  over.inbox.move('g', 'fm');
  newWork(over);
  expect(last(over, 'fm')).toEqual(['needs', true, false]);
});

test('a flagged entry gone stale in flight comes back unflagged through a move', () => {
  const t = fresh();
  t.turn('c', { ...fromG(t), notifies: quietRig.done });
  t.wake('g', ['e1']);
  newWork(t);
  t.inbox.move('g', 'fm');
  expect(doneIn(t, 'fm')).toEqual([true, false]);
});

// `c`'s late idle (e2), and a repeat the flag alone made waking (e4), both went in a wake; then
// `c` got new work.
const staleBoth = () => {
  const { rig, t } = quietRig.pendingIdle();
  rig.advance(30 * quietRig.minute);
  t.append('c', 'task.ended', { taskId: 'bg', status: 'completed', summary: '' });
  asked(t);
  delivered(t, 'e3');
  restated(t);
  t.wake('g', ['e2', 'e4']);
  newWork(t);
  return t;
};

// What the phone got, and which of the stale pair `g` dropped.
const outcome = (t: RouterHarness) => ({
  pushed: t.pushes.map((p) => p.type),
  dropped: t.inbox.entries('g', ['dropped']).map((e) => e.id),
});

test('parent_down drops what went stale, never pushing it', () => {
  const t = staleBoth();
  t.sessions.setArchived('fm', true);
  t.router.archived('fm');
  t.sessions.setArchived('g', true);
  t.router.archived('g');
  expect(outcome(t)).toEqual({ pushed: [], dropped: ['e2', 'e4'] });
});

test('unchaining drops what went stale, never pushing it', () => {
  const t = staleBoth();
  const plan: UnchainPlan = { unchained: ['g'], unassigned: [] };
  t.router.unchaining(plan, false);
  expect(outcome(t)).toEqual({ pushed: [], dropped: ['e2', 'e4'] });
});
