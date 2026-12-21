import type { KnownEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { Judged } from './operator-reply.ts';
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
const quiet: Judged = { alerted: false, muted: false };
const pushed: Judged = { alerted: true, muted: false };

// One turn the operator is (or is not) answering, every event judged quiet unless listed.
const turn = (answering: boolean, events: KnownEvent[], judged = new Map<KnownEvent, Judged>()) => {
  const replies = operatorReply(() => answering);
  for (const e of [event('turn.started', { provenance: ['operator'] }), ...events]) {
    replies.observe(e, judged.get(e) ?? quiet);
  }
  return replies;
};

test("an operator turn with no report leaves its reply's start for the idle, once", () => {
  const long = `Done: ${'x'.repeat(300)}`;
  const replies = turn(true, [said('Looking.'), said(long), event('turn.ended', {})]);
  expect(replies.take('s1')).toEqual({ question: false, summary: `${long.slice(0, 199)}…` });
  expect(replies.take('s1')).toBeNull();
});

test('a reply ending on a question leaves that question, raised once', () => {
  const replies = turn(true, [said('Two ways.\n\nMerge now or wait?**'), event('turn.ended', {})]);
  expect(replies.take('s1')).toEqual({ question: true, summary: 'Merge now or wait?' });
});

test('a turn end that qualified means no reply push, but a trailing question still goes', () => {
  const ended = event('turn.ended', {});
  const judged = new Map([[ended, pushed]]);
  expect(turn(true, [said('All done.'), ended], judged).take('s1')).toBeNull();
  expect(turn(true, [said('All done. Deploy too?'), ended], judged).take('s1')).toEqual({
    question: true,
    summary: 'All done. Deploy too?',
  });
});

// ADR 0063 § 3: a flux_push that rang or is held already told the operator; one the box did not
// ring did not, so the reply still goes.
test('a flux_push means no reply push, unless the box did not ring it', () => {
  const ended = event('turn.ended', {});
  const rang = event('push', { text: 'prod is down' });
  expect(turn(true, [rang, said('Rolled back.'), ended]).take('s1')).toBeNull();
  const held = event('push', { text: 'prod is down', held: true });
  expect(turn(true, [held, said('Rolled back.'), ended]).take('s1')).toBeNull();
  const fed = event('push', { text: 'prod is down', notPushed: true });
  expect(turn(true, [fed, said('Rolled back.'), ended]).take('s1')).toEqual({
    question: false,
    summary: 'Rolled back.',
  });
});

// ADR 0063 slice 9: an older build's `notify` and `ask` count for nothing here.
test('an older build’s notify or ask is not read: the reply still goes', () => {
  const blocked = event('notify', { level: 'blocked', summary: 'stuck on the key' });
  const ask = event('ask', { askId: 'a', question: 'Red?', timeoutAt: 'x' });
  const judged = new Map([
    [blocked, pushed],
    [ask, pushed],
  ]);
  const events = [blocked, said('Which key?'), ask, said('Sent it.'), event('turn.ended', {})];
  expect(turn(true, events, judged).take('s1')).toEqual({ question: false, summary: 'Sent it.' });
});

test('a turn not answering the operator, or one whose end was muted, leaves nothing', () => {
  expect(turn(false, [said('Finished?'), event('turn.ended', {})]).take('s1')).toBeNull();
  const ended = event('turn.ended', {});
  const muted = new Map([[ended, { alerted: false, muted: true }]]);
  expect(turn(true, [said('Finished?'), ended], muted).take('s1')).toBeNull();
});

test('the push is for the operator only, so a `[flux` in the reply is not escaped', () => {
  const replies = turn(true, [said('Logged as [flux wake] lines.'), event('turn.ended', {})]);
  expect(replies.take('s1')).toEqual({ question: false, summary: 'Logged as [flux wake] lines.' });
});

test("a subagent's text is not the reply, and no reply means no push", () => {
  const sub = event('msg.assistant', { text: 'Sub done?' }, 'tool-1');
  expect(turn(true, [sub, event('turn.ended', {})]).take('s1')).toBeNull();
});

// Critic B1: a nudge sequence or auto-compaction runs `{self}` turns between the operator's turn
// and the idle; the reply waits them out.
test("the daemon's own turns before the idle keep the reply; any other turn drops it", () => {
  const live = { answering: true };
  const replies = operatorReply(() => live.answering);
  const run = (provenance: string[], text: string): void => {
    for (const e of [event('turn.started', { provenance }), said(text), event('turn.ended', {})]) {
      replies.observe(e, quiet);
    }
  };
  run(['operator'], 'Merged.');
  live.answering = false;
  run(['self'], 'Compacted.');
  expect(replies.take('s1')).toEqual({ question: false, summary: 'Merged.' });
  live.answering = true;
  run(['operator'], 'Merged.');
  live.answering = false;
  run(['wake'], 'Woke.');
  expect(replies.take('s1')).toBeNull();
});

test('the process ending drops a reply the idle never took', () => {
  const gone = turn(true, [said('Here.'), event('turn.ended', {})]);
  gone.observe(event('session.state', { state: 'ended' }), quiet);
  expect(gone.take('s1')).toBeNull();
});
