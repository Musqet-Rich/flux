import { expect, test, vi } from 'vitest';

import { holdRig } from '../../test/hold-rig.ts';
import { createRoutingMarks } from '../routing/create-routing-marks.ts';
import { createHoldStore } from './create-hold-store.ts';
import { createHolds } from './create-holds.ts';

// The operator hold (ADR 0042 § 5) over the real stores: what starts it, what ends it, what it
// refuses, and the notes its end owes. Tree: fm > g > c, c2; f is flat.

const { minute } = holdRig;
const active = 'operator_active';

test("a send holds a captain until 2 minutes after the operator's turn there ends", () => {
  const r = holdRig.create();
  r.holds.sent('c', 'leave the tests alone');
  r.turn('c', ['self']);
  r.advance(10 * minute);
  expect(r.holds.kind('c')).toBe('send');
  r.turn('c', ['operator']);
  r.advance(minute);
  r.turn('c', []);
  r.advance(minute - 1);
  expect([r.holds.held('c'), r.refused('g', 'c')]).toEqual([true, expect.stringContaining(active)]);
  r.advance(1);
  expect(r.holds.held('c')).toBe(false);
  expect(r.refused('g', 'c')).toBeNull();
  expect(r.ended).toEqual([
    {
      session: 'c',
      notes: [
        {
          manager: 'g',
          kind: 'note',
          waking: true,
          text: 'operator hold ended: the operator is done with it; you may act on it again',
          operator: 'leave the tests alone',
        },
      ],
    },
  ]);
});

test('a later send restarts the clock; a process that exits ends the turn', () => {
  const r = holdRig.create();
  r.holds.sent('c', 'one');
  r.turn('c', ['operator']);
  r.advance(minute);
  r.holds.sent('c', 'two');
  r.advance(5 * minute);
  r.emit('c2', 'turn.ended', {});
  r.emit('c', 'session.state', { state: 'idle' });
  expect(r.holds.held('c')).toBe(true);
  r.emit('c', 'session.state', { state: 'ended' });
  r.advance(2 * minute);
  expect(r.ended.map((e) => e.notes)).toEqual([[]]);
});

test('an interrupt holds until released, owing the manager whose turn it stopped', () => {
  const r = holdRig.create();
  r.emit('c', 'turn.started', { provenance: ['operator', 'manager:g'] });
  r.holds.interrupted('c');
  r.emit('c', 'turn.ended', {});
  expect(r.refused('fm', 'c')).toContain(active);
  r.advance(120 * minute - 1);
  expect([r.holds.kind('c'), r.pushes]).toEqual(['interrupt', []]);
  r.advance(1);
  r.advance(120 * minute);
  expect(r.pushes).toEqual([
    {
      session: 'c',
      type: 'held',
      summary: 'C is still held after 2 hours; release it to let its managers back in',
    },
  ]);
  r.holds.release('c');
  r.holds.release('c');
  expect(r.ended.map((e) => e.notes.map((n) => [n.manager, n.text, n.operator]))).toEqual([
    [
      ['g', 'operator hold ended: released by operator; you may act on it again', undefined],
      ['fm', 'operator hold ended: released by operator; you may act on it again', undefined],
    ],
  ]);
});

test("the operator's send to its manager ends an interrupt's hold with that message", () => {
  const r = holdRig.create();
  r.emit('c', 'turn.started', {});
  r.holds.interrupted('c');
  r.holds.interrupted('c2');
  r.refused('g', 'c');
  r.holds.sent('g', 'stop c for now');
  expect([r.holds.held('c'), r.holds.kind('c2'), r.holds.kind('g')]).toEqual([false, null, 'send']);
  expect(r.ended.map((e) => [e.session, e.notes.map((n) => n.operator)])).toEqual([
    ['c', ['stop c for now']],
    ['c2', []],
  ]);
});

test("a send to the session makes an interrupt's hold a send's, owing the same managers", () => {
  const r = holdRig.create();
  r.emit('c', 'turn.started', { provenance: ['manager:g'] });
  r.holds.interrupted('c');
  r.holds.sent('c', 'try it my way');
  r.turn('c', ['operator']);
  r.advance(2 * minute);
  expect(r.ended.map((e) => e.notes.map((n) => [n.manager, n.operator]))).toEqual([
    [['g', 'try it my way']],
  ]);
});

