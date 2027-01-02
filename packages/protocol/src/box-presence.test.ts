import { expect, test } from 'vitest';

import { boxPresence } from './box-presence.ts';

const box = 'boxA-boxA_boxA-boxA_01';

test('a box is awake or not, and the last contact may be unknown', () => {
  expect(boxPresence({ box, awake: true })).toBe(true);
  expect(boxPresence({ box, awake: false, last: 5 })).toBe(true);
  expect(boxPresence({ box, awake: false, last: null })).toBe(false);
  expect(boxPresence({ box, last: 5 })).toBe(false);
});

test('it may say what the last hello of the box had', () => {
  expect(boxPresence({ box, awake: true, version: '3.0.0', features: ['boxes'] })).toBe(true);
  expect(boxPresence({ box, awake: true, version: 3 })).toBe(false);
  expect(boxPresence({ box, awake: true, features: 'boxes' })).toBe(false);
});
