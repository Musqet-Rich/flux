import { expect, test } from 'vitest';

import type { DeliveryHarness } from '../../test/delivery-harness.ts';
import { deliveryHarness } from '../../test/delivery-harness.ts';

// § 10's escalation (ADR 0042, ADR 0063 § 8): a waking entry not taken for 30 minutes leaves the
// inbox with a note to the manager, up to the manager's own manager, or to the phone from a
// top-level one. Rate limits and pushes: escalation-holds.test.ts.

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

// A manager that cannot be woken, though it logged no turn of its own, so nothing is delivered.
const busy = (): DeliveryHarness => {
  const h = deliveryHarness();
  h.manager.state = 'running';
  return h;
};

// `n` sweeps, 30 seconds apart.
const sweeps = (h: DeliveryHarness, n: number): void => {
  for (let i = 0; i < n; i += 1) h.advance(30_000);
};

test("a top-level manager's wake not taken for 30 minutes goes to the phone once, and it is told", () => {
  const h = busy();
  h.add({ id: 'e1', text: 'blocked on review' });
  h.add({ id: 'd1', kind: 'note', waking: false });
  h.advance(29 * minute);
  expect(h.states()['e1']).toBe('queued');
  h.advance(minute);
  expect(h.states()).toMatchObject({ e1: 'escalated', d1: 'queued' });
  expect(escalations(h)).toEqual([{ reason: 'stuck', entryId: 'e1', target: 'm' }]);
  expect(notes(h)).toContain('done entry e1 escalated to operator at 10:30 (stuck)');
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

// A managed manager `m` under the top manager `top`, busy in a turn of its own.
const managed = (): DeliveryHarness => {
  const h = busy();
  h.sessions.create({ ...h.sessions.get('m'), session: 'top', title: 'Top' });
  h.sessions.setParent('m', 'top');
  return h;
};

test("a managed manager's wake not taken goes up to its manager, and nothing is pushed", () => {
  const h = managed();
  h.add({ id: 'e1', text: 'blocked on review' });
  h.advance(30 * minute);
  sweeps(h, 10);
  expect(h.states()['e1']).toBe('dropped');
  expect(h.inbox.entries('top', ['queued', 'in_flight'])).toMatchObject([
    {
      child: 'm',
      kind: 'stuck',
      waking: true,
      text: 'a wake it has not taken: done from "Builder": blocked on review',
    },
  ]);
  expect(notes(h)).toContain('done entry e1 escalated to "Top" at 10:30 (stuck)');
  expect([escalations(h), h.pushes]).toEqual([[], []]);
});

test("two children's wakes gone up stay two entries, beside the manager's own report", () => {
  const h = managed();
  h.add({ id: 'e1', text: 'builder one blocked' });
  h.add({ id: 'e2', child: 'c2', text: 'builder two blocked' });
  h.advance(20 * minute);
  h.add({ id: 'own', manager: 'top', child: 'm', kind: 'blocked', text: 'mine' });
  h.advance(10 * minute);
  sweeps(h, 10);
  const top = h.inbox.entries('top', ['queued', 'in_flight']).map((e) => [e.kind, e.text]);
  expect(top).toEqual([
    ['blocked', 'mine'],
    ['stuck', 'a wake it has not taken: done from "Builder": builder one blocked'],
    ['stuck', 'a wake it has not taken: done from "c2": builder two blocked'],
  ]);
});

test('a stuck entry goes up with every need it carries', () => {
  const h = managed();
  const text = `${'a'.repeat(600)} | question (needs: you): B?`;
  h.add({ id: 'e1', kind: 'blocked', text });
  h.advance(30 * minute);
  sweeps(h, 10);
  expect(h.inbox.entries('top', ['queued', 'in_flight']).map((e) => e.text)).toEqual([
    `a wake it has not taken: blocked from "Builder": ${text}`,
  ]);
});

// The manager starts a turn of its own, or ends it.
const state = (h: DeliveryHarness, now: 'running' | 'waiting_user' | 'idle'): void => {
  h.manager.state = now;
  h.append('m', 'session.state', { state: now });
};

test('time the manager spends in a turn does not count, and time idle after it does', () => {
  const h = deliveryHarness();
  h.add({ id: 'e0', kind: 'note', waking: false });
  state(h, 'running');
  h.add({ id: 'e1' });
  h.advance(90 * minute);
  expect(h.states()['e1']).toBe('queued');
  // Idle now, but the wake cannot be sent.
  h.manager.unconsumed = true;
  state(h, 'idle');
  h.advance(29 * minute);
  expect(h.states()['e1']).toBe('queued');
  h.advance(minute);
  expect(h.states()['e1']).toBe('escalated');
});

test('idle time before and between turns adds up', () => {
  const h = deliveryHarness();
  h.manager.unconsumed = true;
  h.add({ id: 'e1' });
  h.advance(20 * minute);
  state(h, 'running');
  h.advance(60 * minute);
  state(h, 'idle');
  h.advance(9 * minute);
  expect(h.states()['e1']).toBe('queued');
  h.advance(minute);
  expect(h.states()['e1']).toBe('escalated');
});

test('time a turn waits on the operator is time in that turn', () => {
  const h = deliveryHarness();
  state(h, 'running');
  h.add({ id: 'e1' });
  h.advance(10 * minute);
  state(h, 'waiting_user');
  h.advance(50 * minute);
  state(h, 'running');
  h.advance(10 * minute);
  expect(h.states()['e1']).toBe('queued');
  h.manager.unconsumed = true;
  state(h, 'idle');
  h.advance(29 * minute);
  expect(h.states()['e1']).toBe('queued');
  h.advance(minute);
  expect(h.states()['e1']).toBe('escalated');
});

test('a turn before a daemon restart still does not count after it', () => {
  const before = deliveryHarness();
  state(before, 'running');
  before.add({ id: 'e1' });
  before.advance(60 * minute);
  const h = before.restart();
  h.manager.unconsumed = true;
  // The start settles the session it found mid-turn.
  state(h, 'idle');
  h.advance(29 * minute);
  expect(h.states()['e1']).toBe('queued');
  h.advance(minute);
  expect(h.states()['e1']).toBe('escalated');
});

test('what has waited 30 minutes behind a single turn of 2 hours is stuck', () => {
  const h = deliveryHarness();
  state(h, 'running');
  h.advance(10 * minute);
  h.add({ id: 'early' });
  h.advance(100 * minute);
  h.add({ id: 'late' });
  h.advance(9 * minute);
  expect(h.states()).toEqual({ early: 'queued', late: 'queued' });
  h.advance(minute);
  expect(h.states()).toMatchObject({ early: 'escalated', late: 'queued' });
  h.advance(20 * minute);
  expect(h.states()['late']).toBe('escalated');
});

test('paused and stuck entries about one child never fold into each other or a report', () => {
  const h = busy();
  h.add({ id: 'p1', kind: 'paused', text: 'one' });
  h.add({ id: 'p2', kind: 'paused', text: 'two' });
  h.add({ id: 's1', kind: 'stuck', text: 'three' });
  h.add({ id: 'd1', text: 'four' });
  expect(h.states()).toEqual({ p1: 'queued', p2: 'queued', s1: 'queued', d1: 'queued' });
});

test('a wake taken runs no clock, a ride or a paced wake', () => {
  const ride = deliveryHarness();
  ride.add({ id: 'r1' });
  expect(ride.delivery.rideAlong('m')).not.toBeNull();
  ride.manager.state = 'running';
  ride.advance(60 * minute);
  expect(ride.states()['r1']).toBe('in_flight');
  const paced = deliveryHarness();
  paced.add({ id: 'e1' });
  paced.advance(5000);
  paced.append('m', 'turn.started', { provenance: ['wake'] });
  paced.manager.state = 'running';
  paced.advance(60 * minute);
  expect(paced.states()['e1']).toBe('in_flight');
});

test('a need the operator has been shown runs no clock', () => {
  const h = busy();
  h.add({ id: 'e1', kind: 'needs', operatorPushed: true });
  h.advance(60 * minute);
  expect([h.states(), escalations(h), h.pushes]).toEqual([{ e1: 'queued' }, [], []]);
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
  h.advance(29 * minute);
  expect(h.states()['e1']).toBe('queued');
  h.advance(minute);
  expect(h.states()['e1']).toBe('escalated');
});

test('after a breaker reset mid-turn the clocks start when that turn ends', () => {
  const h = deliveryHarness();
  h.db.prepare('UPDATE sessions SET breaker = ?').run('2026-12-04T10:00Z');
  h.add({ id: 'e1' });
  h.advance(40 * minute);
  state(h, 'running');
  h.advance(10 * minute);
  h.delivery.operatorWrote('m');
  h.advance(40 * minute);
  expect(h.states()['e1']).toBe('queued');
  h.manager.unconsumed = true;
  state(h, 'idle');
  h.advance(29 * minute);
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
  h.advance(30 * minute);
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
