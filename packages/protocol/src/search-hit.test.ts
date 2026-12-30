import { expect, test } from 'vitest';

import { searchHit } from './search-hit.ts';

const box = 'boxA-boxA_boxA-boxA_01';
const hit = { session: `${box}-s1`, place: { log: `${box}.run1`, seq: 3 }, text: 'the relay' };

test('needs its session, its place and what was said', () => {
  expect(searchHit(hit)).toBe(true);
  for (const name of Object.keys(hit)) expect(searchHit({ ...hit, [name]: undefined })).toBe(false);
});

test('says where the words are in whole numbers, and may say nothing of it', () => {
  expect(searchHit({ ...hit, found: [{ at: 4, length: 5 }] })).toBe(true);
  expect(searchHit({ ...hit, found: [{ at: -1, length: 5 }] })).toBe(false);
  expect(searchHit({ ...hit, found: [{ at: 4 }] })).toBe(false);
  expect(searchHit({ ...hit, by: 'flux' })).toBe(false);
});
