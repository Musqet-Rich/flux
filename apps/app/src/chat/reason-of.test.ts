import { expect, test } from 'vitest';

import { reasonOf } from './reason-of.ts';

test('another pairing that is open: that it may be our own, and when to try again', () => {
  expect(reasonOf('already_open')).toContain('perhaps your own');
  expect(reasonOf('already_open')).toContain('Try again in a minute');
});

test('a code that is not known here is never shown', () => {
  expect(reasonOf('from_later')).toBe('for a reason this app does not know');
});
