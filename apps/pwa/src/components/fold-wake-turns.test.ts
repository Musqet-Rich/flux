import type { EventPayloads, EventType, FluxEvent } from '@flux/protocol';
import { beforeEach, expect, test } from 'vitest';

import { logFold } from '../store/log-fold.ts';
import { wakeTurns } from '../store/wake-turns.ts';
import type { TimelineEntry } from './fold-tool-runs.ts';
import type { WakeFold } from './fold-wake-turns.ts';
import { foldWakeTurns } from './fold-wake-turns.ts';

// A manager's wake turns behind one "Woke for N" row (ADR 0042 § 7, Rendering), read from a whole
// log the way the screen does: the turns from every event, the rows without `turn.started`.

let seq = 0;
beforeEach(() => {
  seq = 0;
});
const ev = <T extends EventType>(type: T, payload: EventPayloads[T]): FluxEvent => ({
  seq: (seq += 1),
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload,
});
const wake = (n: number): FluxEvent =>
  ev('wake', { entries: Array.from({ length: n }, (_, i) => `e${i}`), superseded: [] });
const user = (text: string): FluxEvent => ev('msg.user', { text });
const state = (to: 'running' | 'idle'): FluxEvent => ev('session.state', { state: to });
const turn = (...provenance: string[]): FluxEvent => ev('turn.started', { provenance });
const say = (text: string): FluxEvent => ev('msg.assistant', { text });
const notify = (): FluxEvent => ev('notify', { level: 'blocked', summary: 'which way?' });
const tools = (): FluxEvent[] => [
  ev('tool.start', { toolId: 't', name: 'Bash', input: {}, summary: 'Bash: ls' }),
  ev('tool.end', { toolId: 't', ok: true, summary: 'Bash ok' }),
  ev('tool.start', { toolId: 'u', name: 'Bash', input: {}, summary: 'Bash: ls' }),
  ev('tool.end', { toolId: 'u', ok: true, summary: 'Bash ok' }),
];

const label = (entry: TimelineEntry): string =>
  entry.kind === 'row' ? `${entry.seq}:${entry.row.type}` : `${entry.seq}:fold`;
const show = (entry: TimelineEntry | WakeFold): string =>
  entry.kind === 'wake'
    ? `${entry.text} [${entry.entries.map((inner) => label(inner)).join(' ')}]`
    : label(entry);

const shape = (log: FluxEvent[]): string[] => {
  const { turns } = logFold.run(log, wakeTurns.fold);
  const rows = log.filter((event) => event.type !== 'turn.started');
  return foldWakeTurns(rows, turns).map((entry) => show(entry));
};

// The usual wake: the audit row, the wake text, the turn's work, and back to idle.
const wakeTurn = (n: number, work: () => FluxEvent[]): FluxEvent[] => [
  wake(n),
  user('[flux wake] 3 entries'),
  state('running'),
  turn('wake'),
  ...work(),
  state('idle'),
];

test("a wake turn's rows, its tool runs folded inside, sit behind one row", () => {
  const log = [say('hello'), ...wakeTurn(3, () => [...tools(), say('noted')]), say('later')];
  expect(shape(log)).toEqual([
    '1:msg.assistant',
    'Woke for 3 reports [2:wake 3:msg.user 4:session.state 9:fold 10:msg.assistant 11:session.state]',
    '12:msg.assistant',
  ]);
});

test('its notify stays out, and so does its last reply', () => {
  const log = wakeTurn(1, () => [say('looking'), ...tools(), say('C2 needs you'), notify()]);
  expect(shape(log)).toEqual([
    'Woke for 1 report [1:wake 2:msg.user 3:session.state 5:msg.assistant 9:fold 12:session.state]',
    '10:msg.assistant',
    '11:notify',
  ]);
});

test("from the operator's first message the turn lies flat", () => {
  const log = wakeTurn(2, () => [say('working'), user('stop that'), say('ok')]);
  expect(shape(log)).toEqual([
    'Woke for 2 reports [1:wake 2:msg.user 3:session.state 5:msg.assistant]',
    '6:msg.user',
    '7:msg.assistant',
    '8:session.state',
  ]);
});

test("an operator's turn with a wake riding along is theirs; a manager's or none is not folded", () => {
  const log = [
    wake(2),
    user('status?'),
    state('running'),
    turn('operator', 'wake'),
    say('all fine'),
    state('idle'),
    user('from above'),
    state('running'),
    turn('manager:m1'),
    say('done'),
  ];
  expect(shape(log)).toEqual(
    log
      .filter((e) => e.type !== 'turn.started')
      .map((e) => label({ kind: 'row', seq: e.seq, row: e })),
  );
});

test('a wake turn with no audit row says only that it woke', () => {
  const log = [user('[flux wake] 1 entries'), state('running'), turn('self', 'wake'), say('hm')];
  expect(shape(log)).toEqual(['Woke [1:msg.user 2:session.state 4:msg.assistant]']);
});

test('a turn the window cut keeps what is left; one with every row outside has no row', () => {
  const log = wakeTurn(1, () => [say('a'), notify()]);
  const { turns } = logFold.run(log, wakeTurns.fold);
  const rows = log.filter((event) => event.type !== 'turn.started');
  const tail = rows.slice(3);
  expect(foldWakeTurns(tail, turns).map((entry) => show(entry))).toEqual([
    'Woke for 1 report [7:session.state]',
    '5:msg.assistant',
    '6:notify',
  ]);
  expect(foldWakeTurns(rows.slice(3, 5), turns).map((e) => show(e))).toEqual([
    '5:msg.assistant',
    '6:notify',
  ]);
});
