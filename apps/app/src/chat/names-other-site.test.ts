import { expect, test } from 'vitest';

import { namesOtherSite } from './names-other-site.ts';

const href = 'https://docs.example.invalid/a';

test.each([
  'https://bank.invalid',
  'HTTPS://Bank.invalid/docs.example.invalid',
  'https://docs.example.invalid@bank.invalid/',
  'see http://bank.invalid:80/x',
  'www.bank.invalid',
  'ba\u200Bnk.com',
  'https://docs.example.invalid.bank.invalid',
])('says another site: %j', (label) => {
  expect(namesOtherSite(label, href)).toBe(true);
});

test.each([
  'https://docs.example.invalid/b',
  'https://www.docs.example.invalid',
  'example.invalid',
  'https://example.invalid',
  'the guide',
  'README.md',
  'src/index.ts',
  'e.g. this',
  '',
])('does not: %j', (label) => {
  expect(namesOtherSite(label, href)).toBe(false);
});

test('a new e-mail has no site', () => {
  expect(namesOtherSite('someone@example.invalid', 'mailto:someone@example.invalid')).toBe(false);
  expect(namesOtherSite('https://bank.invalid', 'mailto:someone@example.invalid')).toBe(true);
});
