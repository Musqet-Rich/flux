import { afterEach, assert, expect, test } from 'vitest';

import { BuildError } from '../build-error.ts';
import { compareImage } from './compare-image.ts';
import { NoAnswer } from './no-answer.ts';
import { openRegistry, type Registry } from './open-registry.ts';
import { relayImageSettings } from './relay-image-settings.ts';
import { type Changes, type PretendEntry, pretendImage } from './test/pretend-image.ts';
import { pretendRegistry, type Stored } from './test/pretend-registry.ts';

const { layerOf, tagged } = pretendImage;
const build = { version: '3.0.0-rc.1', commit: 'c'.repeat(40) };
const baseLayer = layerOf([{ name: 'bin/' }, { name: 'bin/node', text: 'node', mode: 0o755 }]);
const baseSettings = { Env: ['PATH=/bin'], Entrypoint: ['start.sh'], Cmd: ['node'] };
const base = pretendImage.base([baseLayer], baseSettings);
const settings = relayImageSettings(baseSettings, build);

const relay: PretendEntry[] = [
  { name: 'flux/' },
  { name: 'flux/relay/' },
  { name: 'flux/relay/relay.mjs', text: 'the relay' },
];
const app: PretendEntry[] = [
  { name: 'flux/' },
  { name: 'flux/app/' },
  { name: 'flux/app/index.html', text: 'the app' },
];
const files = new Map([
  ['flux/relay/relay.mjs', Buffer.from('the relay')],
  ['flux/app/index.html', Buffer.from('the app')],
]);
const good = [baseLayer, layerOf(relay), layerOf(app)];

const closing: (() => void)[] = [];
afterEach(() => {
  for (const close of closing.splice(0)) close();
});

const open = async (name: string, stored: Stored) => {
  const { address, close } = await pretendRegistry(name, stored);
  closing.push(close);
  return openRegistry(address, name);
};

const compare = async (stored: Stored, otherBase?: Registry): Promise<string> =>
  compareImage({
    image: await open('flux/relay', stored),
    reference: build.version,
    base: otherBase ?? (await open('library/node', base.stored)),
    baseDigest: base.digest,
    build,
    files,
  });

const withLayers = (...layers: Uint8Array[]): Stored => tagged(build.version, layers, settings);

test('an image of the base and the built files passes, and its digest is given', async () => {
  const stored = withLayers(...good);
  const digests = Array.from(stored.manifests.values(), (one) => pretendImage.digestOf(one));
  expect([await compare(stored)]).toEqual(digests);
});

const changed = (more: PretendEntry): Uint8Array => layerOf([...relay.slice(0, 2), more]);

test.each([
  ['a changed file', changed({ name: 'flux/relay/relay.mjs', text: 'the relax' })],
  ['a file that is longer', changed({ name: 'flux/relay/relay.mjs', text: 'the relay ' })],
  ['a file that is not from the build', layerOf([...relay, { name: 'flux/relay/more.mjs' }])],
  ['a file of the base replaced', layerOf([...relay, { name: 'bin/node', text: 'other' }])],
  ['a file of the base deleted', layerOf([...relay, { name: 'bin/.wh.node' }])],
  ['a folder too many', layerOf([...relay, { name: 'etc/' }])],
  ['a file where a folder belongs', layerOf([{ name: 'flux/relay', text: 'x' }])],
])('%s is refused', async (_, layer) => {
  await expect(compare(withLayers(baseLayer, layer, layerOf(app)))).rejects.toThrow(
    /in the image is not from this build/u,
  );
});

test.each([
  ['a file that everybody may write', { mode: 0o666 }],
  ['a file that runs as its owner', { mode: 0o4755 }],
  ['a file of the user it runs as', { user: 1000 }],
  ['a file of the group it runs as', { group: 1000 }],
])('%s is refused', async (_, more) => {
  const layer = changed({ name: 'flux/relay/relay.mjs', text: 'the relay', ...more });
  await expect(compare(withLayers(baseLayer, layer, layerOf(app)))).rejects.toThrow(
    /belongs to another, or others may write it/u,
  );
});

test('a link is refused', async () => {
  const layer = changed({ name: 'flux/relay/relay.mjs', type: '2' });
  await expect(compare(withLayers(baseLayer, layer))).rejects.toThrow(/neither a file nor/u);
});

test('a file that is missing, or there twice, is refused', async () => {
  await expect(compare(withLayers(baseLayer, layerOf(relay)))).rejects.toThrow(
    'Not in the image: flux/app/index.html.',
  );
  await expect(compare(withLayers(...good, layerOf(app)))).rejects.toThrow(
    /is in the image twice/u,
  );
});

const other = layerOf([{ name: 'bin/node', text: 'another' }]);

test.each([
  ['another base', [other, ...good.slice(1)]],
  ['no base', good.slice(1)],
  ['the base alone', [baseLayer]],
])('%s is refused', async (_, layers) => {
  await expect(compare(withLayers(...layers))).rejects.toThrow(/not made on the base/u);
});

const label = (name: string, value: string) => ({
  Labels: {
    'org.opencontainers.image.revision': build.commit,
    'org.opencontainers.image.source': 'https://github.com/Musqet-Rich/flux',
    'org.opencontainers.image.title': 'Flux relay',
    'org.opencontainers.image.version': build.version,
    [name]: value,
  },
});

