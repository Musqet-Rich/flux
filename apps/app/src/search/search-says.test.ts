import { expect, test } from 'vitest';

import type { Found } from './message-search.ts';
import { searchSays } from './search-says.ts';

const typed = { typed: 'relay', count: 1 };
const nothing = { typed: 'relay', count: 0 };
const here: Found = { state: 'here', hits: [] };

test('there is one plain line for what the operator has to know', () => {
  const failed: Found = { state: 'failed', hits: [] };
  expect(searchSays(typed, here, 'ready')).toBeUndefined();
  expect(searchSays(nothing, here, 'ready')).toBe('Nothing found.');
  expect(searchSays(typed, { ...here, state: 'asking' }, 'ready')).toBe('Searching messages.');
  expect(searchSays(typed, { ...here, unfinished: true, more: true }, 'ready')).toContain(
    'not searched yet',
  );
  expect(searchSays(typed, { ...here, more: true }, 'ready')).toContain('newest');
  expect(searchSays(typed, { ...failed, code: 'unsupported' }, 'ready')).toContain('Update it');
  expect(searchSays(typed, { ...failed, code: 'failed' }, 'ready')).toContain('could not');
});

test('without a box it says so, and before anything is typed nothing', () => {
  expect(searchSays(nothing, { ...here, state: 'asking' }, 'away')).toContain('No box');
  expect(searchSays({ typed: ' ', count: 0 }, { ...here, state: 'none' }, 'away')).toBeUndefined();
  // Only signs: there is no word to look for.
  expect(searchSays({ typed: '*', count: 0 }, { ...here, state: 'none' }, 'away')).toBe(
    'Nothing found.',
  );
});
