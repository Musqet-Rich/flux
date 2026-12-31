import { expect, test } from 'vitest';

import { namesWith } from './names-with.ts';
import type { ReportEntry } from './reports-of.ts';

// Reports of one session, the oldest first: `o` was given to a former Director, `n` to nobody, and `N`
// is such a one that is shown now. What the item names is their places, and `+` is "up to and including".
const named = (all: string): string[] => {
  const kinds = all.split('');
  const reports = kinds.map((_kind, at) => ({ body: { id: String(at) } }) as ReportEntry);
  const names = namesWith(reports, {
    isNew: (id) => kinds[Number(id)] !== 'o',
    isShown: (id) => kinds[Number(id)] === 'N',
  });
  return names.map(({ id, upTo }) => `${id}${upTo === true ? '+' : ''}`);
};

test.each([
  ['none', '', []],
  ['one that is old', 'o', ['0+']],
  ['old ones and then new ones, all shown', 'ooNN', ['3+']],
  // As for a Lead, or for the first Director that there ever is.
  ['only new ones, all shown', 'NN', ['0', '1']],
  ['a new one that waits, and nothing else', 'n', []],
  ['a new one that waits, last', 'oNn', ['1+']],
  ['a new one that waits, first', 'nooN', ['1', '2', '3']],
  ['one that waits in the middle', 'ooNnNo', ['2+', '4', '5']],
] as const)('%s', (_name, all, names) => {
  expect(named(all)).toEqual(names);
});
