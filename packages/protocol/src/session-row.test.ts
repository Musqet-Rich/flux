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

test('one that the list leaves out says so, and no other says anything of it', () => {
  expect(sessionRow({ ...row, unlisted: true })).toBe(true);
  expect(sessionRow({ ...row, unlisted: false })).toBe(false);
});

test('its stamps are there for what was set, and only for that', () => {
  expect(sessionRow({ ...row, stamps: {} })).toBe(true);
  // Set once and taken back: the row shows no value, and still says what to answer.
  expect(sessionRow({ ...row, order: null, stamps: { order: 7 } })).toBe(true);
  expect(sessionRow({ ...row, stamps: { order: null } })).toBe(false);
  expect(sessionRow({ ...row, stamps: 7 })).toBe(false);
});

test('it can say whom its last report needs, also in a word from a later version', () => {
  expect(sessionRow({ ...row, reportNeeds: 'operator' })).toBe(true);
  expect(sessionRow({ ...row, reportNeeds: 'somebody_else' })).toBe(true);
  expect(sessionRow({ ...row, reportNeeds: 5 })).toBe(false);
});

test('it can say what that report is and says, also in a word from a later version', () => {
  const report = { reportNeeds: 'operator', reportKind: 'done', reportStatus: 'Ready to ship.' };
  expect(sessionRow({ ...row, ...report })).toBe(true);
  expect(sessionRow({ ...row, ...report, reportKind: 'a_later_kind' })).toBe(true);
  expect(sessionRow({ ...row, ...report, reportKind: null, reportStatus: null })).toBe(true);
  expect(sessionRow({ ...row, ...report, reportKind: 5 })).toBe(false);
  expect(sessionRow({ ...row, ...report, reportStatus: 5 })).toBe(false);
});
