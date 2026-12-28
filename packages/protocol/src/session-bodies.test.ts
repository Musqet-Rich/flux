import { expect, test } from 'vitest';

import { sessionBodies } from './session-bodies.ts';

// Every body has its example in golden/entry-kinds.json. Here are the edges.

test('a field that does not apply may be null or missing', () => {
  const state = { run: 'finished', doing: 'none' };
  const guard = sessionBodies['session.state'];
  expect(guard(state)).toBe(true);
  expect(guard({ ...state, afterTurn: null, turn: null, folder: null, model: null })).toBe(true);
  expect(guard({ ...state, afterTurn: { move: null } })).toBe(true);
  expect(guard({ ...state, turn: {} })).toBe(false);
});

test('a session never opens without a message', () => {
  const created = { agent: 'claude', title: 'x' };
  expect(sessionBodies['session.created'](created)).toBe(false);
  expect(sessionBodies['session.created']({ ...created, message: { text: 'Go' } })).toBe(true);
});

test('a page is at most 200 KB', () => {
  expect(sessionBodies.visual({ page: 'x'.repeat(204_800), text: '' })).toBe(true);
  expect(sessionBodies.visual({ page: 'x'.repeat(204_801), text: '' })).toBe(false);
});

test('a message comes from the operator, Flux or a session', () => {
  const item = { id: 'm1', mode: 'queue', status: 'waiting' };
  expect(sessionBodies.queue({ ...item, from: 'operator' })).toBe(true);
  expect(sessionBodies.queue({ ...item, from: 'session:x' })).toBe(false);
  expect(sessionBodies.queue({ ...item, from: 'somebody' })).toBe(false);
});
