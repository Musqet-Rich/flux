import { expect, test } from 'vitest';

import { NotErasedError } from './commands/not-erased-error.ts';
import { DiskFullError } from './log/disk-full-error.ts';
import { WordsLeftError } from './search/words-left-error.ts';
import { troubleSentence } from './trouble-sentence.ts';

const secret = new TypeError('zebrafish');

test('what could not be erased is told, and that it is the search index if it is', () => {
  const rest = 'It is tried again every hour.';
  const session = 'a session that was deleted 7 days ago could not be erased from this box yet';
  const index = `${session}: its words could not be taken out of the search index`;
  const sentences = [secret, new WordsLeftError(secret)].map((error) =>
    troubleSentence(new NotErasedError(error)),
  );
  expect(sentences).toEqual([`${session}. ${rest}`, `${index}. ${rest}`]);
});

test('a full disk and any other trouble are told without what the error says', () => {
  expect(troubleSentence(new DiskFullError(secret))).toMatch(/^the disk is full/u);
  expect(troubleSentence(secret)).toMatch(/^a step of a session went wrong/u);
});
