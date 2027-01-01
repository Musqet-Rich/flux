import { expect, test } from 'vitest';

import { drafts } from './drafts.ts';

const entry = { log: 'box-box-box-box-box-01.run1', seq: 7 };
const reply = { entry, from: 'agent', text: 'Done' };

test('each session has an answer of its own, until it is taken away', () => {
  const all = drafts();
  all.replyOf('one').set(reply);
  expect(all.replyOf('one').now()).toEqual(reply);
  expect(all.replyOf('two').now()).toBeUndefined();
  expect(all.replies()).toEqual([['one', reply]]);
  all.replyOf('one').set(undefined);
  expect(all.replies()).toEqual([]);
});

test('what was known of a message as it was chosen is known after it was sent', () => {
  const all = drafts();
  all.replyOf('one').set(reply);
  all.replyOf('one').set(undefined);
  expect(all.asChosen({ ...entry })).toEqual(reply);
  expect(all.asChosen({ ...entry, seq: 8 })).toBeUndefined();
});
