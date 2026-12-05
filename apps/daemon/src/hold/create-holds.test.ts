import { expect, test, vi } from 'vitest';

import { holdRig } from '../../test/hold-rig.ts';
import { createRoutingMarks } from '../routing/create-routing-marks.ts';
import { createHoldStore } from './create-hold-store.ts';
import { createHolds } from './create-holds.ts';

// The operator hold (ADR 0042 § 5) over the real stores: what starts it, what ends it, what it
// refuses, the notes its end owes, and what drops it. Tree: fm > g > c, c2; f is flat.

const { minute } = holdRig;
const active = 'operator_active';
const ended = 'operator hold ended: the operator is done with it; you may act on it again';
const released = 'operator hold ended: released by operator; you may act on it again';

test("a send's hold lapses 2 minutes after the turn that took the operator's write ends", () => {
  const r = holdRig.create();
  r.emit('c', 'turn.started', { provenance: ['manager:g'] });
  r.send('c', 'leave the tests alone');
  r.emit('c', 'turn.ended', {});
  r.turn('c', ['self']);
  r.advance(10 * minute);
  expect(r.holds.kind('c')).toBe('send');
  r.turn('c', ['operator']);
  r.advance(minute);
  r.turn('c', []);
  r.advance(minute - 1);
  expect([r.holds.held('c'), r.refused('g', 'c')]).toEqual([true, expect.stringContaining(active)]);
  r.advance(1);
  expect([r.holds.held('c'), r.refused('g', 'c')]).toEqual([false, null]);
  expect(r.ended).toEqual([
    {
      session: 'c',
      notes: [
        {
          manager: 'g',
          kind: 'note',
          waking: true,
          text: ended,
          operator: 'leave the tests alone',
        },
      ],
    },
  ]);
});

test('a later send restarts the clock; a process that exits ends the turn', () => {
  const r = holdRig.create();
  r.send('c', 'one');
  r.turn('c', ['operator']);
  r.advance(minute);
  r.send('c', 'two');
  r.advance(5 * minute);
  r.emit('c', 'session.state', { state: 'idle' });
  expect(r.holds.held('c')).toBe(true);
  r.emit('c', 'session.state', { state: 'ended' });
  r.advance(2 * minute);
  expect(r.ended.map((e) => e.notes)).toEqual([[]]);
});

test('a write no turn takes (a slash command, a folded write) lapses from the settle window', () => {
  const r = holdRig.create();
  r.send('c', '/model');
  r.advance(35_000);
  r.advance(2 * minute - 1);
  expect(r.holds.held('c')).toBe(true);
  r.advance(1);
  expect(r.holds.held('c')).toBe(false);
});

test('a write a nudge sequence holds waits for its batch, however long the sequence runs', () => {
  const r = holdRig.create();
  r.send('c', 'after you compact', true);
  r.turn('c', ['self']);
  r.advance(10 * minute);
  r.turn('c', ['self']);
  expect(r.holds.held('c')).toBe(true);
  r.turn('c', ['operator']);
  r.advance(2 * minute);
  expect(r.ended.map((e) => e.session)).toEqual(['c']);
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
      ['g', released, undefined],
      ['fm', released, undefined],
    ],
  ]);
});

test('an interrupt soon after routing comes on still owes the manager whose turn it stopped', () => {
  const r = holdRig.create();
  r.switched(false);
  r.emit('c', 'turn.started', { provenance: ['manager:g'] });
  r.switched(true);
  r.holds.interrupted('c');
  r.holds.release('c');
  expect(r.ended.map((e) => e.notes.map((n) => n.manager))).toEqual([['g']]);
});

test("the operator's send to its manager ends an interrupt's hold with that message", () => {
  const r = holdRig.create();
  r.emit('c', 'turn.started', {});
  r.holds.interrupted('c');
  r.holds.interrupted('c2');
  r.refused('g', 'c');
  r.send('g', 'stop c for now');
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
  r.send('c', 'try it my way');
  r.turn('c', ['operator']);
  r.advance(2 * minute);
  expect(r.ended.map((e) => e.notes.map((n) => [n.manager, n.operator]))).toEqual([
    [['g', 'try it my way']],
  ]);
});

test('no hold on a flat, unknown or archived session, with the gate closed, or routing off', () => {
  const r = holdRig.create();
  r.send('f', 'hi');
  r.send('nobody', 'hi');
  r.sessions.setArchived('c2', true);
  r.send('c2', 'hi');
  r.switched(false);
  r.send('c', 'hi');
  r.holds.interrupted('c');
  const closed = holdRig.create(false);
  closed.send('c', 'hi');
  closed.holds.interrupted('c');
  closed.emit('c', 'turn.started', {});
  r.switched(true);
  const held = ['f', 'nobody', 'c2', 'c'].map((s) => r.holds.held(s));
  expect([...held, closed.holds.held('c'), closed.refused('g', 'c')]).toEqual([
    false,
    false,
    false,
    false,
    false,
    null,
  ]);
});

