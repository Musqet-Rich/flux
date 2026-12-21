import type { KnownEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { attentionFold } from './attention-fold.ts';

// The fold keys an answered ask on the stored marker: a tracker that never saw the ask open (a
// restart) still clears it when the settle logs `idle`.
test('leaving waiting_user clears a stored ask marker the tracker never saw open', () => {
  const idle: KnownEvent = {
    seq: 9,
    ts: '2026-12-04T10:00:00.000Z',
    session: 'c',
    type: 'session.state',
    payload: { state: 'idle', reason: 'daemon restarted' },
  };
  const stored = { needsYou: true, crashed: false, crashNeeds: false, askNeeds: true };
  const context = {
    routed: true,
    director: false,
    parent: 'm',
    inTurn: false,
    interrupted: false,
    asking: false,
  };
  expect(attentionFold(stored, idle, context)).toEqual({
    needsYou: false,
    crashed: false,
    crashNeeds: false,
    askNeeds: false,
  });
});

const reportOf = (kind: string): KnownEvent => ({
  seq: 3,
  ts: '2026-12-21T10:00:00.000Z',
  session: 'c',
  type: 'report',
  payload: { kind, status: 'needs: none', needs: 'none', next: '' },
});
const reportContext = (routed: boolean) => ({
  routed,
  director: false,
  parent: 'm',
  inTurn: true,
  interrupted: false,
  asking: false,
});
// ADR 0063 § 4: a `flux_report` moves the latch by its kind alone, as a notify at that level would.
test('a report latches by its kind: blocked and question for an unrouted session, done clears', () => {
  const clear = {
    needsYou: false,
    crashed: false,
    crashNeeds: false,
    askNeeds: false,
  };
  const set = { ...clear, needsYou: true };
  expect(attentionFold(clear, reportOf('blocked'), reportContext(false))).toEqual(set);
  expect(attentionFold(clear, reportOf('question'), reportContext(false))).toEqual(set);
  expect(attentionFold(clear, reportOf('question'), reportContext(true))).toEqual(clear);
  expect(attentionFold(set, reportOf('done'), reportContext(false))).toEqual(clear);
  expect(attentionFold(set, reportOf('progress'), reportContext(false))).toBe(set);
});

const pushOf = (payload: { text: string; held?: boolean }): KnownEvent => ({
  seq: 4,
  ts: '2026-12-21T10:00:00.000Z',
  session: 'c',
  type: 'push',
  payload,
});
// ADR 0063 § 3: a top-level session says it needs the operator with flux_push, so a push sets the
// latch even when quiet hours held it; the operator's next turn clears it.
test('a push sets needs you, held or not', () => {
  const clear = { needsYou: false, crashed: false, crashNeeds: false, askNeeds: false };
  const top = { ...reportContext(false), parent: undefined };
  const set = { ...clear, needsYou: true };
  expect(attentionFold(clear, pushOf({ text: 'stuck' }), top)).toEqual(set);
  expect(attentionFold(clear, pushOf({ text: 'stuck', held: true }), top)).toEqual(set);
});
