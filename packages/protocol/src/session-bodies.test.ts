import { expect, test } from 'vitest';

import { sessionBodies } from './session-bodies.ts';

// Every body has its example in golden/entry-kinds.json. Here are the edges.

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

const options = (length: number): string[] => Array.from({ length }, (_one, at) => `${at}`);

test('buttons are few and short', () => {
  const guard = sessionBodies.choices;
  expect(guard({ turn: 't1', options: options(20) })).toBe(true);
  expect(guard({ turn: 't1', options: options(21) })).toBe(false);
  expect(guard({ turn: 't1', options: ['x'.repeat(201)] })).toBe(false);
});
