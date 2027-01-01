import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { releaseNotes } from './release-notes.ts';
import { versionNotes } from './version-notes.ts';

const image = `ghcr.io/flux/relay@sha256:${'a'.repeat(64)}`;

const tagged = { version: '3.0.0-rc.1', commit: 'c0ffee', date: '2027-01-31T12:00:00Z' };
const files = new Map([['install.sh', new TextEncoder().encode('abc')]]);
const root = join(import.meta.dirname, '../..');
const written = releaseNotes.write('c0ffee', image, { files, tagged }, 'The words.');

test('the notes are the words of the version, and what has to be known of its files', () => {
  expect(written).toBe(`A release candidate of Flux V3, made from commit c0ffee.

The words.

**Read the guide first:** https://github.com/Musqet-Rich/flux/blob/v3.0.0-rc.1/docs/guide.md

To install it, type this in a terminal window of your own:

\`\`\`sh
curl -fsSL --proto '=https' https://github.com/Musqet-Rich/flux/releases/download/v3.0.0-rc.1/install.sh | sh
\`\`\`

SHA-256 of install.sh: \`ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad\`

The relay: \`${image}\``);
});

test('the image is found again in the notes', () => {
  expect(releaseNotes.imageIn(written)).toBe(image);
});

test('none is found if there are two, also the same one twice', () => {
  expect(releaseNotes.imageIn(`${written}\n\nThe relay: \`${image}\``)).toBeUndefined();
});

const versions = readdirSync(join(root, 'scripts/release/notes')).map((name) =>
  name.replace(/\.md$/u, ''),
);

test.each(versions)('the notes of %s can go out, and name the image and only it', (version) => {
  const text = versionNotes(root, version);
  const notes = releaseNotes.write(
    'c0ffee',
    image,
    { files, tagged: { ...tagged, version } },
    text,
  );
  expect(releaseNotes.imageIn(notes)).toBe(image);
  // GitHub takes no more, and an odd sign is one that it could change.
  expect(notes.length).toBeLessThan(10_000);
  expect(notes).toMatch(/^[\n\u0020-\u007E]+$/u);
});

test.each(['', 'The relay: `ghcr.io/flux/relay:3.0.0`', `See The relay: \`${image}\``])(
  'none is found in %j',
  (notes) => {
    expect(releaseNotes.imageIn(notes)).toBeUndefined();
  },
);
