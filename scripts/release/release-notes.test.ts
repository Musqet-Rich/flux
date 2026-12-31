import { expect, test } from 'vitest';

import { releaseNotes } from './release-notes.ts';

const image = `ghcr.io/flux/relay@sha256:${'a'.repeat(64)}`;

test('the image is found again in the notes', () => {
  expect(releaseNotes.imageIn(releaseNotes.write('c0ffee', image))).toBe(image);
});

test.each(['', 'The relay: `ghcr.io/flux/relay:3.0.0`', `See The relay: \`${image}\``])(
  'none is found in %j',
  (notes) => {
    expect(releaseNotes.imageIn(notes)).toBeUndefined();
  },
);
