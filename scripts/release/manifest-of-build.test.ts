import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { readManifest } from '../../apps/fluxd/src/release/read-manifest.ts';
import { manifestOfBuild } from './manifest-of-build.ts';

const tagged = {
  version: '3.0.0-rc.1',
  commit: 'c0ffee'.padEnd(40, '0'),
  date: '2027-01-31T12:00:00Z',
};

let top = '';

const checkout = async (name: string, files = ['fluxd.mjs', 'licences.txt']): Promise<string> => {
  const folder = join(top, name);
  await mkdir(join(folder, 'apps/fluxd/dist'), { recursive: true });
  const manifest = { name: 'flux', version: tagged.version, engines: { node: '>=24.11' } };
  await writeFile(join(folder, 'package.json'), JSON.stringify(manifest, null, 2));
  await Promise.all(files.map((file) => writeFile(join(folder, 'apps/fluxd/dist', file), file)));
  return folder;
};

beforeEach(async () => {
  top = await mkdtemp(join(tmpdir(), 'flux3-manifest-'));
});

afterEach(async () => {
  await rm(top, { recursive: true });
});

test('two checkouts of one commit give the same bytes', async () => {
  const [one, two] = [await checkout('one'), await checkout('two', ['licences.txt', 'fluxd.mjs'])];
  const made = manifestOfBuild(one, tagged);
  expect(manifestOfBuild(two, tagged).manifest).toEqual(made.manifest);
  expect([...made.files.keys()].toSorted()).toEqual(['fluxd.mjs', 'licences.txt']);
  expect(readManifest(made.manifest)).toMatchObject({ ...tagged, rcFormat: 1, node: '24.11.0' });
});

test.each([[['fluxd.mjs']], [['fluxd.mjs', 'licences.txt', 'notes.txt']]])(
  'a build of other files than a release has is refused: %j',
  async (files) => {
    const folder = await checkout('one', files);
    expect(() => manifestOfBuild(folder, tagged)).toThrow('a release has fluxd.mjs, licences.txt');
  },
);
