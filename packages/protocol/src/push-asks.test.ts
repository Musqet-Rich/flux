import { expect, test } from 'vitest';

import { pushAsks } from './push-asks.ts';

test('an app signs up with all that a sender needs, or signs off with null', () => {
  const target = { key: 'k', endpoint: 'https://push.example.com/x', p256dh: 'a', auth: 'b' };
  const isParams = pushAsks.params['push.target'];
  expect(isParams({ target })).toBe(true);
  expect(isParams({ target: null })).toBe(true);
  expect(isParams({})).toBe(false);
  expect(isParams({ target: { ...target, key: undefined } })).toBe(false);
  expect(isParams({ target: { ...target, endpoint: 'http://push.example.com/x' } })).toBe(false);
});

test('an answer says whether the app is signed up', () => {
  const isResult = pushAsks.results['push.key'];
  expect(isResult({ key: 'k', endpoint: null })).toBe(true);
  expect(isResult({ key: 'k' })).toBe(false);
});
