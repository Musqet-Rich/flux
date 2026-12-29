import { expect, test } from 'vitest';

import { safeLink } from './safe-link.ts';

test.each([
  ['https://example.invalid/a?b=1#c', 'https://example.invalid/a?b=1#c'],
  ['HTTP://example.invalid', 'http://example.invalid/'],
  ['mailto:someone@example.invalid', 'mailto:someone@example.invalid'],
  ['https://example.invalid/a b', 'https://example.invalid/a%20b'],
])('leads to the web or a new e-mail: %s', (address, href) => {
  expect(safeLink(address)).toBe(href);
});

test.each([
  'javascript:alert(1)',
  'JaVaScRiPt:alert(1)',
  ' javascript:alert(1)',
  'java\nscript:alert(1)',
  'java\tscript:alert(1)',
  '\u0001javascript:alert(1)',
  'javascript://example.invalid/%0Aalert(1)',
  'vbscript:x',
  'data:text/html,<script>alert(1)</script>',
  'file:///etc/hosts',
  'blob:https://example.invalid/1',
  'ht\ntps://example.invalid',
  ' https://example.invalid',
  'https ://example.invalid',
  'https:example.invalid',
  'https://',
  'https:///example.invalid',
  'http://[bad',
  '//example.invalid',
  '/settings',
  'docs/a.md',
  '#top',
  'mailto:',
  'https://bank.example@evil.example/',
  'https://bank.example:443@evil.example/',
  'https://:word@evil.example/',
  'https://bank.example%2F@evil.example/',
  '',
])('leads nowhere else: %j', (address) => {
  expect(safeLink(address)).toBeUndefined();
});
