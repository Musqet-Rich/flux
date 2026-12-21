import { expect, test } from 'vitest';

import { eventPayloads } from './event-payloads.ts';
import { operatorPayloads } from './operator-payloads.ts';

// `choices` and `push` (ADR 0063 § 3): the box takes in only what fits its limits (`typed*`); the
// wire guards read any strings, so a later box's wider limit still syncs.

const { typedChoices, typedPush, limits } = operatorPayloads;

test('takes in one to six distinct, short options', () => {
  expect(typedChoices({ options: ['Yes'] })).toBe(true);
  expect(typedChoices({ options: ['a', 'b', 'c', 'd', 'e', 'f'] })).toBe(true);
  expect(typedChoices({ options: ['x'.repeat(limits.optionLength)] })).toBe(true);
});

test.each([
  [{ options: [] }],
  [{ options: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }],
  [{ options: ['  '] }],
  [{ options: ['x'.repeat(limits.optionLength + 1)] }],
  [{ options: ['Yes', 'Yes'] }],
])('refuses %j at the box, but a device still reads it', (value) => {
  expect(typedChoices(value)).toBe(false);
  expect(eventPayloads.choices(value)).toBe(true);
});

test.each([[{}], [{ options: 'Yes' }], [{ options: [1] }], [null]])(
  'refuses choices %j everywhere',
  (value) => {
    expect(typedChoices(value)).toBe(false);
    expect(eventPayloads.choices(value)).toBe(false);
  },
);

test('takes in a push that says something', () => {
  expect(typedPush({ text: 'Production is down' })).toBe(true);
  expect(eventPayloads.push({ text: 'held', notPushed: true })).toBe(true);
});

test('refuses a blank push at the box, but a device still reads it', () => {
  expect(typedPush({ text: ' ' })).toBe(false);
  expect(eventPayloads.push({ text: ' ' })).toBe(true);
});

test.each([[{}], [{ text: 1 }], [{ text: 'x', notPushed: 'yes' }], ['x']])(
  'refuses push %j everywhere',
  (value) => {
    expect(typedPush(value)).toBe(false);
    expect(eventPayloads.push(value)).toBe(false);
  },
);
