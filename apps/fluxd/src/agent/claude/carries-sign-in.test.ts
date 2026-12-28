import { expect, test } from 'vitest';

import { carriesSignIn } from './carries-sign-in.ts';

test.each([
  'X-Team: build',
  'user-agent: flux',
  'x-request-id: 1\n x-project : two\n\n',
  'anthropic-beta: a:b',
])('%j carries none', (headers) => {
  expect(carriesSignIn(headers)).toBe(false);
});

test.each([
  'Authorization: Bearer made-up',
  'x-api-key: made-up',
  'x-team: build\nx-gateway: made-up',
  'Cookie: a=b',
  'x-team: build\nno header at all',
])('%j carries one, or may', (headers) => {
  expect(carriesSignIn(headers)).toBe(true);
});
