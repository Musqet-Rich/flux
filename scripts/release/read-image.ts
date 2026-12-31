import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

import { BuildError } from '../build-error.ts';
import { exactJson } from './exact-json.ts';
import { manifestForms } from './manifest-forms.ts';
import type { Registry, StoredManifest } from './open-registry.ts';

export interface ImageContent {
  readonly digest: string;
  readonly settings: unknown;
  // The hash of each layer as it is unpacked, from the lowest up.
  readonly layers: readonly string[];
  // Loads them all, each held against its hash.
  readonly unpack: () => Promise<Uint8Array[]>;
}

interface Part {
  readonly digest: string;
  readonly size: number;
  readonly isPacked: boolean;
}

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// It has to have these names, spelled so, and no others but those that are allowed too. Docker takes
// a name in capitals for the same one, so one that is not known is never passed over.
const fieldsOf = (
  value: unknown,
  what: string,
  names: readonly string[],
  allowed: readonly string[] = [],
): Fields => {
  if (!isFields(value)) throw new BuildError(`${what} is not what Docker writes there.`);
  const there = Object.keys(value);
  const odd = [
    ...names.filter((name) => !there.includes(name)),
    ...there.filter((name) => ![...names, ...allowed].includes(name)),
  ];
  if (odd.length === 0) return value;
  throw new BuildError(`${what} has fields that are missing or not known: ${odd.join(', ')}.`);
};

const listOf = (value: unknown, what: string): unknown[] => {
  if (Array.isArray(value)) return value;
  throw new BuildError(`${what} is not what Docker writes there.`);
};

const hashOf = (value: unknown, what: string): string => {
  if (typeof value === 'string' && /^sha256:[\da-f]{64}$/u.test(value)) return value;
  throw new BuildError(`${what} has a hash of a kind that is not known here.`);
};

// `types` are the kinds that it may be of, each with whether it is packed.
const partOf = (value: unknown, what: string, types: ReadonlyMap<unknown, boolean>): Part => {
  const { mediaType, digest, size } = fieldsOf(value, what, ['mediaType', 'digest', 'size']);
  const isPacked = types.get(mediaType);
  if (isPacked === undefined || typeof size !== 'number') {
    throw new BuildError(`${what} is of a kind that is not known here.`);
  }
  return { digest: hashOf(digest, what), size, isPacked };
};

// What the registry says it is decides on the form, and all of it has to be of that one.
const partsIn = ({ type, bytes }: StoredManifest, allowed: readonly string[]) => {
  const what = 'The manifest of the image';
  const notOne = 'This is not the manifest of one image.';
  const form = manifestForms.find(({ manifest }) => manifest === type);
  if (form === undefined) throw new BuildError(notOne);
  const names = ['schemaVersion', 'mediaType', 'config', 'layers'];
  const manifest = fieldsOf(exactJson(bytes, what, form.indents), what, names, allowed);
  if (manifest['schemaVersion'] !== 2 || manifest['mediaType'] !== type) {
    throw new BuildError(notOne);
  }
  const ofConfig = new Map([[form.config, false]]);
  return {
    config: partOf(manifest['config'], 'The config in the manifest', ofConfig),
    layers: listOf(manifest['layers'], what).map((layer) =>
      partOf(layer, 'A layer in the manifest', form.layers),
    ),
  };
};

const stepFields = ['created', 'created_by', 'comment', 'empty_layer'];

// Whether this step of the history made a layer.
const madeLayer = (step: unknown): boolean => {
  const what = 'A step in the history of the image';
  const { empty_layer: isEmpty } = fieldsOf(step, what, [], stepFields);
  if (isEmpty === undefined || isEmpty === true) return isEmpty === undefined;
  throw new BuildError(`${what} is not what Docker writes there.`);
};

const contentIn = (bytes: Uint8Array): { settings: unknown; layers: string[] } => {
  const what = 'The config of the image';
  const names = ['architecture', 'config', 'created', 'history', 'os', 'rootfs'];
  const config = fieldsOf(exactJson(bytes, what), what, names);
  if (config['os'] !== 'linux' || config['architecture'] !== 'amd64') {
    throw new BuildError('The image is not one for linux/amd64.');
  }
  const { type, diff_ids: hashes } = fieldsOf(config['rootfs'], what, ['type', 'diff_ids']);
  const layers = listOf(hashes, what).map((hash) => hashOf(hash, what));
  const made = listOf(config['history'], what).filter((step) => madeLayer(step));
  if (type !== 'layers' || made.length !== layers.length) {
    throw new BuildError(`${what} does not say clearly which layers it has.`);
  }
  return { settings: config['config'], layers };
};

const loadPart = async (registry: Registry, { digest, size }: Part): Promise<Uint8Array> => {
  const bytes = await registry.blob(digest);
  if (bytes.length === size) return bytes;
  throw new BuildError(`${digest} has not the size that the image says.`);
};

const unzip = (bytes: Uint8Array): Uint8Array => {
  try {
    return gunzipSync(bytes, { maxOutputLength: 2 ** 30 });
  } catch {
    throw new BuildError('A layer of the image cannot be unpacked.');
  }
};

const unpackPart = async (registry: Registry, part: Part, hash = ''): Promise<Uint8Array> => {
  const bytes = await loadPart(registry, part);
  const plain = part.isPacked ? unzip(bytes) : bytes;
  if (`sha256:${createHash('sha256').update(plain).digest('hex')}` !== hash) {
    throw new BuildError('A layer of the image is not the one that the image names.');
  }
  return plain;
};

// Reads one image for linux/amd64 by its tag or digest, only in a form in which Docker writes it:
// whatever is not known here exactly is refused, never passed over. `allowed` are names that its
// manifest may have besides.
export const readImage = async (
  registry: Registry,
  reference: string,
  allowed: readonly string[] = [],
): Promise<ImageContent> => {
  const stored = await registry.manifest(reference);
  const parts = partsIn(stored, allowed);
  const { settings, layers } = contentIn(await loadPart(registry, parts.config));
  if (layers.length === 0 || layers.length !== parts.layers.length) {
    throw new BuildError('The image does not say which layers it has.');
  }
  return {
    digest: stored.digest,
    settings,
    layers,
    unpack: () =>
      Promise.all(parts.layers.map((part, index) => unpackPart(registry, part, layers[index]))),
  };
};
