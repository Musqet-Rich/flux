import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';

// § 10's escalation (ADR 0042): stuck waking entries go to the phone, each with a note to the
// manager. Rate limits and pushes: escalation-holds.test.ts.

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

// `n` sweeps, 30 seconds apart.
const sweeps = (h: DeliveryHarness, n: number): void => {
  for (let i = 0; i < n; i += 1) h.advance(30_000);
};

test('a waking entry queued 10 minutes goes to the phone once, and the manager is told', () => {
  const h = busy();
  h.add({ id: 'e1', text: 'blocked on review' });
  h.add({ id: 'd1', kind: 'note', waking: false });
  h.advance(9 * minute);
  expect(h.states()['e1']).toBe('queued');
  h.advance(minute);
  expect(h.states()).toMatchObject({ e1: 'escalated', d1: 'queued' });
  expect(escalations(h)).toEqual([{ reason: 'stuck', entryId: 'e1', target: 'm' }]);
  expect(notes(h)).toContain('done entry e1 escalated to operator at 10:10 (stuck)');
  sweeps(h, 100);
  expect(h.pushes).toEqual([{ session: 'c', type: 'notify', summary: 'blocked on review' }]);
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

test('a context-high entry whose wake failed 3 times is dropped and re-armed, never pushed', () => {
  const h = deliveryHarness();
  h.sessions.setContext('c', { ...h.sessions.context('c'), notified: 'red' });
  h.add({ id: 'n1', kind: 'context-high', waking: true });
  h.advance(5000);
  h.turn({ error: true });
  h.advance(2 * minute);
  h.turn({ error: true });
  h.advance(2 * minute);
  h.turn({ error: true });
  expect(h.entries()).toMatchObject([{ state: 'queued', failures: 3 }]);
  h.advance(30_000);
  expect(h.states()['n1']).toBe('dropped');
  expect(h.sessions.context('c').notified).toBe('high');
  expect([escalations(h), h.pushes]).toEqual([[], []]);
  // No further wake for it.
  const sent = h.sent.length;
  h.advance(30 * minute);
  expect(h.sent).toHaveLength(sent);
});

test('a paced wake in flight 15 minutes goes, and stays escalated when its turn ends', () => {
  const h = deliveryHarness();
  h.add({ id: 'e1' });
  h.advance(5000);
  h.append('m', 'turn.started', { provenance: ['wake'] });
  h.manager.state = 'running';
  h.advance(14 * minute);
  expect(h.states()['e1']).toBe('in_flight');
  h.advance(minute);
  h.append('m', 'turn.ended', {});
  h.append('m', 'session.state', { state: 'idle' });
  expect(h.states()['e1']).toBe('escalated');
});

test('a ride is never stuck; an in-flight entry whose wake row is unreadable still is', () => {
  const ride = deliveryHarness();
  ride.add({ id: 'r1' });
  expect(ride.delivery.rideAlong('m')).not.toBeNull();
  ride.manager.state = 'running';
  ride.advance(60 * minute);
  expect(ride.states()['r1']).toBe('in_flight');
  const lost = deliveryHarness();
  lost.add({ id: 'e1' });
  lost.advance(5000);
  lost.manager.state = 'running';
  lost.db.prepare('UPDATE inbox SET wake_seq = 999').run();
  lost.advance(15 * minute);
  expect(lost.states()['e1']).toBe('escalated');
});

test('a paused manager’s entries are never stuck', () => {
  const h = busy();
  h.db.prepare('UPDATE sessions SET breaker = ?').run('2026-12-04T10:00Z');
  h.add({ id: 'e1' });
  h.advance(60 * minute);
  expect([h.states()['e1'], escalations(h)]).toEqual(['queued', []]);
});

test('a breaker reset starts the clocks again, so the backlog does not all go at once', () => {
  const h = busy();
  h.db.prepare('UPDATE sessions SET breaker = ?').run('2026-12-04T10:00Z');
  h.add({ id: 'e1' });
  h.advance(40 * minute);
  h.delivery.operatorWrote('m');
  h.manager.state = 'running';
  h.advance(9 * minute);
  expect(h.states()['e1']).toBe('queued');
  h.advance(minute);
  expect(h.states()['e1']).toBe('escalated');
});

test('with no push sink, stuck entries still leave the inbox', () => {
  const h = busy();
  const target = {
    send: () => Promise.resolve(1),
    state: () => 'running',
    unconsumed: () => false,
    inFlight: () => ({ turn: [], queued: [] }),
  };
  h.delivery.connect({ emit: () => {}, supervisor: () => target as never, chainGate: true });
  h.add({ id: 'e1' });
  h.advance(10 * minute);
  expect(h.states()).toMatchObject({ e1: 'escalated' });
  expect(h.pushes).toEqual([]);
});

test('with the chain gate closed nothing escalates and no note is left', () => {
  const h = deliveryHarness(false);
  h.manager.state = 'running';
  h.add({ id: 'e1' });
  h.advance(60 * minute);
  expect([h.pushes, escalations(h), notes(h)]).toEqual([[], [], []]);
});
