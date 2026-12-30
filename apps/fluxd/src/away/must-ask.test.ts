import { expect, test } from 'vitest';

import { mustAsk } from './must-ask.ts';

const minute = 60_000;
const hour = 60 * minute;
const noon = 1_800_000_000_000;

test.each([
  // The usual: only after more than 24 hours.
  ['ask-after-24h', 24 * hour, false, false],
  ['ask-after-24h', 24 * hour + 1, false, true],
  ['ask-after-24h', 25 * hour, true, true],
  [null, 25 * hour, false, true],
  [null, hour, false, false],
  // The clock was put right by a little, or was put back by more.
  ['ask-after-24h', -10 * minute, false, false],
  ['ask-after-24h', -10 * minute - 1, false, true],
  ['carry-on', 1000 * hour, false, false],
  ['carry-on', -1000 * hour, false, false],
  ['ask', 0, false, true],
  // After an update, if its mark is fresh.
  ['ask', 10 * minute - 1, true, false],
  ['ask', 10 * minute, true, true],
  ['ask', -11 * minute, true, true],
] as const)('%s, away for %i ms, after an update: %s', (setting, away, isUpdate, asks) => {
  expect(mustAsk({ setting, last: noon - away, now: noon, isUpdate })).toBe(asks);
});

test.each([
  ['ask-after-24h', true],
  ['ask', true],
  ['carry-on', false],
] as const)('%s, and nobody can say how long it was away', (setting, asks) => {
  expect(mustAsk({ setting, last: undefined, now: noon, isUpdate: true })).toBe(asks);
});
