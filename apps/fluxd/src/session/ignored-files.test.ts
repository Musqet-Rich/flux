import { expect, test } from 'vitest';

import { ignoredFiles } from './ignored-files.ts';

test('in words there are five, and how many more', () => {
  const all = ['a', 'b\n', 'c', 'd', 'e', 'f', 'g'];
  expect(ignoredFiles.words(all)).toBe(
    ' What git ignores went with it: a, b?, c, d, e and 2 more.',
  );
  expect(ignoredFiles.words(all.slice(0, 5))).toMatch(/: a, b\?, c, d, e\.$/u);
  expect(ignoredFiles.words([])).toBe('');
});

test('a very long name is cut', () => {
  const [name = ''] = ignoredFiles.first(['x'.repeat(5000)]).ignored;
  expect(name.length).toBeLessThanOrEqual(300);
  expect(ignoredFiles.words(['x'.repeat(5000)]).length).toBeLessThan(400);
});
