import { expect, test } from 'vitest';

import { freeName } from './free-name.ts';

test.each([
  ['report.pdf', 'report.pdf', 'report 2.pdf'],
  ['backup.tar.gz', 'backup.tar.gz', 'backup 2.tar.gz'],
  ['a.b.c', 'a.b.c', 'a.b 2.c'],
  ['Makefile', 'Makefile', 'Makefile 2'],
  ['é 1.md', 'é 1.md', 'é 1 2.md'],
  ['Version 1. What is new', 'Version 1. What is new', 'Version 1. What is new 2'],
  // It would be hidden in the folder.
  ['.eslintrc.json', 'eslintrc.json', 'eslintrc 2.json'],
  [' .notes.txt', 'notes.txt', 'notes 2.txt'],
  ['..', 'file', 'file 2'],
  ['node_modules', 'node_modules_', 'node_modules 2'],
  ['a\n\u{202E}b.txt', 'a__b.txt', 'a__b 2.txt'],
  ['👩‍🚀.png', '👩‍🚀.png', '👩‍🚀 2.png'],
])('%j is called %j, and then %j', (given, first, second) => {
  expect([freeName(given, 1), freeName(given, 2)]).toEqual([first, second]);
});

test('a long name is cut between two letters, with its ending and the number left', () => {
  const name = freeName(`${'é'.repeat(126)}.md`, 10_000);
  expect(name).toMatch(/^é+ 10000\.md$/u);
  expect(Buffer.byteLength(name)).toBeLessThanOrEqual(255);
  expect(freeName('🙂'.repeat(100), 1)).toMatch(/^(?:🙂)+$/u);
});
