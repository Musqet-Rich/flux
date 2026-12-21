import type { EventPayloads, EventType, FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { TimelineEntry } from './fold-tool-runs.ts';
import type { WakeFold, WakeTurn } from './fold-wake-turns.ts';
import { foldWakeTurns } from './fold-wake-turns.ts';

// A manager's wake turns behind one "Woke for N" row (ADR 0042 § 7, Rendering): which rows fold,
// which stay out, and what keeps a turn flat. The spans are given (store/wake-turns.test.ts
// covers finding them); rows are the chat's, so no `turn.started`.

const ev = <T extends EventType>(seq: number, type: T, payload: EventPayloads[T]): FluxEvent => ({
  seq,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload,
});
const wake = (seq: number): FluxEvent => ev(seq, 'wake', { entries: ['e1'], superseded: [] });
const user = (seq: number): FluxEvent => ev(seq, 'msg.user', { text: 'text' });
const state = (seq: number): FluxEvent => ev(seq, 'session.state', { state: 'idle' });
const say = (seq: number): FluxEvent => ev(seq, 'msg.assistant', { text: 'said' });
const notify = (seq: number): FluxEvent =>
  ev(seq, 'notify', { level: 'blocked', summary: 'which way?' });
const answered = (seq: number): FluxEvent =>
  ev(seq, 'ask.answered', { askId: 'a', answer: 'yes', by: 'device' });
const offered = (seq: number): FluxEvent =>
  ev(seq, 'file.offered', {
    attachment: { id: `f${seq}`, name: 'shot.png', mime: 'image/png', size: 1, image: true },
  });
const opened = (seq: number): FluxEvent =>
  ev(seq, 'open', {
    session: 'b1',
    title: 'Fix login',
    tier: 'builder',
    repo: '/r',
    branch: 'fix',
    harness: 'claude',
    by: 's1',
  });
const report = (seq: number): FluxEvent =>
  ev(seq, 'report', { kind: 'progress', status: 'opened b1', needs: 'none', next: 'wait' });
const start = (seq: number): FluxEvent =>
  ev(seq, 'tool.start', { toolId: `t${seq}`, name: 'Bash', input: {}, summary: 'Bash: ls' });
const end = (seq: number): FluxEvent =>
  ev(seq, 'tool.end', { toolId: `t${seq}`, ok: true, summary: 'Bash ok' });

const span = (over: Partial<WakeTurn>): WakeTurn => ({
  seq: 100,
  from: 1,
  until: null,
  entries: 3,
  writes: [2],
  notified: false,
  ...over,
});

const label = (entry: TimelineEntry): string =>
  entry.kind === 'row' ? `${entry.seq}:${entry.row.type}` : `${entry.seq}:fold`;
const labels = (entries: TimelineEntry[]): string => entries.map((inner) => label(inner)).join(' ');
const show = (entry: TimelineEntry | WakeFold): string =>
  entry.kind === 'wake'
    ? `${entry.text} [${labels(entry.entries)}] kept [${labels(entry.kept)}]`
    : label(entry);
const shape = (rows: FluxEvent[], turns: WakeTurn[], keepFrom: number | null = null): string[] =>
  foldWakeTurns(rows, turns, keepFrom).map((entry) => show(entry));

test("a wake turn's rows, its tool runs folded inside, sit behind one row", () => {
  const rows = [wake(1), user(2), start(3), end(4), start(5), end(6), say(7), state(8), say(9)];
  expect(shape(rows, [span({ until: 9 })])).toEqual([
    'Woke for 3 reports [1:wake 2:msg.user 6:fold 7:msg.assistant 8:session.state] kept []',
    '9:msg.assistant',
  ]);
});

test('with a notify, it and every reply stay out, in log order when open', () => {
  const rows = [wake(1), user(2), say(3), say(4), notify(5), state(6)];
  expect(shape(rows, [span({ notified: true, entries: 1 })])).toEqual([
    'Woke for 1 report [1:wake 2:msg.user 3:msg.assistant 4:msg.assistant 5:notify 6:session.state] kept [3:msg.assistant 4:msg.assistant 5:notify]',
  ]);
});

test('a reply split by tool calls keeps each text row, in order, with the runs folded inside', () => {
  const rows = [
    wake(1),
    user(2),
    say(3),
    start(4),
    end(5),
    start(6),
    end(7),
    say(8),
    start(9),
    end(10),
    start(11),
    end(12),
    say(13),
    notify(14),
  ];
  expect(shape(rows, [span({ notified: true, entries: 1 })])).toEqual([
    'Woke for 1 report [1:wake 2:msg.user 3:msg.assistant 7:fold 8:msg.assistant 12:fold 13:msg.assistant 14:notify] kept [3:msg.assistant 8:msg.assistant 13:msg.assistant 14:notify]',
  ]);
});

// ADR 0063 § 1.4: the open card is the operator's only sight of an open, so a Lead's wake turn
// that opens a Builder never hides it, with or without a notify.
test('an open row stays out of a folded wake turn, after its row', () => {
  const rows = [wake(1), user(2), start(3), end(4), opened(5), say(6), state(7)];
  expect(shape(rows, [span({ entries: 1 })])).toEqual([
    'Woke for 1 report [1:wake 2:msg.user 3:tool.start 4:tool.end 5:open 6:msg.assistant 7:session.state] kept [5:open]',
  ]);
});

// ADR 0063 § 4.2: a report is shown like the notify it replaces, and so is every reply beside it.
test('a report and every reply stay out of a notified wake turn', () => {
  const rows = [wake(1), user(2), say(3), opened(4), report(5), state(6)];
  expect(shape(rows, [span({ notified: true, entries: 1 })])).toEqual([
    'Woke for 1 report [1:wake 2:msg.user 3:msg.assistant 4:open 5:report 6:session.state] kept [3:msg.assistant 4:open 5:report]',
  ]);
});

// ADR 0063 § 3: a Director's quick replies and push are its words to the operator, never folded.
test('choices and a push stay out of a folded wake turn', () => {
  const rows = [
    wake(1),
    user(2),
    ev(3, 'choices', { options: ['Yes', 'No'] }),
    ev(4, 'push', { text: 'prod is down' }),
    state(5),
  ];
  expect(shape(rows, [span({ entries: 1 })])).toEqual([
    'Woke for 1 report [1:wake 2:msg.user 3:choices 4:push 5:session.state] kept [3:choices 4:push]',
  ]);
});

test("an answer stays out; a message the turn didn't take ends it, whatever the span says", () => {
  const rows = [wake(1), user(2), say(3), answered(4), user(5), say(6)];
  expect(shape(rows, [span({ entries: null })])).toEqual([
    'Woke [1:wake 2:msg.user 3:msg.assistant 4:ask.answered] kept [4:ask.answered]',
    '5:msg.user',
    '6:msg.assistant',
  ]);
});

test("a span reaching the caller's hold stays flat; one with nothing to hide has no row", () => {
  const rows = [wake(1), user(2), say(3)];
  expect(shape(rows, [span({})], 3)).toEqual(['1:wake', '2:msg.user', '3:msg.assistant']);
  expect(shape([notify(5)], [span({})])).toEqual(['5:notify']);
});

test('a window starting past earlier turns skips them, and a cut turn keeps what is left', () => {
  const turns = [span({ seq: 50, until: 4 }), span({ seq: 100, from: 10, writes: [] })];
  expect(shape([say(12), notify(13)], turns)).toEqual([
    'Woke for 3 reports [12:msg.assistant 13:notify] kept [13:notify]',
  ]);
});

test('a file the manager offered in a wake turn stays out, so the operator sees it', () => {
  const rows = [wake(1), user(2), offered(3), offered(4), say(5), notify(6)];
  expect(shape(rows, [span({ notified: true, entries: 4 })])).toEqual([
    'Woke for 4 reports [1:wake 2:msg.user 3:file.offered 4:file.offered 5:msg.assistant 6:notify] kept [3:file.offered 4:file.offered 5:msg.assistant 6:notify]',
  ]);
});