test('routing off drops every hold, owing nothing; none comes back when it is on again', () => {
  const r = holdRig.create();
  r.send('c', 'hi');
  r.emit('c2', 'turn.started', {});
  r.holds.interrupted('c2');
  r.refused('g', 'c');
  r.switched(false);
  r.switched(true);
  r.advance(5 * 60 * minute);
  expect([r.holds.held('c'), r.holds.held('c2'), r.ended, r.pushes]).toEqual([
    false,
    false,
    [],
    [],
  ]);
});

test('a restart with routing off drops the holds', () => {
  const base = holdRig.stores();
  const before = holdRig.create(true, base);
  before.send('c', 'hi');
  before.holds.stop();
  const after = holdRig.create(true, base, before.c.t, false);
  after.routing.on = true;
  expect(after.holds.held('c')).toBe(false);
});

test('a tree change drops the holds that no longer stand; a down ancestor keeps them', () => {
  const r = holdRig.create();
  r.send('c', 'hi');
  r.send('c2', 'hi');
  r.refused('g', 'c');
  r.db.prepare('UPDATE sessions SET down = 1 WHERE session = ?').run('g');
  r.sessions.setArchived('fm', true);
  r.sessions.clearParent('c');
  r.holds.sweep();
  expect(r.db.prepare('SELECT session FROM operator_holds').all()).toEqual([{ session: 'c2' }]);
  r.turn('c2', ['operator']);
  r.advance(2 * minute);
  expect([r.holds.held('c2'), r.ended]).toEqual([false, [{ session: 'c2', notes: [] }]]);
});

test('a hold lapsing after its session left the tree notes nobody', () => {
  const r = holdRig.create();
  r.send('c', 'hi');
  r.refused('g', 'c');
  r.turn('c', ['operator']);
  r.sessions.clearParent('c');
  r.advance(2 * minute);
  expect([r.ended, r.holds.held('c')]).toEqual([[], false]);
});

test("a plain manager is told to try again: it has no inbox for the hold's note", () => {
  const r = holdRig.create();
  r.send('c', 'hi');
  r.db.prepare("UPDATE sessions SET manager = 1 WHERE session = 'f'").run();
  expect(r.refused('f', 'c')).toContain('try again once they are done');
  for (const m of ['c', 'g2', 'fm', 'g']) r.refused(m, 'c');
  r.db.prepare('UPDATE sessions SET down = 1 WHERE session = ?').run('g');
  r.holds.release('c');
  expect(r.ended.map((e) => e.notes.map((n) => n.manager))).toEqual([['fm']]);
});

test('holds survive a restart: their clocks are armed again, once', () => {
  const base = holdRig.stores();
  const before = holdRig.create(true, base);
  before.emit('c2', 'turn.started', {});
  before.holds.interrupted('c2');
  before.advance(120 * minute);
  before.send('c', 'mid-turn');
  before.send('fm', 'lapsing');
  before.turn('fm', ['operator']);
  before.emit('g', 'turn.started', {});
  before.holds.interrupted('g');
  before.holds.stop();
  const after = holdRig.create(true, base, before.c.t);
  after.advance(2 * minute);
  expect([after.holds.held('c'), after.holds.held('fm'), after.ended.length]).toEqual([
    false,
    false,
    2,
  ]);
  after.advance(10 * 60 * minute);
  before.advance(10 * 60 * minute);
  expect([before.pushes, after.pushes].map((p) => p.map((x) => x.session))).toEqual([
    ['c2'],
    ['g'],
  ]);
  expect([before.ended, after.ended.length]).toEqual([[], 2]);
});

test("by default a hold keeps the daemon's own clock and timers", () => {
  vi.useFakeTimers();
  const { db, log, sessions } = holdRig.stores();
  const done: string[] = [];
  const holds = createHolds({
    store: createHoldStore(db),
    sessions,
    marks: createRoutingMarks(db),
    settings: { getRouting: () => true },
    ended: (session) => {
      done.push(session);
    },
  });
  holds.connect({ push: () => Promise.resolve(), chainGate: true });
  holds.sent('c', 'hi', log.append('c', { type: 'msg.user', payload: { text: 'hi' } }).seq, false);
  holds.observe(log.append('c', { type: 'turn.started', payload: {} }));
  holds.observe(log.append('c', { type: 'turn.ended', payload: {} }));
  vi.advanceTimersByTime(2 * minute);
  vi.useRealTimers();
  expect(done).toEqual(['c']);
});

test("delivery's pass: a send's hold lets only § 13 relays through, an interrupt's nothing", () => {
  const r = holdRig.create();
  const relayed = { id: 'e1', child: 'c', waking: true } as never;
  const other = { id: 'e2', child: 'f', waking: true } as never;
  expect(r.holds.pass('fm', [relayed, other])).toEqual({
    held: false,
    all: [relayed, other],
    relays: [],
  });
  r.db.prepare('INSERT INTO routing_marks (session, relayed_by) VALUES (?, ?)').run('g', 'fm');
  r.send('fm', 'ask g how it is going');
  expect(r.holds.pass('fm', [relayed, other])).toEqual({
    held: true,
    all: [relayed],
    relays: [relayed],
  });
  r.emit('fm', 'turn.started', {});
  r.holds.interrupted('fm');
  expect(r.holds.pass('fm', [relayed])).toEqual({ held: true, all: [], relays: [] });
});
