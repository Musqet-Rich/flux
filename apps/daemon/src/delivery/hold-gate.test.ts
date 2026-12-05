import { expect, test } from 'vitest';

import { deliveryHarness } from '../../test/delivery-harness.ts';

// Delivery under the operator hold (ADR 0042 § 5, delivery-pace.ts `pick`): a hold on the manager
// pauses its wakes, and their 5-second gather starts again when it ends; under a send's hold only
// § 13 relays go (G28), and relays skip the 2-minute spacing, taking every queued entry with them
// when there is no hold (G43); "release" resets a tripped breaker.

const minute = 60_000;

test("a hold pauses the manager's wakes; their gather starts again when it ends", () => {
  const h = deliveryHarness();
  h.hold.kind = 'interrupt';
  h.add({ id: 'e1' });
  // Within § 10's 10-minute stuck clock, which would take the entry to the phone.
  h.advance(5 * minute);
  expect(h.sent).toEqual([]);
  h.hold.kind = 'none';
  h.delivery.holdEnded('m');
  h.advance(4999);
  expect(h.states()).toEqual({ e1: 'queued' });
  h.advance(1);
  expect(h.states()).toEqual({ e1: 'in_flight' });
});

test("under a send's hold only the relayed entries go; the rest stay queued", () => {
  const h = deliveryHarness();
  h.hold.kind = 'send';
  h.hold.relays = ['e2'];
  h.add({ id: 'e1', kind: 'ask', askId: 'a1' });
  h.add({ id: 'e2' });
  h.advance(5000);
  expect(h.states()).toEqual({ e1: 'queued', e2: 'in_flight' });
});

test('with no hold, relays skip the 2-minute spacing, not the 5-second gather, and take the rest', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.turn();
  h.hold.relays = ['e3'];
  h.add({ id: 'e2', kind: 'ask', askId: 'a1' });
  h.add({ id: 'e3' });
  h.advance(4999);
  expect(h.sent).toHaveLength(1);
  h.advance(1);
  expect([h.sent.length, h.states()]).toEqual([
    2,
    { e1: 'delivered', e2: 'in_flight', e3: 'in_flight' },
  ]);
});

test("under a send's hold, relays skip the spacing alone; the rest wait for the hold", () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.turn();
  h.hold.kind = 'send';
  h.hold.relays = ['e3'];
  h.add({ id: 'e2', kind: 'ask', askId: 'a1' });
  h.add({ id: 'e3' });
  h.advance(5000);
  expect([h.sent.length, h.states()]).toEqual([
    2,
    { e1: 'delivered', e2: 'queued', e3: 'in_flight' },
  ]);
});

test('release resets a tripped breaker, and the wake it held back goes', () => {
  const h = deliveryHarness();
  const trip = h.db.prepare('UPDATE sessions SET breaker = ? WHERE session = ?');
  trip.run(new Date().toISOString(), 'm');
  h.add({ id: 'e1' });
  h.advance(minute);
  h.delivery.release('c');
  h.delivery.holdEnded('c');
  h.advance(minute);
  expect(h.sent).toEqual([]);
  h.delivery.release('m');
  h.advance(5000);
  expect(h.sent).toHaveLength(1);
  const row = h.db.prepare('SELECT breaker FROM sessions WHERE session = ?').get('m');
  expect(row).toEqual({ breaker: null });
});
