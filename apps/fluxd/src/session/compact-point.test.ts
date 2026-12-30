import { expect, test } from 'vitest';

import { compactPoint } from './compact-point.ts';

const stored = (at: number, setting: number, why: string): object => ({
  compactAt: { at, setting, why },
});

test.each<[string, object, number | undefined, number, number]>([
  // What the state has, the most that the model allows, where it compacts, what the agent is told.
  ['by the setting', {}, undefined, 200_000, 200_000],
  ['a window with more room', {}, 967_000, 200_000, 200_000],
  ['a window with less', {}, 167_000, 167_000, 200_000],
  ['less, as was known before', stored(167_000, 200_000, 'window'), undefined, 167_000, 200_000],
  ['a larger model by now', stored(167_000, 200_000, 'window'), 967_000, 200_000, 200_000],
  ['raised', stored(240_000, 200_000, 'room'), undefined, 240_000, 240_000],
  ['raised, in a smaller model', stored(240_000, 200_000, 'room'), 167_000, 167_000, 240_000],
  ['raised for another setting', stored(240_000, 100_000, 'room'), undefined, 200_000, 200_000],
  [
    'for a reason of a later version',
    stored(240_000, 200_000, 'moon'),
    undefined,
    200_000,
    200_000,
  ],
])('where it compacts: %s', (_, state, most, at, wanted) => {
  expect(compactPoint.at(state, 200_000, most)).toBe(at);
  expect(compactPoint.wanted(state, 200_000)).toBe(wanted);
});

test.each<[string, number, number | undefined, object]>([
  ['room enough', 180_000, 967_000, { at: 200_000, isFull: false }],
  ['one too little', 180_001, 967_000, { at: 230_001, isFull: false }],
  ['more than the point itself', 300_000, undefined, { at: 350_000, isFull: false }],
  ['the window cuts it, with room enough', 185_000, 205_000, { at: 205_000, isFull: false }],
  ['the window leaves too little', 185_001, 205_000, { at: 205_000, isFull: true }],
  ['more than the window', 170_000, 167_000, { at: 167_000, isFull: true }],
])('once it was compacted: %s', (_, left, most, after) => {
  expect(compactPoint.after({}, 200_000, left, most)).toEqual(after);
});

test('the window that was known before leaves too little room as well', () => {
  const state = stored(100_000, 200_000, 'window');
  expect(compactPoint.after(state, 200_000, 90_000)).toEqual({ at: 100_000, isFull: true });
});

test('a point that is not the setting is stored with why it is not', () => {
  expect(compactPoint.stored(200_000, 200_000)).toBeNull();
  expect(compactPoint.stored(167_000, 200_000)).toMatchObject({ why: 'window' });
  expect(compactPoint.stored(230_000, 200_000)).toMatchObject({ why: 'room', setting: 200_000 });
});
