import type { Attachment } from '@flux/protocol';
import { attachmentLimits } from '@flux/protocol';
import { expect, test } from 'vitest';

import { whyNotTaken } from './why-not-taken.ts';

const { file, files, message } = attachmentLimits;
const many = (count: number, size: number): Attachment[] =>
  Array.from({ length: count }, (_, at) => ({ id: `file-${String(at)}`, name: 'a', size }));

test('a message is taken with as many files as it can have, and as large', () => {
  expect(whyNotTaken({ text: '' })).toBeUndefined();
  expect(whyNotTaken({ text: '', attachments: many(files, message / files) })).toBeUndefined();
  expect(whyNotTaken({ text: '', attachments: many(2, file) })).toBeUndefined();
});

test.each([
  ['too many files', many(files + 1, 1)],
  ['a file that is too large', many(1, file + 1)],
  ['files that are too large together', many(3, file)],
  ['one file twice', [...many(1, 1), ...many(1, 1)]],
])('with %s it is not', (_, attachments) => {
  expect(whyNotTaken({ text: '', attachments })).toBe('not_possible');
});

test('one that is cut short is not taken either', () => {
  expect(whyNotTaken({ text: 'a', whole: 'b' })).toBe('unsupported');
});
