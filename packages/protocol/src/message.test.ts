import { expect, test } from 'vitest';

import { message } from './message.ts';

const file = { id: 'a1', name: 'x.png', mime: 'image/png', size: 5 };

test('a message has text or an attachment', () => {
  expect(message({ text: 'Go' })).toBe(true);
  expect(message({ text: '', attachments: [file] })).toBe(true);
  for (const attachments of [undefined, null, []]) {
    expect(message({ text: '', attachments })).toBe(false);
  }
});

test('a cut one says where the whole of it is', () => {
  expect(message({ text: 'The first', whole: 'd1' })).toBe(true);
  expect(message({ text: 'The first', whole: 'a b' })).toBe(false);
});
