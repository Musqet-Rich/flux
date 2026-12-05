import type { KnownEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { operatorReply } from './operator-reply.ts';

// ADR 0049: what an operator turn's idle push carries, from the events the notifier saw.

const event = (type: KnownEvent['type'], payload: unknown, parent?: string): KnownEvent =>
  // Only type, session, parent and payload are read; the envelope is otherwise irrelevant here.
  ({
    seq: 1,
    ts: '2026-01-01T00:00:00Z',
    session: 's1',
    type,
    payload,
    ...(parent === undefined ? {} : { parent }),
  }) as KnownEvent;

const said = (text: string) => event('msg.assistant', { text });
const notify = (
  level: 'info' | 'done' | 'blocked',
  summary = 'status: s / needs: none / next: n',
) => event('notify', { level, summary });

// One turn with these sources and events, every event unalerted unless listed in `alerted`.
const turn = (sources: string[], events: KnownEvent[], alerted: KnownEvent[] = []) => {
  const replies = operatorReply(() => sources);
  for (const e of [event('turn.started', { provenance: sources }), ...events]) {
    replies.observe(e, alerted.includes(e));
  }
  return replies;
};

test("an operator turn with no report leaves its reply's start for the idle, once", () => {
  const long = `Done: ${'x'.repeat(300)}`;
  const replies = turn(['operator'], [said('Looking.'), said(long), event('turn.ended', {})]);
  const push = replies.take('s1');
  expect(push).toEqual({ question: false, summary: `${long.slice(0, 199)}…` });
  expect(replies.take('s1')).toBeNull();
});

test('the clip never splits a surrogate pair', () => {
  const long = `${'a'.repeat(198)}\u{1F600}${'b'.repeat(10)}`;
  const replies = turn(['operator'], [said(long), event('turn.ended', {})]);
  expect(replies.take('s1')?.summary).toBe(`${'a'.repeat(198)}…`);
});

test('a reply ending on a question leaves that question, raised once', () => {
  const replies = turn(
    ['operator'],
    [said('Two ways.\n\nMerge now or wait?**'), event('turn.ended', {})],
  );
  expect(replies.take('s1')).toEqual({ question: true, summary: 'Merge now or wait?' });
});

test('a done or blocked in the turn, or anything pushed in it, means no reply push', () => {
  const ended = event('turn.ended', {});
  expect(turn(['operator'], [notify('done'), said('All done.'), ended]).take('s1')).toBeNull();
  expect(turn(['operator'], [notify('blocked'), said('Stuck?'), ended]).take('s1')).toBeNull();
  const asking = notify('info', 'status: s / needs: which key? / next: n');
  expect(turn(['operator'], [asking, said('Ok.'), ended], [asking]).take('s1')).toBeNull();
  expect(turn(['operator'], [said('Ok.'), ended], [ended]).take('s1')).toBeNull();
});

test('a quiet info is no report: the reply still goes', () => {
  const replies = turn(['operator'], [notify('info'), said('Sent it.'), event('turn.ended', {})]);
  expect(replies.take('s1')).toEqual({ question: false, summary: 'Sent it.' });
});

test('an ask answered in the turn does not stop the reply, nor make its question structured', () => {
  const ask = event('ask', { askId: 'a', question: 'Red?', timeoutAt: 'x' });
  const replies = turn(
    ['operator'],
    [ask, said('Red it is. Ship?'), event('turn.ended', {})],
    [ask],
  );
  expect(replies.take('s1')).toEqual({ question: false, summary: 'Red it is. Ship?' });
});

test('a wake, manager or self-started turn leaves nothing', () => {
  for (const sources of [['wake'], ['manager:m'], [], ['self']]) {
    const replies = turn(sources, [said('Finished?'), event('turn.ended', {})]);
    expect(replies.take('s1')).toBeNull();
  }
});

test("an operator write folded into a running turn counts, read live at the turn's end", () => {
  const live = { sources: ['wake'] };
  const replies = operatorReply(() => live.sources);
  replies.observe(event('turn.started', { provenance: ['wake'] }), false);
  replies.observe(said('On it.'), false);
  live.sources = ['operator', 'wake'];
  replies.observe(event('turn.ended', {}), false);
  expect(replies.take('s1')).toEqual({ question: false, summary: 'On it.' });
});

test("a subagent's text is not the reply, and no reply means no push", () => {
  const replies = turn(
    ['operator'],
    [event('msg.assistant', { text: 'Sub done?' }, 'tool-1'), event('turn.ended', {})],
  );
  expect(replies.take('s1')).toBeNull();
});

test('a new turn or the process ending drops a reply the idle never took', () => {
  const replies = turn(['operator'], [said('Here.'), event('turn.ended', {})]);
  replies.observe(event('turn.started', { provenance: [] }), false);
  expect(replies.take('s1')).toBeNull();
  const gone = turn(['operator'], [said('Here.'), event('turn.ended', {})]);
  gone.observe(event('session.state', { state: 'ended' }), false);
  expect(gone.take('s1')).toBeNull();
});
