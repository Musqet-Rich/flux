import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';

// A child storm's edges (ADR 0042 § 11): the flush follows the demoted entries themselves, a
// wake that fails mid-storm never makes the child's entry waking again, and an ask copied to two
// managers rings the phone once.

const minute = 60_000;

const looping = (h: DeliveryHarness): void => {
  for (const id of ['e1', 'e2', 'e3']) h.add({ id, kind: 'blocked', text: 'same thing' });
};

const second = (h: DeliveryHarness): void => {
  h.sessions.create({ ...h.sessions.get('m'), session: 'h2', title: 'Heir' });
};

const entry = (h: DeliveryHarness, id: string) => h.entries().find((e) => e.id === id);

test('demoted entries that already rode out leave nothing to flush', () => {
  const h = deliveryHarness();
  looping(h);
  expect(h.delivery.rideAlong('m')).not.toBeNull();
  h.turn();
  h.add({ id: 'd1', child: 'k', kind: 'note', waking: false });
  h.advance(61 * minute);
  expect(h.sent).toEqual([]);
});

test('a child forgotten (archived or detached) loses its storm and its flush', () => {
  const h = deliveryHarness();
  looping(h);
  h.delivery.forget('c');
  h.advance(61 * minute);
  expect(h.sent).toEqual([]);
});

test('a flush wake that fails is tried again', () => {
  const h = deliveryHarness();
  looping(h);
  h.advance(60 * minute);
  h.advance(5000);
  expect(h.sent).toHaveLength(1);
  h.turn({ error: true });
  h.advance(2 * minute);
  expect(h.sent).toHaveLength(2);
});

test('an entry sent back to queued mid-storm is demoted again', () => {
  const h = deliveryHarness();
  h.add({ id: 'e0', kind: 'done', text: 'first' });
  h.advance(5000);
  looping(h);
  h.turn({ error: true });
  expect(entry(h, 'e3')).toMatchObject({ state: 'queued', waking: false });
  h.advance(10 * minute);
  expect(h.sent).toHaveLength(1);
});

test('demoted entries moved to another manager flush from there', () => {
  const h = deliveryHarness();
  second(h);
  looping(h);
  h.inbox.move('m', 'h2');
  h.advance(60 * minute);
  h.advance(5000);
  expect(h.sent).toHaveLength(1);
  expect(h.inbox.entries('h2', ['in_flight']).map((e) => e.id)).toContain('e3');
});

test('an ask copied to two managers leaves both inboxes and is pushed once', () => {
  const h = deliveryHarness();
  second(h);
  looping(h);
  h.add({ id: 'a1', manager: 'h2', kind: 'ask', askId: 'ask1', text: 'which way?' });
  h.add({ id: 'a1', kind: 'ask', askId: 'ask1', text: 'which way?' });
  expect(h.inbox.entries('h2', ['escalated']).map((e) => e.id)).toEqual(['a1']);
  expect(entry(h, 'a1')?.state).toBe('escalated');
  h.advance(60_000);
  expect(h.pushes.filter((p) => p.type === 'ask')).toHaveLength(1);
});

test('an ask raised mid-storm is pushed once, though its copies arrive one at a time', () => {
  const h = deliveryHarness();
  second(h);
  looping(h);
  h.add({ id: 'a2', kind: 'ask', askId: 'ask2', text: 'left or right?' });
  h.add({ id: 'a2', manager: 'h2', kind: 'ask', askId: 'ask2', text: 'left or right?' });
  expect(h.inbox.entries('h2', ['escalated']).map((e) => e.id)).toEqual(['a2']);
  h.advance(60_000);
  expect(h.pushes.filter((p) => p.type === 'ask')).toHaveLength(1);
});

test('a flush that came due while routing was off goes once it is back on', () => {
  const h = deliveryHarness();
  looping(h);
  h.routing.on = false;
  h.advance(61 * minute);
  expect(h.sent).toEqual([]);
  h.routing.on = true;
  h.delivery.switched();
  h.advance(5000);
  expect(h.sent).toHaveLength(1);
});

test('an entry sent back to queued while routing is off is still demoted', () => {
  const h = deliveryHarness();
  h.add({ id: 'e0', kind: 'done', text: 'first' });
  h.advance(5000);
  looping(h);
  h.routing.on = false;
  h.turn({ error: true });
  expect(entry(h, 'e3')).toMatchObject({ state: 'queued', waking: false });
});
