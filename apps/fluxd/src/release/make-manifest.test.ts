import { expect, test } from 'vitest';

import { madeRelease } from '../../test/made-release.ts';
import { makeManifest } from './make-manifest.ts';
import { readManifest } from './read-manifest.ts';
import { ReleaseError } from './release-error.ts';

const { bytesOf, files, toMake } = madeRelease;

test('is the same bytes wherever it is made, in whatever order the files come', () => {
  const turned = new Map([...files].toReversed());
  expect(makeManifest({ ...toMake, files: turned })).toEqual(makeManifest(toMake));
});

test('says what it was given', () => {
  const { files: _, ...given } = toMake;
  const sha256: unknown = expect.stringMatching(/^[0-9a-f]{64}$/u);
  expect(readManifest(makeManifest(toMake))).toEqual({
    product: 'fluxd',
    ...given,
    files: [
      { name: 'fluxd.mjs', size: 22, sha256 },
      { name: 'install.sh', size: 10, sha256 },
      { name: 'licences.txt', size: 11, sha256 },
      { name: 'starter.sh', size: 10, sha256 },
    ],
  });
});

test('is made of exactly the files that a release has', () => {
  const without = new Map([...files].slice(0, 1));
  const more = new Map([...files, ['notes.txt', bytesOf('more')]]);
  const renamed = new Map([...files, ['index.mjs', bytesOf('more')]]);
  for (const wrong of [new Map(), without, more, renamed]) {
    expect(() => makeManifest({ ...toMake, files: wrong })).toThrow(ReleaseError);
  }
});

test.each([
  { version: '3.0.0-dev.0' },
  { version: 'v3.0.0' },
  { rcFormat: undefined },
  { commit: 'main' },
  { date: '2027-01-31' },
  { node: '24' },
  { files: new Map([...files, ['licences.txt', new Uint8Array(0)]]) },
])('makes none that a box would refuse: %j', (wrong) => {
  expect(() => makeManifest({ ...toMake, ...wrong })).toThrow('no box would take this manifest');
});