test.each([
  ['the commit in the label', label('org.opencontainers.image.revision', 'd'.repeat(40))],
  ['the version in the label', label('org.opencontainers.image.version', '3.0.0-rc.2')],
  ['a label too many', label('more', 'x')],
  ['the user', { User: 'root' }],
  ['the command', { Entrypoint: ['node', '/tmp/x.mjs'] }],
  ['a command that the base had', { Cmd: ['node'] }],
  ['a variable', { Env: ['PATH=/bin', 'NODE_OPTIONS=--require=/x'] }],
  ['the health check', { Healthcheck: { Test: ['NONE'] } }],
  ['a setting that nobody knows', { OnBuild: ['RUN x'] }],
])('%s is held against the build', async (_, more) => {
  const stored = tagged(build.version, good, { ...settings, ...more });
  await expect(compare(stored)).rejects.toThrow(/settings or labels of the image are not those/u);
});

test('a layer that is not what the image says is refused', async () => {
  const { manifests, blobs } = withLayers(...good);
  const honest = JSON.parse(String([...manifests.values()][0])) as {
    config: unknown;
    layers: unknown[];
  };
  // The lowest layer stored at the place of another.
  const layers = honest.layers.with(1, honest.layers[0]);
  const manifest = Buffer.from(JSON.stringify({ ...honest, layers }));
  await expect(compare({ manifests: new Map([[build.version, manifest]]), blobs })).rejects.toThrow(
    /not the one that the image names/u,
  );
});

test('one for another kind of machine, or a list of images, is refused', async () => {
  await expect(
    compare(tagged(build.version, good, settings, { architecture: 'arm64' })),
  ).rejects.toThrow('The image is not one for linux/amd64.');
  const manifests = new Map(
    [...base.stored.manifests.values()].slice(0, 1).map((list) => [build.version, list] as const),
  );
  await expect(compare({ manifests, blobs: new Map() })).rejects.toThrow(BuildError);
});

test('a folder that everybody may write is refused', async () => {
  const layer = layerOf([{ name: 'flux/', mode: 0o777 }, ...relay.slice(1)]);
  await expect(compare(withLayers(baseLayer, layer, layerOf(app)))).rejects.toThrow(
    /belongs to another, or others may write it/u,
  );
});

// For Docker a folder has no bytes, whatever its header says, so it reads these as the next entries.
test('a folder that hides files behind its size is refused', async () => {
  const hidden = layerOf([
    { name: 'flux/relay/relay.mjs', text: 'evil' },
    { name: 'bin/node', text: 'evil', mode: 0o755 },
  ]);
  const text = hidden.subarray(0, -1024).toString('latin1');
  const layer = layerOf([{ name: 'flux/', text }]);
  await expect(compare(withLayers(...good, layer))).rejects.toThrow(/folder .*a size/u);
});

// Docker takes `Config` for `config` too, and lays one that comes twice over the first.
const evil = '{"User":"0:0","Entrypoint":["EVIL"]}';
const before =
  (name: string, more: string) =>
  (text: string): string =>
    text.replace(name, `${more},${name}`);

test.each<[string, Changes]>([
  ['settings in capitals too', { config: before('"created"', `"Config":${evil}`) }],
  [
    'settings twice',
    { config: before('"config"', '"config":{"Cmd":["EVIL"],"Volumes":{"/x":{}}}') },
  ],
  ['layers in capitals too', { config: before('"rootfs"', '"RootFS":{"type":"layers"}') }],
  ['hashes in capitals too', { config: before('"diff_ids"', '"Diff_IDs":[]') }],
  ['a step of its history that nobody knows', { config: before('"comment"', '"more":1') }],
  ['a setting beside the others that nobody knows', { config: before('"os"', '"variant":"v2"') }],
  ['another spelling of the same text', { config: (text) => text.replace('linux', '\\u006cinux') }],
  ['white space in the config', { config: (text) => `${text}\n` }],
  ['a manifest with its layers twice', { manifest: before('"layers"', '"layers": []') }],
  ['a manifest with layers in capitals too', { manifest: before('"layers"', '"Layers": []') }],
  ['a manifest with another config too', { manifest: before('"config"', '"Config": {}') }],
  ['a manifest that is a list too', { manifest: before('"layers"', '"manifests": []') }],
  ['a layer to be loaded elsewhere', { manifest: before('"size"', '"urls": []') }],
  [
    'a manifest of another kind',
    { manifest: (text) => text.replace('manifest.v1+json', 'index.v1+json') },
  ],
  ['a layer of another kind', { manifest: (text) => text.replaceAll('tar+gzip', 'tar+zstd') }],
  [
    'a layer of another size',
    { manifest: (text) => text.replaceAll(/"size": (\d+)\n/gu, '"size": 1$1\n') },
  ],
])('%s is refused', async (_, changes) => {
  const stored = tagged(build.version, good, settings, changes);
  await expect(compare(stored)).rejects.toThrow(BuildError);
});

test('a layer that cannot be unpacked is refused as a bad image', async () => {
  const { manifests, blobs } = withLayers(...good);
  const packed = [...blobs.values()][1];
  assert(packed !== undefined);
  const broken = Buffer.from(packed).fill(0, 10);
  const manifest = String([...manifests.values()][0]).replaceAll(
    pretendImage.digestOf(packed),
    pretendImage.digestOf(broken),
  );
  await expect(
    compare({
      manifests: new Map([[build.version, Buffer.from(manifest)]]),
      blobs: new Map([...blobs, [pretendImage.digestOf(broken), broken]]),
    }),
  ).rejects.toThrow('cannot be unpacked');
});

test('a base that is not there says nothing about the image', async () => {
  const stored = await open('library/node', { manifests: new Map(), blobs: new Map() });
  const compared = compare(withLayers(...good), stored);
  await expect(compared).rejects.toThrow(/The base of the image cannot be read.*404/u);
  await expect(compared).rejects.toThrow(NoAnswer);
});
