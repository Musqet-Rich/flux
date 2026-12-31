import { expect, test } from 'vitest';

import { leadsTo } from './leads-to.ts';

const href = 'https://docs.example.invalid/a';

test.each([href, 'HTTPS://Docs.Example.invalid/a', 'docs.example.invalid/a', ` ${href} `])(
  'the label is the address: %j',
  (label) => {
    expect(leadsTo(label, href)).toBeUndefined();
  },
);

test.each([
  'the guide',
  '',
  'https://docs.example.invalid/b',
  'https://docs.example.invalid',
  'http://docs.example.invalid/a',
  'example.invalid/a',
  'https://bank.invalid',
  'bank.ch',
  'bank.com/login page',
  'https:/bank.invalid',
  `${href} of https://bank.invalid`,
  'https://docs.example.invalid@bank.invalid/a',
  'https://do\u200Bcs.example.invalid/a',
])('the site is said: %j', (label) => {
  expect(leadsTo(label, href)).toBe('docs.example.invalid');
});

test('a port is said too', () => {
  expect(leadsTo('it', 'http://example.invalid:8080/a')).toBe('example.invalid:8080');
});

test('letters of another alphabet in the name of a site are not taken for ours', () => {
  const written = 'https://ex\u0430mple.invalid/';
  const real = new URL(written).href;
  expect(leadsTo(written, real)).toBe('xn--exmple-4nf.invalid');
  expect(leadsTo(real, real)).toBeUndefined();
  // In the rest of the address they may be.
  expect(leadsTo('https://example.invalid/Zürich', 'https://example.invalid/Z%C3%BCrich')).toBe(
    undefined,
  );
});

test('of a new e-mail it is said who gets it', () => {
  const mail = 'mailto:someone@example.invalid';
  expect(leadsTo('write to us', mail)).toBe('someone@example.invalid');
  expect(leadsTo('someone@example.invalid', mail)).toBeUndefined();
  expect(leadsTo(mail, mail)).toBeUndefined();
  const more = '?bcc=other@bank.invalid';
  expect(leadsTo('someone@example.invalid', mail + more)).toBe(`someone@example.invalid${more}`);
  expect(leadsTo(mail + more, mail + more)).toBeUndefined();
  expect(leadsTo('https://bank.invalid', mail)).toBe('someone@example.invalid');
});
