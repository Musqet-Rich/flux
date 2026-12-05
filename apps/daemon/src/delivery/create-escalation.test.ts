import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';

// § 10's escalation (ADR 0042): stuck waking entries and routed asks past their last call go to
// the phone, each with a note to the manager; a long rate-limit hold pushes once.

const minute = 60_000;

const escalations = (h: DeliveryHarness, session = 'c'): unknown[] =>
  h.log
    .read(session, 0)
    .events.filter((e) => e.type === 'escalated')
    .map((e) => e.payload);

const notes = (h: DeliveryHarness): string[] =>
  h
    .entries()
    .filter((e) => e.kind === 'note')
    .map((e) => e.text);

// A manager busy in a turn of its own, so nothing is delivered.
const busy = (): DeliveryHarness => {
  const h = deliveryHarness();
  h.manager.state = 'running';
  return h;
};

test('a waking entry queued 10 minutes goes to the phone, and the manager is told', () => {
  const h = busy();
  h.add({ id: 'e1', text: 'blocked on review' });
  h.add({ id: 'd1', kind: 'note', waking: false });
  h.advance(9 * minute);
  expect(h.states()['e1']).toBe('queued');
  h.advance(minute);
  expect(h.states()).toMatchObject({ e1: 'escalated', d1: 'queued' });
  expect(escalations(h)).toEqual([{ reason: 'stuck', entryId: 'e1', target: 'm' }]);
  expect(h.pushes).toEqual([{ session: 'c', type: 'notify', summary: 'blocked on review' }]);
  expect(notes(h)).toContain('done entry e1 escalated to operator at 10:10 (stuck)');
});

test('an entry whose wake failed 3 times goes to the phone', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.turn({ error: true });
  h.advance(2 * minute);
  h.turn({ error: true });
  h.advance(2 * minute);
  h.turn({ error: true });
  expect(h.entries()).toMatchObject([{ state: 'queued', failures: 3 }]);
  h.advance(30_000);
  expect(h.states()['e1']).toBe('escalated');
});

test('a paced wake in flight for 15 minutes goes to the phone; a ride never does', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.append('m', 'turn.started', { provenance: ['wake'] });
  h.manager.state = 'running';
  h.advance(14 * minute);
  expect(h.states()['e1']).toBe('in_flight');
  h.advance(minute);
  expect(h.states()['e1']).toBe('escalated');
  const ride = deliveryHarness();
  ride.add({ id: 'r1' });
  expect(ride.delivery.rideAlong('m')).not.toBeNull();
  ride.manager.state = 'running';
  ride.advance(60 * minute);
  expect(ride.states()['r1']).toBe('in_flight');
});

test('a paused manager’s entries are never stuck; an ask gets its last call, unless riding', () => {
  const h = busy();
  h.sessions.create({ ...h.sessions.get('m'), session: 'm2', title: 'm2' });
  h.sessions.create({ ...h.sessions.get('m'), session: 'm3', title: 'm3' });
  h.db.prepare('UPDATE sessions SET breaker = ?').run('2026-12-04T10:00Z');
  const timeoutAt = new Date(h.now() + 60 * minute).toISOString();
  h.append('c', 'ask', { askId: 'a1', question: 'ship it?', timeoutAt });
  h.add({ id: 'q1', kind: 'ask', askId: 'a1', text: 'ship it?' });
  h.add({ id: 'q1', manager: 'm2', kind: 'ask', askId: 'a1', text: 'ship it?' });
  h.add({ id: 'q1', manager: 'm3', kind: 'ask', askId: 'a1', text: 'ship it?' });
  expect(h.delivery.rideAlong('m3')).not.toBeNull();
  h.add({ id: 'e1' });
  h.advance(54 * minute);
  expect(h.states()).toMatchObject({ q1: 'queued', e1: 'queued' });
  h.advance(minute);
  expect(h.states()).toMatchObject({ q1: 'escalated', e1: 'queued' });
  const copies = ['m2', 'm3'].map((m) => h.inbox.find(m, 'q1')?.state);
  expect(copies).toEqual(['escalated', 'in_flight']);
  expect(escalations(h)).toHaveLength(2);
  expect(h.pushes.filter((p) => p.type === 'ask')).toHaveLength(1);
});

test('time held by a rate limit does not count, and a long hold pushes once', () => {
  const h = deliveryHarness();
  const resetsAt = new Date(h.now() + 40 * minute).toISOString();
  h.add({ id: 'e1' });
  h.append('c', 'rate_limit', { windows: [{ name: '5h', utilisation: 1, resetsAt }] });
  h.advance(11 * minute);
  expect(escalations(h, 'm')).toEqual([{ reason: 'rate_limited', target: 'm' }]);
  expect(h.pushes).toEqual([
    { session: 'm', type: 'notify', summary: '"m" is held by a usage limit; 1 waiting for it' },
  ]);
  h.advance(25 * minute);
  h.append('c', 'rate_limit', { windows: [{ name: '5h', utilisation: 0.5, resetsAt }] });
  h.manager.state = 'running';
  h.advance(9 * minute);
  expect(h.states()['e1']).toBe('queued');
  expect(h.pushes).toHaveLength(1);
  h.advance(minute);
  expect(h.states()['e1']).toBe('escalated');
});

test('escalations within a minute of a push fold into one follow-up', () => {
  const h = busy();
  h.add({ id: 'e1', text: 'one' });
  h.add({ id: 'e2', kind: 'write.dropped', text: 'two' });
  h.add({ id: 'e3', kind: 'ask', askId: 'a1', text: 'three?' });
  h.advance(10 * minute);
  expect(h.pushes.map((p) => p.summary)).toEqual(['one']);
  h.advance(minute);
  expect(h.pushes.at(-1)).toEqual({
    session: 'c',
    type: 'ask',
    summary: '2 more for you: two; three?',
  });
});

test('with the chain gate closed nothing escalates', () => {
  const h = deliveryHarness(false);
  h.manager.state = 'running';
  h.add({ id: 'e1' });
  h.advance(60 * minute);
  expect(h.pushes).toEqual([]);
});
