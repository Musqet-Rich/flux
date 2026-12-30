import { expect, test } from 'vitest';

import { turnEnd } from './turn-end.ts';

const failed = { is_error: true, terminal_reason: 'api_error', result: 'the text' };
const going = { stopping: false };

test('a turn without an error is finished, also when a stop came too late for it', () => {
  expect(turnEnd({ is_error: false }, going)).toEqual({ how: 'finished' });
  expect(turnEnd({ is_error: false }, { stopping: true })).toEqual({ how: 'finished' });
});

test.each([{}, { is_error: 'no' }, { is_error: null }])(
  'a turn that does not say it went well has failed: %j',
  (more) => {
    const end = { how: 'failed', why: 'other', reason: 'error_during_execution' };
    expect(turnEnd({ subtype: 'error_during_execution', ...more }, going)).toEqual(end);
  },
);

test('a turn is stopped only when it was broken off and Flux asked for that', () => {
  const aborted = { ...failed, terminal_reason: 'aborted_tools' };
  expect(turnEnd(aborted, { stopping: true })).toEqual({ how: 'stopped' });
  expect(turnEnd(aborted, going)).toMatchObject({ how: 'failed', why: 'other' });
  expect(turnEnd(failed, { stopping: true })).toMatchObject({ how: 'failed' });
});

// So it ends one that is stopped while it answers what a `Stop` hook had asked.
test('a turn that was broken off is stopped also if Claude calls it a success', () => {
  const result = { subtype: 'success', is_error: false, terminal_reason: 'aborted_streaming' };
  expect(turnEnd(result, { stopping: true })).toEqual({ how: 'stopped' });
  expect(turnEnd(result, going)).toEqual({ how: 'finished' });
});

test.each([
  [{ api_error_status: 401 }, 'signed-out'],
  [{ api_error_status: 403 }, 'signed-out'],
  [{ api_error: 'no_credential' }, 'signed-out'],
  [{ api_error_status: 402 }, 'billing'],
  [{ api_error_status: 429 }, 'service'],
  [{ api_error_status: 500 }, 'service'],
  [{ api_error_status: 529 }, 'service'],
  [{ api_error: 'connection_failed' }, 'service'],
  [{ api_error_status: 429, api_error: 'usage_limit_reached' }, 'limit'],
])('%j is out for %s', (more, why) => {
  expect(turnEnd({ ...failed, ...more }, going)).toEqual({ how: 'out', why, reason: 'the text' });
});

test('any other error is a failure of its own', () => {
  const more = { api_error_status: 400 };
  const end = { how: 'failed', why: 'other', reason: 'the text' };
  expect(turnEnd({ ...failed, ...more }, going)).toEqual(end);
});

test('a limit tells when it is over, in milliseconds', () => {
  const limit = { status: 'rejected', resetsAt: 1_900_000_000 };
  const end = turnEnd({ ...failed, api_error_status: 429 }, { stopping: false, limit });
  expect(end).toMatchObject({ how: 'out', why: 'limit', resetsAt: 1_900_000_000_000 });
});

test('there is always a reason to show', () => {
  const errors = { is_error: true, errors: [7, 'from the list'] };
  expect(turnEnd(errors, going)).toMatchObject({ reason: 'from the list' });
  const named = { is_error: true, subtype: 'error_max_turns' };
  expect(turnEnd(named, going)).toMatchObject({ reason: 'error_max_turns' });
  expect(turnEnd({ is_error: true }, going)).toMatchObject({ reason: 'it gave no reason' });
});

test('a turn with another sign-in is told as that, however it ended', () => {
  const other = { stopping: true, otherSignIn: true, limit: {} };
  const told = {
    how: 'failed',
    why: 'other-sign-in',
    reason: 'Claude would have used a different account.',
  };
  expect(turnEnd({ is_error: false }, other)).toEqual(told);
  expect(turnEnd({ ...failed, api_error_status: 401 }, other)).toEqual(told);
});
