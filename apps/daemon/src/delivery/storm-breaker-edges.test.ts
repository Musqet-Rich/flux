import { expect, test, vi } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';
import { stormBreaker } from './storm-breaker.ts';

// The breaker's edges (ADR 0042 § 11): it goes with the manager's `chain` and with an archive, a
// wake refused before it was sent is not counted, and a fault in a batch never escapes its timer.

const minute = 60_000;

const wakes = (h: DeliveryHarness, n: number): void => {
  for (let i = 0; i < n; i += 1) {
    h.add({ id: `w${String(i)}`, child: `k${String(i % 4)}`, text: `report ${String(i)}` });
    h.advance(2 * minute);
    h.turn();
  }
};

const tripped = (): DeliveryHarness => {
  const h = deliveryHarness();
  wakes(h, 24);
  h.add({ id: 'late', text: 'one more' });
  h.advance(2 * minute);
  return h;
};

// Lets the refused send's rejection run its handlers.
const settled = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

const breakerOf = (h: DeliveryHarness): unknown =>
  h.db.prepare("SELECT breaker FROM sessions WHERE session = 'm'").get()?.['breaker'];

test.each([
  [
    'archived',
    (h: DeliveryHarness) => {
      h.sessions.setArchived('m', true);
    },
  ],
  [
    'unchained',
    (h: DeliveryHarness) => {
      h.sessions.clearChain('m');
    },
  ],
])('a manager %s loses its tripped breaker, and no batch follows', (_, leave) => {
  const h = tripped();
  expect(breakerOf(h)).toEqual(expect.any(String));
  leave(h);
  expect(breakerOf(h)).toBeNull();
  h.advance(70 * minute);
  expect(h.pushes).toHaveLength(1);
  expect(h.states()['late']).toBe('queued');
});

test('a wake refused before it was sent is not counted', async () => {
  const h = deliveryHarness();
  wakes(h, 23);
  h.manager.refuse = 'conflict';
  h.add({ id: 'r1', text: 'refused' });
  h.advance(2 * minute);
  await settled();
  h.manager.refuse = null;
  h.advance(5000);
  expect(h.sent).toHaveLength(24);
  expect(h.pushes).toEqual([]);
});

test('a batch that throws is logged, and the next slot an hour on is still armed', () => {
  const h = deliveryHarness();
  const tenAgo = new Date(h.now() - 10 * minute).toISOString();
  h.db.prepare("UPDATE sessions SET breaker = ? WHERE session = 'm'").run(tenAgo);
  const timers: { run: () => void; ms: number }[] = [];
  const breaker = stormBreaker({
    db: h.db,
    now: h.now,
    schedule: (run, ms) => {
      timers.push({ run, ms });
      return { cancel: () => {} };
    },
    tripped: () => {},
    restartPaused: () => false,
    batch: () => {
      throw new RangeError('database is locked');
    },
  });
  breaker.resume();
  expect(() => timers[0]?.run()).not.toThrow();
  expect(timers.map((t) => t.ms)).toEqual([0, 60 * minute]);
});

// G49b: the paused chip and the trip's push are each their own step, so one throwing never skips
// the other.
test("a fault moving the paused chip still sends the trip's push, and is logged", () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const h = deliveryHarness();
  wakes(h, 24);
  h.treeChanges.fail = true;
  h.add({ id: 'late', text: 'one more' });
  h.advance(2 * minute);
  expect(h.pushes.map((p) => p.type)).toEqual(['storm']);
  expect(String(logged.mock.calls[0]?.[0])).toContain('paused chip not moved');
  logged.mockRestore();
});
