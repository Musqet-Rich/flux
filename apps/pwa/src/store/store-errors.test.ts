import { expect, test } from 'vitest';

import { storeInternals } from '../../test/store-internals.ts';
import { storeErrors } from './store-errors.ts';

// Only the error slice of the store is under test, so the internals carry a fake clock and
// no connection.
const internals = storeInternals;

test('an action error goes on its own after a while; a fresh one restarts the clock', () => {
  const { i, timers } = internals();
  storeErrors.report(i, new Error('first'));
  expect(i.state.error).toEqual({ message: 'first', kind: 'action' });
  expect(timers.map((t) => t.ms)).toEqual([storeErrors.actionErrorMs]);
  storeErrors.report(i, 'second');
  expect(i.state.error).toEqual({ message: 'second', kind: 'action' });
  expect(timers.length).toBe(1);
  timers[0]?.fn();
  expect(i.state.error).toBeNull();
  expect(i.errorTimer).toBeNull();
});

test('a connection error has no clock and survives a success; clear takes anything', () => {
  const { i, timers } = internals();
  storeErrors.report(i, new Error('gone'), 'connection');
  expect(i.state.error).toEqual({ message: 'gone', kind: 'connection' });
  expect(timers).toEqual([]);
  storeErrors.clearAction(i);
  expect(i.state.error?.kind).toBe('connection');
  storeErrors.clear(i);
  expect(i.state.error).toBeNull();
  storeErrors.report(i, new Error('failed'));
  storeErrors.clearAction(i);
  expect(i.state.error).toBeNull();
  expect(timers).toEqual([]);
});

// The connection is still broken after a failed send is old news, so it is back on screen once
// the action error goes; a dismissal is the operator saying they have seen both.
test('an action error only covers a connection error, and dismissal clears both', () => {
  const { i, timers } = internals();
  storeErrors.report(i, new Error('gone'), 'connection');
  storeErrors.report(i, new Error('send failed'));
  expect(i.state.error).toEqual({ message: 'send failed', kind: 'action' });
  timers[0]?.fn();
  expect(i.state.error).toEqual({ message: 'gone', kind: 'connection' });
  storeErrors.report(i, new Error('again'));
  storeErrors.clearAction(i);
  expect(i.state.error).toEqual({ message: 'gone', kind: 'connection' });
  storeErrors.report(i, new Error('once more'));
  storeErrors.clear(i);
  expect(i.state.error).toBeNull();
  expect(i.connectionError).toBeNull();
  expect(timers).toEqual([]);
});
