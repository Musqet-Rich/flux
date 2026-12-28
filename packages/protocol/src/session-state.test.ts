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

test('the sign-ins that wait for an answer are a list', () => {
  const state = { run: 'needs_you', why: 'sign_in', doing: 'none' };
  const found = { id: 'h1', name: 'ANTHROPIC_API_KEY', place: 'environment', from: 'environment' };
  expect(sessionState({ ...state, foundSignIns: [found, { ...found, id: 'h2' }] })).toBe(true);
  expect(sessionState({ ...state, foundSignIns: null })).toBe(true);
  expect(sessionState({ ...state, foundSignIns: found })).toBe(false);
});
