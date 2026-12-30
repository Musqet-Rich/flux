import { expect, test } from 'vitest';

import { pictures } from '../../test/pictures.ts';
import { kindOfFile } from './kind-of-file.ts';

test.each([
  ['png', pictures.png(300, 200)],
  ['jpeg', pictures.jpeg(300, 200)],
  ['gif', pictures.gif(300, 200)],
  ['webp', pictures.webp(300, 200)],
  ['webp', pictures.webpLossless(300, 200)],
  ['webp', pictures.webpExtended(300, 200)],
] as const)(
  'a %s is known by its content, with its size, and cut short it is not whole',
  (kind, file) => {
    expect(kindOfFile(file)).toEqual({ kind, width: 300, height: 200, isWhole: true });
    expect(kindOfFile(file.subarray(0, -4))).toMatchObject({ kind, isWhole: false });
  },
);

test('a picture that ends in the middle of its size has none', () => {
  const file = pictures.png(300, 200).subarray(0, 18);
  expect(kindOfFile(file)).toEqual({ kind: 'png', width: 0, height: 0, isWhole: false });
});

test.each([
  ['pdf', '%PDF-1.7'],
  ['heic', '\0\0\0\u0018ftypheic'],
  ['heic', '\0\0\0\u0018ftypmif1'],
  ['avif', '\0\0\0\u0018ftypavif'],
  ['bmp', 'BM\0\u0001\0\0\0\0\0\0'],
  ['tiff', 'II*\0'],
  ['other', '\0\0\0\u0018ftypmp42'],
  ['other', 'BMW is a car'],
  ['other', '<svg xmlns="http://www.w3.org/2000/svg"/>'],
  ['other', ''],
])('%s is known by its first bytes', (kind, start) => {
  expect(kindOfFile(Buffer.from(start, 'latin1'))).toEqual({ kind });
});
