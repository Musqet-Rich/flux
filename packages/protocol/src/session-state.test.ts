import { expect, test } from 'vitest';

import { sessionState } from './session-state.ts';

test('a field that does not apply may be null or missing', () => {
  const state = { run: 'finished', doing: 'none' };
  expect(sessionState(state)).toBe(true);
  expect(sessionState({ ...state, afterTurn: null, turn: null, folder: null, model: null })).toBe(
    true,
  );
  expect(sessionState({ ...state, afterTurn: { move: null } })).toBe(true);
  expect(sessionState({ ...state, turn: {} })).toBe(false);
});

test('background work has an id, so that it can be stopped and carried over', () => {
  const state = { run: 'finished', doing: 'none' };
  expect(sessionState({ ...state, background: [{ id: 'b1', title: 'x' }] })).toBe(true);
  expect(sessionState({ ...state, background: [{ title: 'x' }] })).toBe(false);
});

test('any short code says why', () => {
  const state = { run: 'needs_you', doing: 'none' };
  expect(sessionState({ ...state, why: 'a_later_one' })).toBe(true);
  expect(sessionState({ ...state, why: 'x'.repeat(65) })).toBe(false);
});

test('a sign-in that waits for an answer, without anything secret', () => {
  const state = { run: 'needs_you', why: 'sign_in', doing: 'none' };
  const found = { id: 'h1', name: 'ANTHROPIC_BASE_URL', place: 'environment' };
  expect(sessionState({ ...state, signIn: found })).toBe(true);
  expect(sessionState({ ...state, signIn: null })).toBe(true);
  expect(sessionState({ ...state, signIn: 'h1' })).toBe(false);
  expect(
    sessionState({ ...state, signIn: { ...found, address: 'https://a:b@gateway.example.com' } }),
  ).toBe(false);
});
