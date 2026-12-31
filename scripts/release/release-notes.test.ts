import { expect, test } from 'vitest';

import { releaseNotes } from './release-notes.ts';

const image = `ghcr.io/flux/relay@sha256:${'a'.repeat(64)}`;

const files = new Map([['install.sh', new TextEncoder().encode('abc')]]);

test('the notes have the hash of the script that installs', () => {
  expect(releaseNotes.write('c0ffee', image, { files })).toContain(
    '\n\nSHA-256 of install.sh: `ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad`',
  );
});

test('the image is found again in the notes', () => {
  expect(releaseNotes.imageIn(releaseNotes.write('c0ffee', image, { files }))).toBe(image);
});

test.each(['', 'The relay: `ghcr.io/flux/relay:3.0.0`', `See The relay: \`${image}\``])(
  'none is found in %j',
  (notes) => {
    expect(releaseNotes.imageIn(notes)).toBeUndefined();
  },
);
