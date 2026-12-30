import { expect, test } from 'vitest';

import { titleOf } from './title-of.ts';

const long = 'and after that look at every other page that has a form on it, one by one';

test.each([
  ['a short line is there whole', 'Write a short poem about the sea at night', undefined],
  ['only the first line counts', '\n Mend  the login page.\nThen the rest', 'Mend the login page'],
  ['a short line keeps all its sentences', 'Hi. Mend the page!', undefined],
  ['a full stop in a word ends nothing', 'Look at main.ts', undefined],
  ['three dots stay', 'Well...', undefined],
  [
    'whole sentences of a long line',
    `Mend the page. Is it slow? Then ${long}`,
    'Mend the page. Is it slow?',
  ],
  [
    'a number at the start of a point ends nothing',
    `1. Mend the page 2. Look at it. Then ${long}`,
    '1. Mend the page 2. Look at it',
  ],
  ['nothing written', ' \n ', ''],
])('%s', (_name, text, title = text) => {
  expect(titleOf(text)).toBe(title);
});

test('a long sentence is cut between two words, and says so', () => {
  expect(titleOf(`Mend the page, ${long}`)).toBe(
    'Mend the page, and after that look at every other page that has a form on it…',
  );
  // A greeting alone says nothing.
  expect(titleOf(`Hi. Mend the page, ${long}`)).toMatch(/^Hi\. Mend the page, and .* a form on…$/u);
});

test.each([
  `Look at the docs, e.g. the first page, ${long}`,
  `Look at the docs, e.g. React, ${long}`,
  `Mend this (see No. 5 of the list), ${long}`,
  `Mend the login page 2. Then ${long}`,
])('a stop inside a sentence does not end it: %s', (text) => {
  expect(titleOf(text)).toMatch(/^.{50,79}…$/u);
});

test('it is never longer than 80 letters, and ends with a whole one', () => {
  expect(titleOf('x'.repeat(80))).toBe('x'.repeat(80));
  expect(titleOf('x'.repeat(200))).toBe(`${'x'.repeat(79)}…`);
  const face = '\u{1F600}';
  expect(titleOf(`x${face.repeat(90)}`)).toBe(`x${face.repeat(78)}…`);
});

test.each([
  ['Hi Claude,\n\nMend the login page.', 'Mend the login page'],
  ['hello claude,\nMend the login page', 'Mend the login page'],
  ['Good morning!\nHi there\nMend the login page', 'Mend the login page'],
  ['```ts\nconst a = 1;\n```\nWhat is this?', 'What is this?'],
  ['Hi Claude,\n~~~\nconst a = 1;\n~~~\n\nWhat is this?', 'What is this?'],
  ['````md\n```\nnpm test\n```\n````\nWhat is this?', 'What is this?'],
  ['```\none\n```\n```\ntwo\n```\nWhat are these?', 'What are these?'],
  ['```ts\n\nconst a = 1;\nconst b = 2;\n```', 'const a = 1;'],
  ['```ts\nconst a = 1;\n```\nThanks!', 'Thanks!'],
  ['Hey Claude\n~~~\nconst a = 1;', 'const a = 1;'],
  ['---\nMend the login page', 'Mend the login page'],
  ['hi claude\nMend the login page', 'Mend the login page'],
  ['Hi, Claude\nMend the login page', 'Mend the login page'],
  ['Hi Claude \u{1F44B}\nMend the login page', 'Mend the login page'],
  ['Hello\u2026\nHi both\nMend the login page', 'Mend the login page'],
  ['````md\nMend the login page\n````', 'Mend the login page'],
])('a first line that says nothing is not the title: %j', (text, title) => {
  expect(titleOf(text)).toBe(title);
});

test.each([
  ['Hi Claude,', 'Hi Claude,'],
  ['Hello!\n```\n```', 'Hello!'],
  ['Hi Claude, mend the login page\nThen the rest', 'Hi Claude, mend the login page'],
  ['Hey stop\nThat was wrong', 'Hey stop'],
  ['```npm test``` fails\nWhy?', '```npm test``` fails'],
])('a first line stays if it says something, or if nothing does: %j', (text, title) => {
  expect(titleOf(text)).toBe(title);
});
