import { expect, test } from 'vitest';

import { reasonOf } from './reason-of.ts';

test('another pairing that is open: that it may be our own, and when to try again', () => {
  expect(reasonOf('already_open')).toContain('perhaps your own');
  expect(reasonOf('already_open')).toContain('Try again in a minute');
});

test.each([
  'no_manager',
  'not_a_lead',
  'team_full',
  'wrong_agent',
  'opened_enough',
  'in_turn',
  'messages_wait',
  'needs_somebody',
  'has_builders',
  'operator_named',
  'uncommitted',
  'pull_request_open',
  'pull_request_unknown',
  'newer',
  'under_way',
  'not_updated',
])('what a manager was refused is said in words: %s', (code) => {
  expect(reasonOf(code)).not.toBe(reasonOf('from_later'));
  expect(reasonOf(code)).not.toContain('_');
});

test('a code that is not known here is never shown', () => {
  expect(reasonOf('from_later')).toBe('for a reason this app does not know');
});
