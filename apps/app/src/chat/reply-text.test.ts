import { expect, test } from 'vitest';

import type { Names } from './name-text.ts';
import { replyText } from './reply-text.ts';

const entry = { log: 'box-box-box-box-box-01.run1', seq: 7 };
const names: Names = () => ({ title: 'Ship it', role: 'lead' });

test.each([
  ['agent', 'In reply to the agent'],
  ['operator', 'In reply to your own message'],
  ['session:two', 'In reply to the Lead “Ship it”'],
  ['flux', 'In reply to an earlier message'],
  ['somebody new', 'In reply to an earlier message'],
  [undefined, 'In reply to an earlier message'],
  [null, 'In reply to a message that Flux does not have any more'],
])('whom it answers: %s', (from, said) => {
  expect(replyText.whom({ entry, from, text: 'x' }, names)).toBe(said);
});

test('only what its box looked for in vain is gone', () => {
  expect(replyText.isGone({ entry })).toBe(false);
  expect(replyText.isGone({ entry, from: null, text: null })).toBe(true);
});

test('one line of it is shown', () => {
  expect(replyText.words({ entry, text: '\n First\nSecond' })).toBe('First');
  expect(replyText.words({ entry, text: null })).toBe('');
});
