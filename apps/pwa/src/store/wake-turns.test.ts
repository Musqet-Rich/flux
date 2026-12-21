import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { logFold } from './log-fold.ts';
import { wakeTurns } from './wake-turns.ts';

// Where each wake turn's span starts and ends in the log (ADR 0042 § 7), in the orders a box may
// log a wake's rows, and every way the operator ends one.

const ev = (seq: number, type: string, payload: unknown): FluxEvent => ({
  seq,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload,
});
const wake = (seq: number, n: number): FluxEvent =>
  ev(seq, 'wake', { entries: Array.from({ length: n }, (_, i) => `e${i}`), superseded: [] });
const user = (seq: number): FluxEvent => ev(seq, 'msg.user', { text: 'text' });
const state = (seq: number, to: string): FluxEvent => ev(seq, 'session.state', { state: to });
const turn = (seq: number, provenance: string[], writes: number[] = []): FluxEvent =>
  ev(seq, 'turn.started', { provenance, writes });

const subagentMessage = (seq: number): FluxEvent => ({ ...user(seq), parent: 'task-1' });

const spans = (events: FluxEvent[]): unknown[] => logFold.run(events, wakeTurns.fold).turns;

test('a wake turn runs from its wake row past the idle, counting the rows it consumed', () => {
  const log = [
    wake(1, 2),
    wake(2, 1),
    user(3),
    state(4, 'running'),
    turn(5, ['wake'], [3]),
    ev(6, 'notify', { level: 'done', summary: 'ok' }),
    subagentMessage(7),
    state(8, 'idle'),
  ];
  expect(spans(log)).toEqual([
    { seq: 5, from: 1, until: 9, entries: 3, writes: [3], notified: true },
  ]);
});

// ADR 0063 § 4: a `report` replaces the notify, so it marks the span the same way.
test('a report marks its wake turn as notified', () => {
  const report = { kind: 'done', status: 'merged', needs: 'none', next: '' };
  const log = [wake(1, 1), state(2, 'running'), turn(3, ['wake']), ev(4, 'report', report)];
  expect(spans(log)).toEqual([
    { seq: 3, from: 1, until: null, entries: 1, writes: [], notified: true },
  ]);
});

test('a span never reaches back over the previous turn, nor to a message no turn took', () => {
  const log = [
    state(1, 'running'),
    turn(2, ['operator']),
    user(3),
    state(4, 'idle'),
    user(5),
    state(6, 'ended'),
    wake(7, 1),
    state(8, 'running'),
    turn(9, ['wake', 'self'], [3]),
  ];
  expect(spans(log)).toEqual([
    { seq: 9, from: 7, until: null, entries: 1, writes: [3], notified: false },
  ]);
});

test('an answer to an ask ends the span', () => {
  const log = [
    user(1),
    turn(2, ['wake'], [1]),
    ev(3, 'ask.answered', { askId: 'a', answer: 'yes', by: 'device' }),
  ];
  expect(spans(log)).toEqual([
    { seq: 2, from: 1, until: 3, entries: null, writes: [1], notified: false },
  ]);
});

test("a manager's answer ends the span", () => {
  const log = [
    turn(1, ['wake']),
    ev(2, 'manager.answered', { actor: 'm1', target: 's1', askId: 'a', detail: 'yes' }),
  ];
  expect(spans(log)).toEqual([
    { seq: 1, from: 1, until: 2, entries: null, writes: [], notified: false },
  ]);
});

test('a restored span keeps the notify logged after its cut, so its replies show', () => {
  const log = [
    turn(1, ['wake']),
    user(2),
    ev(3, 'msg.assistant', { text: 'working' }),
    ev(4, 'notify', { level: 'done', summary: 'ok' }),
    ev(5, 'msg.assistant', { text: 'done' }),
    state(6, 'idle'),
    turn(7, ['wake'], [2]),
  ];
  expect(spans(log)).toEqual([
    { seq: 1, from: 1, until: 7, entries: null, writes: [2], notified: true },
    { seq: 7, from: 7, until: null, entries: null, writes: [2], notified: false },
  ]);
});

test("a wake row counts for the turn that takes a write after it, past an operator's message", () => {
  const log = [
    turn(1, ['operator']),
    wake(2, 2),
    user(3),
    user(4),
    state(5, 'idle'),
    turn(6, ['wake'], [4]),
  ];
  expect(spans(log)).toEqual([
    { seq: 6, from: 6, until: null, entries: 2, writes: [4], notified: false },
  ]);
});

test("a wake's text logged mid-turn restores the span it cut, and counts its wake row", () => {
  const log = [
    wake(1, 1),
    turn(2, ['wake']),
    wake(3, 2),
    user(4),
    state(5, 'idle'),
    turn(6, ['wake'], [4]),
  ];
  expect(spans(log)).toEqual([
    { seq: 2, from: 1, until: 6, entries: 1, writes: [4], notified: false },
    { seq: 6, from: 6, until: null, entries: 2, writes: [4], notified: false },
  ]);
});

test("the operator's message stays a cut, and their turn is never a wake's", () => {
  const log = [turn(1, ['wake']), user(2), state(3, 'idle'), turn(4, ['operator', 'wake'], [2])];
  expect(spans(log)).toEqual([
    { seq: 1, from: 1, until: 2, entries: null, writes: [], notified: false },
  ]);
});
