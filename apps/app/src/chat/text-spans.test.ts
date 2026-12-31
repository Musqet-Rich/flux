import { expect, test } from 'vitest';

import { textSpans } from './text-spans.ts';

const links = (text: string): (string | undefined)[] => textSpans(text).map(({ link }) => link);

test('keeps every letter, line breaks and marks of Markdown too', () => {
  const text = 'One  *two*\n\n```ts\n  b();\n```\n1. # after';
  expect(textSpans(text)).toEqual([{ text }]);
  expect(textSpans('')).toEqual([]);
});

test('an address of the web is a link, without the mark that ends the sentence', () => {
  expect(textSpans('See https://example.invalid/a_(b), or (http://example.invalid/c).')).toEqual([
    { text: 'See ' },
    { text: 'https://example.invalid/a_(b)', link: 'https://example.invalid/a_(b)' },
    { text: ', or (' },
    { text: 'http://example.invalid/c', link: 'http://example.invalid/c' },
    { text: ').' },
  ]);
});

test('an address says its site in plain letters, and nothing in it turns the writing round', () => {
  const link = 'https://xn--exmple-4nf.invalid/';
  expect(textSpans('https://ex\u0430mple.invalid/')).toEqual([
    { text: 'https://ex\u0430mple.invalid/', link, leadsTo: 'xn--exmple-4nf.invalid' },
  ]);
  expect(textSpans('https://example.invalid/\u202Emoc.knab')).toMatchObject([
    { text: 'https://example.invalid/moc.knab', leadsTo: 'example.invalid' },
  ]);
});

test('nothing else is ever a link', () => {
  for (const text of [
    'javascript:alert(1)',
    'data:text/html,<b>x</b>',
    'file:///etc/hosts',
    '[a](javascript:alert(1))',
    'https://',
    'http://[bad',
    'https://bank.example@evil.example/',
  ]) {
    expect(links(text)).toEqual([undefined]);
  }
});

test('a bracket that the address does not open is left out, however many there are', () => {
  const at = 'https://example.invalid/a';
  expect(textSpans(`${at}))`)).toEqual([{ text: at, link: at }, { text: '))' }]);
  expect(textSpans(`${at}(b)).`)).toEqual([{ text: `${at}(b)`, link: `${at}(b)` }, { text: ').' }]);
});

// Each of these took a pattern or a call of itself seconds, or the whole stack.
test.each([
  ['blanks inside', `a${' '.repeat(200_000)}b`],
  ['empty lines inside', `a${'\n'.repeat(200_000)}b`],
  ['blank lines first', `${' \n'.repeat(100_000)}b`],
  ['brackets', `https://example.invalid/${')'.repeat(200_000)}`],
  ['opened brackets', `https://example.invalid/${'('.repeat(100_000)}${')'.repeat(100_000)}`],
  ['marks', `https://example.invalid/${'!'.repeat(200_000)}a`],
  ['marks at the end', `https://example.invalid/${'!)'.repeat(100_000)}`],
  ['addresses', 'https://'.repeat(25_000)],
  ['fences', '`'.repeat(200_000)],
])('200,000 characters take no time: %s', { timeout: 1000 }, (_name, text) => {
  const start = performance.now();
  textSpans(text);
  expect(performance.now() - start).toBeLessThan(500);
});
