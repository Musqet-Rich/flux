import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';

// § 6's digest flush through delivery (ADR 0042): a `batch` digest whose batch has finished wakes
// the manager like a waking entry, with the same 5-second wait; one whose batch still runs waits
// for its child to go idle or for 60 minutes. Notes never flush on their own.

const minute = 60_000;

const batchDone = { waking: false, digest: 'batch' as const, batch: 0 };

const running = (h: DeliveryHarness): void => {
  h.sessions.setState('c', 'running');
};

const idle = (h: DeliveryHarness): void => {
  h.sessions.setState('c', 'idle');
  h.append('c', 'session.state', { state: 'idle' });
};

test('a finished batch flushes after the burst wait', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1', ...batchDone });
  h.advance(4999);
  expect(h.sent).toEqual([]);
  h.advance(1);
  expect(h.states()).toEqual({ e1: 'in_flight' });
});

test('a batch still running flushes when its child goes idle', () => {
  const h = deliveryHarness();
  running(h);
  h.add({ id: 'e1', ...batchDone });
  h.advance(10 * minute);
  expect(h.sent).toEqual([]);
  idle(h);
  h.advance(5000);
  expect(h.states()).toEqual({ e1: 'in_flight' });
});

test('the oldest batch done ages out after 60 minutes', () => {
  const h = deliveryHarness();
  running(h);
  h.add({ id: 'e1', ...batchDone });
  expect(h.delays).toContain(60 * minute);
  h.advance(60 * minute);
  h.advance(5000);
  expect(h.states()).toEqual({ e1: 'in_flight' });
});

test('a note never flushes by itself, and with the gate closed nothing does', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1', kind: 'note', waking: false });
  const closed = deliveryHarness(false);
  closed.add({ id: 'e1', ...batchDone });
  h.advance(2 * 60 * minute);
  closed.advance(2 * 60 * minute);
  expect([h.sent, closed.sent]).toEqual([[], []]);
});

// `gc`, a captain under `c`: the batch's manager `m` is not its parent.
const grandchild = (h: DeliveryHarness): void => {
  const base = { title: 'gc', repo: '/r', worktree: '/w/gc', branch: 'b', base: 'HEAD' };
  h.sessions.create({ session: 'gc', ...base, harness: 'claude', parent: 'c' });
  h.sessions.setState('gc', 'running');
};

test("a batch child further down than the manager's own children pokes it as it goes idle", () => {
  const h = deliveryHarness();
  grandchild(h);
  h.add({ id: 'e1', child: 'gc', ...batchDone });
  h.advance(10 * minute);
  expect(h.sent).toEqual([]);
  h.sessions.setState('gc', 'idle');
  h.append('gc', 'session.state', { state: 'idle' });
  h.advance(5000);
  expect(h.states()).toEqual({ e1: 'in_flight' });
});

// G49c: a flush that came due while routing was off goes once routing is back on, as a storm's
// flush does, without waiting for the manager's next event.
test('a digest flush due while routing was off goes when routing is back on', () => {
  const h = deliveryHarness();
  running(h);
  h.routing.on = false;
  h.add({ id: 'e1', ...batchDone });
  h.advance(61 * minute);
  expect(h.sent).toEqual([]);
  h.routing.on = true;
  h.delivery.switched();
  h.advance(5000);
  expect(h.states()).toEqual({ e1: 'in_flight' });
});
