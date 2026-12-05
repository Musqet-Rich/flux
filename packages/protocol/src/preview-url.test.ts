import { expect, test } from 'vitest';

import { previewUrl } from './preview-url.ts';

test.each([
  'https://box.tail1234.ts.net:5173',
  'https://box.tail1234.ts.net:5173/app/?q=1#top',
  'https://preview.example.com',
  'http://box:3000',
  'http://100.64.0.7:8080/',
  'https://[fd7a:115c:a1e0::1]:5173/',
  `https://example.com/${'a'.repeat(previewUrl.maxLength - 'https://example.com/'.length)}`,
])('accepts %s', (url) => {
  expect(previewUrl.is(url)).toBe(true);
});

test.each([
  ['a javascript: URL', 'javascript:alert(1)'],
  ['a data: URL', 'data:text/html,<p>hi</p>'],
  ['a file: URL', 'file:///etc/passwd'],
  ['an ftp: URL', 'ftp://box/'],
  ['no scheme', 'box.tail1234.ts.net:5173'],
  ['not a URL', 'not a url'],
  ['the empty string', ''],
  ['leading whitespace', ' https://box.ts.net'],
  ['trailing whitespace', 'https://box.ts.net\n'],
  ['a user name', 'https://me@box.ts.net'],
  ['a password', 'https://me:secret@box.ts.net'],
  ['one character too many', `https://example.com/${'a'.repeat(previewUrl.maxLength)}`],
  ['a number', 42],
  ['null', null],
])('refuses %s', (_label, url) => {
  expect(previewUrl.is(url)).toBe(false);
});
