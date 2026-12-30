import { expect, test } from 'vitest';

import { mayBePicture } from './may-be-picture.ts';
import { pictureKind } from './picture-kind.ts';

const kind = (text: string): string | undefined =>
  pictureKind(Uint8Array.from(text, (letter) => Number(letter.codePointAt(0))));

test('only what is a picture by its content is shown as one', () => {
  expect(kind('\u0089PNG\r\n\u001A\nmore')).toBe('image/png');
  expect(kind('\u00FF\u00D8\u00FF\u00E0')).toBe('image/jpeg');
  expect([kind('GIF87a'), kind('GIF89a')]).toEqual(['image/gif', 'image/gif']);
  expect(kind('RIFF1234WEBPVP8 ')).toBe('image/webp');
  expect(['', 'RIFF1234WAVE', '<svg onload="x">', '<html>'].map((text) => kind(text))).toEqual([
    undefined,
    undefined,
    undefined,
    undefined,
  ]);
});

test('its type says whether it is fetched at once, and its name if it has none', () => {
  expect(mayBePicture({ name: 'x', mime: 'image/png' })).toBe(true);
  expect(mayBePicture({ name: 'x.png', mime: 'image/svg+xml' })).toBe(false);
  expect(mayBePicture({ name: 'x.JPG', mime: '' })).toBe(true);
  expect(mayBePicture({ name: 'x.svg', mime: null })).toBe(false);
});
