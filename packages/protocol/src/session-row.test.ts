import { expect, test } from 'vitest';

import { sessionRow } from './session-row.ts';

const box = 'boxA-boxA_boxA-boxA_01';
const row = {
  session: `${box}-s1`,
  agent: 'claude',
  title: '',
  owner: box,
  term: 1,
  queued: 0,
  active: 5,
};

test('needs the facts that every session has', () => {
  expect(sessionRow(row)).toBe(true);
  for (const name of Object.keys(row)) {
    expect(sessionRow({ ...row, [name]: undefined })).toBe(false);
  }
});

test('its state and place are checked like the entries they come from', () => {
  expect(sessionRow({ ...row, state: { run: 'finished', doing: 'none' }, place: null })).toBe(true);
  expect(sessionRow({ ...row, state: { run: 'asleep', doing: 'none' } })).toBe(false);
  expect(sessionRow({ ...row, place: { place: 'settled' } })).toBe(true);
  expect(sessionRow({ ...row, place: 'settled' })).toBe(false);
});
