import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { trustedKeys } from '../apps/fluxd/src/release/trusted-keys.ts';
import { releaseSource } from '../apps/fluxd/src/update/release-source.ts';
import { buildTagged } from '../scripts/release/build-tagged.ts';
import { releasing } from './test/rehearsal/releasing.ts';
import type { Versions } from './test/rehearsal/versions.ts';

// A rehearsal is worth something only if its versions are the real thing but for what they are meant to
// differ in, and safe only if they do differ in that.

const limit = { timeout: 300_000 };
const [ours, real] = ['3.0.0-rc.901', '3.0.0-rc.902'];
const places = [
  'apps/fluxd/src/release/trusted-keys.ts',
  'apps/fluxd/src/update/release-source.ts',
];

// The middle line of a key, as the build may write the ends of lines in its own way.
const middle = (key: string): string => key.split('\n')[1] ?? 'none';

const builtOf = (versions: Versions, version: string): string => {
  const { files } = buildTagged(versions.clone(`v${version}`), `v${version}`);
  return String(Buffer.from(files.get('fluxd.mjs') ?? []));
};

const notes = (version: string): string => `scripts/release/notes/${version}.md`;
const asHere = (place: string): string =>
  readFileSync(join(import.meta.dirname, '..', place), 'utf8');

await test('the versions of a rehearsal differ in the named files alone', limit, async (t) => {
  const { versions, github } = await releasing.begin(t);
  versions.add(ours);
  assert.deepEqual(versions.changed(`v${ours}`), [...places, 'package.json', notes(ours)]);
  // With both files as they are here it is the real one. It is built, and started only for its version.
  const files = Object.fromEntries(places.map((place) => [place, () => asHere(place)]));
  versions.add(real, { files });
  assert.deepEqual(versions.changed(`v${real}`), ['package.json', notes(ours), notes(real)]);

  const theirs = [
    ...trustedKeys.map((key) => middle(key)),
    releaseSource.list,
    releaseSource.files,
  ];
  const own = [middle(versions.trusted), github.address];
  const has = (built: string): string[] => [...theirs, ...own].filter((it) => built.includes(it));
  assert.equal(trustedKeys.length, 3);
  assert.deepEqual(has(builtOf(versions, ours)), own);
  assert.deepEqual(has(builtOf(versions, real)), theirs);
});
