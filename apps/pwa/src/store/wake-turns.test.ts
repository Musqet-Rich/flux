import type { FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { logFold } from './log-fold.ts';
import { wakeTurns } from './wake-turns.ts';

// Where each wake turn's span starts and ends in the log (ADR 0042 § 7), in the orders a box
// may log a wake's rows.

const ev = (seq: number, type: string, payload: unknown, parent?: string): FluxEvent => ({
  seq,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload,
  ...(parent === undefined ? {} : { parent }),
});
const wake = (seq: number, n: number): FluxEvent =>
  ev(seq, 'wake', { entries: Array.from({ length: n }, (_, i) => `e${i}`), superseded: [] });
const state = (seq: number, to: string): FluxEvent => ev(seq, 'session.state', { state: to });

const spans = (events: FluxEvent[]): unknown[] => logFold.run(events, wakeTurns.fold).turns;

test('the wake rows before a turn are counted together; the span runs past the idle', () => {
  const log = [
    wake(1, 2),
    wake(2, 1),
    ev(3, 'msg.user', { text: 'wake text' }),
    state(4, 'running'),
    ev(5, 'turn.started', { provenance: ['wake'], writes: [3] }),
    state(6, 'idle'),
  ];
  expect(spans(log)).toEqual([{ seq: 5, from: 1, until: 7, entries: 3 }]);
});

test('a span opens at the earliest write it took when that came before its wake row', () => {
  const log = [
    ev(1, 'msg.user', { text: 'wake text' }),
    wake(2, 1),
    state(3, 'running'),
    ev(4, 'turn.started', { provenance: ['wake'], writes: [1] }),
  ];
  expect(spans(log)).toEqual([{ seq: 4, from: 1, until: null, entries: 1 }]);
});

test('a wake inside a running turn opens nothing; a message at idle does; a subagent row moves nothing', () => {
  const log = [
    state(1, 'running'),
    ev(2, 'turn.started', { provenance: ['operator'] }),
    wake(3, 1),
    state(4, 'idle'),
    ev(5, 'msg.user', { text: 'wake text' }),
    state(6, 'running'),
    ev(7, 'turn.started', { provenance: ['wake'] }),
    ev(8, 'msg.user', { text: 'sub prompt' }, 'task-1'),
    ev(9, 'turn.started', { provenance: [] }),
  ];
  expect(spans(log)).toEqual([{ seq: 7, from: 5, until: 9, entries: null }]);
});
