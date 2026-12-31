import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import { BuildError } from '../build-error.ts';
import type { Registry } from './open-registry.ts';
import { readImage } from './read-image.ts';
import { pretendImage } from './test/pretend-image.ts';

// An image can be written in two forms. Each is taken as a whole, and no mixture of the two.

const open = {
  manifest: 'application/vnd.oci.image.manifest.v1+json',
  config: 'application/vnd.oci.image.config.v1+json',
  layer: 'application/vnd.oci.image.layer.v1.tar+gzip',
};
const dockers = {
  manifest: 'application/vnd.docker.distribution.manifest.v2+json',
  config: 'application/vnd.docker.container.image.v1+json',
  layer: 'application/vnd.docker.image.rootfs.diff.tar.gzip',
};

const layers = [{ name: 'bin/' }, { name: 'flux/' }].map((one) => pretendImage.layerOf([one]));
const plain = new Map(layers.map((one) => [pretendImage.digestOf(one), one] as const));
const same = (text: string): string => text;

const read = (type: string, manifest: (text: string) => string) => {
  const { manifests, blobs } = pretendImage.tagged('the-tag', layers, {}, { manifest });
  const [bytes = Buffer.alloc(0)] = manifests.values();
  const registry: Registry = {
    manifest: () => Promise.resolve({ digest: pretendImage.digestOf(bytes), type, bytes }),
    blob: (digest) => Promise.resolve(blobs.get(digest) ?? plain.get(digest) ?? Buffer.alloc(0)),
  };
  return readImage(registry, 'the-tag');
};

const indented = (spaces: number) => (text: string) =>
  JSON.stringify(JSON.parse(text), undefined, spaces);
const inDockers =
  (change: (text: string) => string) =>
  (text: string): string =>
    change(pretendImage.inDockersForm(text));

const unpacked = (text: string): string => {
  const manifest = JSON.parse(text) as { layers: unknown[] };
  manifest.layers = [...plain].map(([digest, { length: size }]) => ({
    mediaType: 'application/vnd.oci.image.layer.v1.tar',
    digest,
    size,
  }));
  return JSON.stringify(manifest);
};

test.each<[string, string, (text: string) => string]>([
  ['the open form with two spaces', open.manifest, same],
  ['the open form on one line', open.manifest, indented(0)],
  ['the open form with layers that are not packed', open.manifest, unpacked],
  ["Docker's own form with three spaces", dockers.manifest, inDockers(same)],
  ["Docker's own form with two spaces", dockers.manifest, inDockers(indented(2))],
])('%s is read, with all its layers', async (_, type, change) => {
  const image = await read(type, change);
  expect(await image.unpack()).toEqual(layers);
});

// Byte for byte what Docker wrote on a machine of GitHub's, for `docker save` and `docker push`.
test('the image of the relay as GitHub makes it is read', async () => {
  const [manifest, config] = ['docker-manifest.txt', 'docker-config.txt'].map((name) =>
    readFileSync(join(import.meta.dirname, 'test/fixtures', name)),
  ) as [Buffer, Buffer];
  const digest = pretendImage.digestOf(manifest);
  const image = await readImage(
    {
      manifest: () => Promise.resolve({ digest, type: dockers.manifest, bytes: manifest }),
      blob: (asked) => {
        expect(asked).toBe(pretendImage.digestOf(config));
        return Promise.resolve(config);
      },
    },
    digest,
  );
  expect(image.layers).toHaveLength(7);
  expect(image.settings).toMatchObject({ Entrypoint: ['node', '/flux/relay/relay.mjs'] });
});

const swap =
  (from: string, to: string) =>
  (text: string): string => {
    expect(text).toContain(from);
    return text.replace(from, () => to);
  };

const notOne = 'not the manifest of one image';
const notWritten = 'is not JSON as Docker writes it';
const notKnown = 'of a kind that is not known here';

test.each<[string, string, (text: string) => string, string]>([
  ["Docker's, said to be the open one", open.manifest, inDockers(same), notWritten],
  ["the open one, said to be Docker's", dockers.manifest, same, notOne],
  ['the open one with three spaces', open.manifest, indented(3), notWritten],
  ["Docker's with four spaces", dockers.manifest, inDockers(indented(4)), notWritten],
  ["Docker's on one line", dockers.manifest, inDockers(indented(0)), notWritten],
  [
    "Docker's that calls itself the open one",
    dockers.manifest,
    inDockers(swap(dockers.manifest, open.manifest)),
    notOne,
  ],
  [
    "the open one that calls itself Docker's",
    open.manifest,
    swap(open.manifest, dockers.manifest),
    notOne,
  ],
  [
    "Docker's with an open config",
    dockers.manifest,
    inDockers(swap(dockers.config, open.config)),
    notKnown,
  ],
  ["the open one with Docker's config", open.manifest, swap(open.config, dockers.config), notKnown],
  [
    "Docker's with an open layer",
    dockers.manifest,
    inDockers(swap(dockers.layer, open.layer)),
    notKnown,
  ],
  ["the open one with Docker's layer", open.manifest, swap(open.layer, dockers.layer), notKnown],
  [
    'a layer to be had elsewhere',
    dockers.manifest,
    inDockers(swap('rootfs.diff', 'rootfs.foreign.diff')),
    notKnown,
  ],
  [
    'a layer that only ends like one',
    dockers.manifest,
    inDockers(swap(dockers.layer, 'x/gzip')),
    notKnown,
  ],
  [
    "Docker's with a layer in the place of its config",
    dockers.manifest,
    inDockers(swap(dockers.config, dockers.layer)),
    notKnown,
  ],
  [
    'layers in capitals besides',
    dockers.manifest,
    inDockers(swap('   "layers"', '   "Layers": [],\n   "layers"')),
    'not known: Layers',
  ],
  [
    'a list of images besides',
    dockers.manifest,
    inDockers(swap('   "layers"', '   "manifests": [],\n   "layers"')),
    'not known: manifests',
  ],
  [
    'layers twice',
    dockers.manifest,
    inDockers(swap('   "layers"', '   "layers": [],\n   "layers"')),
    notWritten,
  ],
])('%s is refused', async (_, type, change, why) => {
  await expect(read(type, change)).rejects.toThrow(why);
  await expect(read(type, change)).rejects.toThrow(BuildError);
});
