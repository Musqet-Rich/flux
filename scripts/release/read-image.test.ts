import { expect, test } from 'vitest';

import { BuildError } from '../build-error.ts';
import type { Registry } from './open-registry.ts';
import { readImage } from './read-image.ts';
import { type Changes, pretendImage } from './test/pretend-image.ts';

// Whatever is not known exactly is refused, each with a reason of its own. What Docker reads in
// another way is tried in `compare-image.test.ts`.

const layer = pretendImage.layerOf([{ name: 'flux/' }]);
const oneImage = 'application/vnd.oci.image.manifest.v1+json';

const registryOf = (changes: Changes, type = oneImage, layers = [layer]): Registry => {
  const { manifests, blobs } = pretendImage.tagged('the-tag', layers, { User: 'x' }, changes);
  const [bytes = Buffer.alloc(0)] = manifests.values();
  return {
    manifest: () => Promise.resolve({ digest: pretendImage.digestOf(bytes), type, bytes }),
    blob: (digest) => Promise.resolve(blobs.get(digest) ?? Buffer.alloc(0)),
  };
};

const read = (changes: Changes = {}, type?: string, layers?: Buffer[]) =>
  readImage(registryOf(changes, type, layers), 'the-tag');

test('an image is given with its settings and its layers, unpacked', async () => {
  const image = await read();
  expect(image.settings).toEqual({ User: 'x' });
  expect(image.layers).toEqual([pretendImage.digestOf(layer)]);
  expect(await image.unpack()).toEqual([layer]);
});

const change =
  (from: RegExp | string, to: string) =>
  (text: string): string => {
    expect(text).toMatch(from);
    return text.replace(from, to);
  };

const notOne = /not the manifest of one image/u;
const unclear = /does not say clearly which layers it has/u;
const list = 'application/vnd.oci.image.index.v1+json';

test.each<[string, Changes, RegExp]>([
  ['another version of the manifest', { manifest: change('ion": 2', 'ion": 1') }, notOne],
  ['a manifest that says it is a list', { manifest: change(oneImage, list) }, notOne],
  ['a config of another kind', { manifest: change('config.v1', 'other.v1') }, /of a kind that/u],
  [
    'a layer of another kind',
    { manifest: change('tar+gzip', 'tar+zstd') },
    /A layer in the manifest is of a kind that is not known/u,
  ],
  ['a layer that has no size', { manifest: change(/"size": \d+\n/u, '"size": "1"\n') }, /kind/u],
  ['a hash of another kind', { manifest: change('"sha256:', '"sha512:') }, /has a hash of a kind/u],
  ['a hash of another kind in the config', { config: change('"sha256:', '"md5:') }, /hash of a/u],
  [
    'a name that is missing',
    { config: change(/"created":"[^"]+","history"/u, '"history"') },
    /known: created/u,
  ],
  ['another system', { config: change('"os":"linux"', '"os":"windows"') }, /not one for linux/u],
  ['something else than layers', { config: change('"type":"layers"', '"type":"x"') }, unclear],
  [
    'a step too few in its history',
    { config: change(/"history":\[.*?\]/u, '"history":[]') },
    unclear,
  ],
  [
    'a step that both made a layer and did not',
    { config: change('"comment"', '"empty_layer":false,"comment"') },
    /A step in the history of the image is not/u,
  ],
  [
    'a step that made none, for the only layer',
    { config: change(/"comment":"pretend"/u, '"comment":"pretend","empty_layer":true') },
    unclear,
  ],
  [
    'a list where fields belong',
    { config: change(/"rootfs":\{.*\}\}$/u, '"rootfs":[]}') },
    /not what/u,
  ],
  [
    'no list where one belongs',
    { config: change(/"history":\[.*?\]/u, '"history":{}') },
    /not what/u,
  ],
  [
    'fewer layers than it says',
    { manifest: change(/"layers": \[[^]*\]/u, '"layers": []') },
    /does not say which layers/u,
  ],
])('%s is refused', async (_, changes, why) => {
  await expect(read(changes)).rejects.toThrow(why);
  await expect(read(changes)).rejects.toThrow(BuildError);
});

test('one that the registry hands out as something else is refused', async () => {
  await expect(read({}, list)).rejects.toThrow(notOne);
});

test('one without any layer is refused', async () => {
  await expect(read({}, oneImage, [])).rejects.toThrow(/does not say which layers/u);
});

test('a name that the manifest may have besides has to be allowed', async () => {
  const registry = registryOf({ manifest: change('"layers"', '"annotations": {},\n  "layers"') });
  await expect(readImage(registry, 'the-tag')).rejects.toThrow('not known: annotations');
  expect((await readImage(registry, 'the-tag', ['annotations'])).layers).toHaveLength(1);
});
