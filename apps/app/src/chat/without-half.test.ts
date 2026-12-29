import { expect, test } from 'vitest';

import { withoutHalf } from './without-half.ts';

test.each([
  ['a word stays', 'One\ntwo wor', 'One\ntwo wor'],
  ['the mark of an item is no line below a heading', 'Steps\n-', 'Steps'],
  ['the number of an item', 'Steps\n\n1.', 'Steps\n'],
  ['a divider', 'One\n\n--', 'One\n'],
  ['a mark that is a whole line', 'One\n\n---\n', 'One\n\n---'],
  ['the mark of a block of code', 'One\n```t', 'One'],
  ['the mark that ends one', '```\nx\n``', '```\nx'],
  ['the first line of a table', 'One\n\n| a | b |\n', 'One\n'],
  ['its second line', 'One\n\n| a | b |\n|--', 'One\n'],
  ['a table that is one', '| a |\n|---|\n', '| a |\n|---|'],
  ['a row', '| a |\n|---|\n| c', '| a |\n|---|\n| c'],
  ['the address of a link', 'See [the *site*](https://exa', 'See the *site*'],
  ['a link that is whole', 'See [it](https://a.invalid) no', 'See [it](https://a.invalid) no'],
  ['nothing before it', '](x', '](x'],
  ['code is left alone', '```\n| a |\na[0](b', '```\n| a |\na[0](b'],
  ['a block of code that has ended', '```\nx\n```\n[a](b', '```\nx\n```\na'],
])('%s', (_name, written, shown) => {
  expect(withoutHalf(written)).toBe(shown);
});

test('200,000 marks take no time', () => {
  for (const mark of ['1', '[', '](', '`', '|\n', ' ', '```\n']) {
    const start = performance.now();
    withoutHalf(`${mark.repeat(200_000 / mark.length)}x`);
    expect(performance.now() - start).toBeLessThan(500);
  }
});
