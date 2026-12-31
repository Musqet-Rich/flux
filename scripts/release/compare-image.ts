import { isDeepStrictEqual } from 'node:util';

import { BuildError } from '../build-error.ts';
import { jsonAt } from './json-at.ts';
import { NoAnswer } from './no-answer.ts';
import type { Registry } from './open-registry.ts';
import { type ImageContent, readImage } from './read-image.ts';
import { type LayerEntry, readLayer } from './read-layer.ts';
import { relayImageSettings } from './relay-image-settings.ts';

export interface ImageComparison {
  readonly image: Registry;
  // A tag or a digest.
  readonly reference: string;
  readonly base: Registry;
  // The digest in the Dockerfile.
  readonly baseDigest: string;
  // What the relay that was built here says at `/healthz`.
  readonly build: { readonly version: string; readonly commit: string };
  // What was built here, by its path in the image, such as `flux/relay/relay.mjs`.
  readonly files: ReadonlyMap<string, Uint8Array>;
}

// The base is pinned by its digest, so if it cannot be read, that says nothing about the image.
const readBase = async ({ base, baseDigest }: ImageComparison): Promise<ImageContent> => {
  try {
    const { bytes } = await base.manifest(baseDigest);
    const list = jsonAt(JSON.parse(new TextDecoder().decode(bytes)), 'manifests');
    const images: unknown[] = Array.isArray(list) ? list : [];
    const one = images.find(
      (entry) =>
        jsonAt(entry, 'platform', 'os') === 'linux' &&
        jsonAt(entry, 'platform', 'architecture') === 'amd64',
    );
    const digest = jsonAt(one, 'digest');
    if (typeof digest !== 'string') throw new BuildError('It has no image for linux/amd64.');
    return await readImage(base, digest, ['annotations']);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    throw new NoAnswer(`The base of the image cannot be read. ${why}`);
  }
};

const foldersOf = (names: Iterable<string>): Set<string> =>
  new Set(
    [...names].flatMap((name) => {
      const parts = name.split('/');
      return parts.slice(1).map((_, index) => `${parts.slice(0, index + 1).join('/')}/`);
    }),
  );

// Every entry has to be one that the build explains, and belong to root, who alone may write it.
const compareFiles = (found: readonly LayerEntry[], files: ImageComparison['files']): void => {
  const folders = foldersOf(files.keys());
  const missing = new Set(files.keys());
  for (const { name, isFolder, mode, user, group, bytes } of found) {
    if (user !== 0 || group !== 0 || mode !== (isFolder ? 0o755 : 0o644)) {
      throw new BuildError(`${name} in the image belongs to another, or others may write it.`);
    }
    if (isFolder && folders.has(name)) continue;
    const built = isFolder ? undefined : files.get(name);
    if (built === undefined || Buffer.compare(built, bytes) !== 0) {
      throw new BuildError(`${name} in the image is not from this build.`);
    }
    if (!missing.delete(name)) throw new BuildError(`${name} is in the image twice.`);
  }
  if (missing.size > 0) throw new BuildError(`Not in the image: ${[...missing].join(', ')}.`);
};

// Holds the relay's image at the registry against its pinned base and what was built here: every
// layer, the settings, and the version and commit in its labels. The image is only read and never
// started, so it needs no Docker. Gives the digest that all this is true of.
export const compareImage = async (options: ImageComparison): Promise<string> => {
  const { image, reference, build, files } = options;
  const [ours, base] = await Promise.all([readImage(image, reference), readBase(options)]);
  const own = ours.layers.length - base.layers.length;
  if (own < 1 || !isDeepStrictEqual(ours.layers.slice(0, -own), base.layers)) {
    throw new BuildError('The image is not made on the base that the Dockerfile names.');
  }
  if (!isDeepStrictEqual(ours.settings, relayImageSettings(base.settings, build))) {
    throw new BuildError(
      `The settings or labels of the image are not those of ${build.version}, ${build.commit}:\n` +
        JSON.stringify(ours.settings, undefined, 2),
    );
  }
  const layers = await ours.unpack();
  compareFiles(
    layers.slice(-own).flatMap((layer) => readLayer(layer)),
    files,
  );
  return ours.digest;
};
