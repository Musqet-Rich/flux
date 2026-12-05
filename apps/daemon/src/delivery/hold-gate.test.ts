import { expect, test } from 'vitest';

import { deliveryHarness } from '../../test/delivery-harness.ts';

// Delivery under the operator hold (ADR 0042 § 5): a hold on the manager pauses its wakes until
// it ends; § 13 relays skip the 2-minute spacing (G28); "release" resets a tripped breaker (§ 11).

const minute = 60_000;

test('a hold on the manager pauses its wakes; they go once it ends', () => {
  const h = deliveryHarness();
  h.hold.shut = true;
  h.add({ id: 'e1' });
  h.advance(10 * minute);
  expect(h.sent).toEqual([]);
  h.hold.shut = false;
  h.delivery.holdEnded('m');
  h.advance(5000);
  expect(h.states()).toEqual({ e1: 'in_flight' });
});

test('relayed entries skip the 2-minute spacing, not the 5-second gather', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.turn();
  h.hold.relays = true;
  h.add({ id: 'e2' });
  h.advance(4999);
  expect(h.sent).toHaveLength(1);
  h.advance(1);
  expect(h.sent).toHaveLength(2);
});

test('release resets a tripped breaker, and the wake it held back goes', () => {
  const h = deliveryHarness();
  h.db
    .prepare('UPDATE sessions SET breaker = ? WHERE session = ?')
    .run(new Date().toISOString(), 'm');
  h.add({ id: 'e1' });
  h.advance(minute);
  expect(h.sent).toEqual([]);
  h.delivery.release('m');
  h.advance(5000);
  expect(h.sent).toHaveLength(1);
  expect(h.db.prepare('SELECT breaker FROM sessions WHERE session = ?').get('m')).toEqual({
    breaker: null,
  });
});
