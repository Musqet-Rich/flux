import { expect, test } from 'vitest';

import { networkBodies } from './network-bodies.ts';

// Every body has its example in golden/entry-kinds.json. Here are the edges.

const box = 'boxA-boxA_boxA-boxA_01';

test('a command goes to a session or a box, and is from an app or a session', () => {
  const command = { id: 'c1', to: box, name: 'x', args: {}, needs: [], by: `app:${box}`, until: 5 };
  expect(networkBodies.command(command)).toBe(true);
  expect(networkBodies.command({ ...command, by: `session:${box}-s1`, term: 1 })).toBe(true);
  expect(networkBodies.command({ ...command, by: box })).toBe(false);
  expect(networkBodies.command({ ...command, to: 'everyone' })).toBe(false);
});

test('notifications go over https only', () => {
  const target = { endpoint: 'http://push.example.com', p256dh: 'a', auth: 'b' };
  expect(networkBodies['push.target']({ app: box, target })).toBe(false);
  expect(networkBodies['push.target']({ app: box })).toBe(false);
});

test('the end of a sign-in is a time, or null for none', () => {
  const guard = networkBodies['account.state'];
  const state = { account: 'a', signedIn: true, readAt: 5 };
  expect(guard({ ...state, signInEnds: 9 })).toBe(true);
  expect(guard({ ...state, signInEnds: null })).toBe(true);
  expect(guard({ ...state, signInEnds: 'never' })).toBe(false);
});

test('a mark has the value its name asks for', () => {
  const guard = networkBodies['session.mark'];
  expect(guard({ name: 'title', value: 5 })).toBe(false);
  expect(guard({ name: 'place', value: { place: 'attic' } })).toBe(false);
  expect(guard({ name: 'order', value: 'first' })).toBe(false);
  expect(guard({ name: 'seen', value: 5 })).toBe(false);
  expect(guard({ name: 'seen' })).toBe(false);
});

test('a box that uses no account says so', () => {
  expect(networkBodies['account.using']({ account: null })).toBe(true);
  expect(networkBodies['account.using']({})).toBe(false);
});

test('a setting is a record', () => {
  expect(networkBodies.setting(null)).toBe(false);
});
