import { expect, test } from 'vitest';

import { placeholderText } from './placeholder-text.ts';

test('names the version being built', () => {
  expect(placeholderText()).toBe('Flux 3 is being built.');
});