test('no hold on a flat session, with the gate closed, or with routing off', () => {
  const r = holdRig.create();
  r.holds.sent('f', 'hi');
  r.holds.sent('nobody', 'hi');
  r.sessions.setArchived('c2', true);
  r.holds.sent('c2', 'hi');
  expect([r.holds.held('c2'), r.holds.held('nobody')]).toEqual([false, false]);
  r.routing.on = false;
  r.holds.sent('c', 'hi');
  r.holds.interrupted('c');
  r.emit('c', 'turn.started', {});
  const closed = holdRig.create(false);
  closed.holds.sent('c', 'hi');
  closed.holds.interrupted('c');
  closed.emit('c', 'turn.started', {});
  expect([r.holds.held('f'), r.holds.held('c'), closed.holds.held('c')]).toEqual([
    false,
    false,
    false,
  ]);
  expect([closed.refused('g', 'c'), closed.holds.gate.relays('g', [])]).toEqual([null, false]);
});

test('a hold is dropped, owing nothing, once the session leaves the tree or routing goes off', () => {
  const r = holdRig.create();
  r.holds.sent('c', 'hi');
  r.holds.sent('c2', 'hi');
  r.refused('g', 'c');
  r.sessions.clearParent('c');
  expect(r.holds.held('c')).toBe(false);
  r.turn('c2', ['operator']);
  r.emit('g', 'turn.started', {});
  r.holds.interrupted('g');
  r.routing.on = false;
  r.advance(120 * minute);
  expect([r.ended, r.pushes]).toEqual([[], []]);
});

test('a hold lapsing after its session left the tree notes nobody', () => {
  const r = holdRig.create();
  r.holds.sent('c', 'hi');
  r.refused('g', 'c');
  r.turn('c', ['operator']);
  r.sessions.clearParent('c');
  r.advance(2 * minute);
  expect([r.ended, r.holds.held('c')]).toEqual([[], false]);
});

test('only managers that still have an inbox get a note', () => {
  const r = holdRig.create();
  r.holds.sent('c', 'hi');
  for (const m of ['c', 'f', 'g2', 'fm', 'g']) r.refused(m, 'c');
  r.db.prepare('UPDATE sessions SET down = 1 WHERE session = ?').run('g');
  r.holds.release('c');
  expect(r.ended.map((e) => e.notes.map((n) => n.manager))).toEqual([['fm']]);
});

test("delivery's gate: an interrupt's hold shuts; a send's lets § 13 relays through", () => {
  const r = holdRig.create();
  const entry = { child: 'c' } as never;
  r.holds.sent('fm', 'ask g how it is going');
  expect(r.holds.gate.shut('fm', [entry])).toBe(true);
  r.db.prepare('INSERT INTO routing_marks (session, relayed_by) VALUES (?, ?)').run('g', 'fm');
  expect([r.holds.gate.shut('fm', [entry]), r.holds.gate.relays('fm', [entry])]).toEqual([
    false,
    true,
  ]);
  r.holds.interrupted('fm');
  expect([r.holds.gate.shut('fm', [entry]), r.holds.gate.shut('g', [entry])]).toEqual([
    true,
    false,
  ]);
});

test('holds survive a restart: their clocks are armed again', () => {
  const base = holdRig.stores();
  const before = holdRig.create(true, base);
  before.emit('c2', 'turn.started', {});
  before.holds.interrupted('c2');
  before.advance(120 * minute);
  before.holds.sent('c', 'mid-turn');
  before.holds.sent('fm', 'lapsing');
  before.turn('fm', ['operator']);
  before.emit('g', 'turn.started', {});
  before.holds.interrupted('g');
  const after = holdRig.create(true, base, before.c.t);
  after.advance(2 * minute);
  expect([after.holds.held('c'), after.holds.held('fm'), after.ended.length]).toEqual([
    false,
    false,
    2,
  ]);
  after.advance(120 * minute);
  before.advance(2 * minute);
  expect([before.pushes, after.pushes].map((p) => p.map((x) => x.session))).toEqual([
    ['c2'],
    ['g'],
  ]);
  expect(before.ended).toEqual([]);
});

test("by default a hold keeps the daemon's own clock and timers", () => {
  vi.useFakeTimers();
  const { db, log, sessions } = holdRig.stores();
  const ended: string[] = [];
  const holds = createHolds({
    store: createHoldStore(db),
    sessions,
    marks: createRoutingMarks(db),
    settings: { getRouting: () => true },
    ended: (session) => {
      ended.push(session);
    },
  });
  holds.connect({ push: () => Promise.resolve(), chainGate: true });
  holds.sent('c', 'hi');
  holds.observe(log.append('c', { type: 'turn.started', payload: {} }));
  holds.observe(log.append('c', { type: 'turn.ended', payload: {} }));
  vi.advanceTimersByTime(2 * minute);
  vi.useRealTimers();
  expect(ended).toEqual(['c']);
});
