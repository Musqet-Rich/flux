import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

import type { Stored } from './pretend-registry.ts';

export interface PretendEntry {
  readonly name: string;
  // What follows the header. A folder has nothing there, if it is an honest one.
  readonly text?: string;
  readonly type?: string;
  readonly mode?: number;
  readonly user?: number;
  readonly group?: number;
  // Written over the finished header at this place, with a sum that is right again.
  readonly odd?: readonly [number, string];
}

// Changes the text of the manifest or the config before it is stored, as somebody else could.
export interface Changes {
  readonly config?: (text: string) => string;
  readonly manifest?: (text: string) => string;
  readonly architecture?: string;
}

const digestOf = (bytes: Uint8Array): string =>
  `sha256:${createHash('sha256').update(bytes).digest('hex')}`;

const octal = (value: number, length: number): string =>
  `${value.toString(8).padStart(length - 1, '0')}\0`;

const headerOf = ({ name, text = '', type, mode, user = 0, group = 0, odd }: PretendEntry) => {
  const isFolder = name.endsWith('/');
  const header = Buffer.alloc(512);
  header.write(name, 0);
  header.write(octal(mode ?? (isFolder ? 0o755 : 0o644), 8), 100);
  header.write(octal(user, 8) + octal(group, 8), 108);
  header.write(octal(Buffer.byteLength(text), 12) + octal(1_700_000_000, 12), 124);
  header.write(`        ${type ?? (isFolder ? '5' : '0')}`, 148);
  header.write('ustar\u000000', 257);
  header.write(octal(0, 8) + octal(0, 8), 329);
  if (odd !== undefined) header.write(odd[1], odd[0]);
  const sum = header.reduce((all, byte) => all + byte, 0);
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return header;
};

// A tar file, byte for byte as Docker writes one.
const layerOf = (entries: readonly PretendEntry[]): Buffer =>
  Buffer.concat([
    ...entries.flatMap((entry) => {
      const { text = '' } = entry;
      const bytes = Buffer.alloc(Math.ceil(Buffer.byteLength(text) / 512) * 512);
      bytes.write(text);
      return [headerOf(entry), bytes];
    }),
    Buffer.alloc(1024),
  ]);

const type = (what: string): string => `application/vnd.oci.image.${what}`;
const same = (text: string): string => text;

const json = (value: unknown, spaces = 0): string =>
  JSON.stringify(value, undefined, spaces)
    .replaceAll('&', String.raw`\u0026`)
    .replaceAll('<', String.raw`\u003c`)
    .replaceAll('>', String.raw`\u003e`);

// The same manifest in Docker's own form, as `docker push` writes it with the older store of images.
const inDockersForm = (text: string): string =>
  text
    .replaceAll(type('manifest.v1+json'), 'application/vnd.docker.distribution.manifest.v2+json')
    .replaceAll(type('config.v1+json'), 'application/vnd.docker.container.image.v1+json')
    .replaceAll(type('layer.v1.tar+gzip'), 'application/vnd.docker.image.rootfs.diff.tar.gzip')
    .replaceAll(/^ +/gmu, (spaces) => ' '.repeat((spaces.length / 2) * 3));

const storedAs = (mediaType: string, bytes: Uint8Array) => ({
  mediaType,
  digest: digestOf(bytes),
  size: bytes.length,
});

const imageOf = (
  layers: readonly Uint8Array[],
  settings: unknown,
  { config: ofConfig = same, manifest: ofManifest = same, architecture = 'amd64' }: Changes = {},
) => {
  const packed = layers.map((layer) => gzipSync(layer));
  const created = '2027-01-31T12:00:00Z';
  const config = Buffer.from(
    ofConfig(
      json({
        architecture,
        config: settings,
        created,
        history: layers.map(() => ({ created, created_by: 'COPY', comment: 'pretend' })),
        os: 'linux',
        rootfs: { type: 'layers', diff_ids: layers.map((layer) => digestOf(layer)) },
      }),
    ),
  );
  const manifest = Buffer.from(
    ofManifest(
      json(
        {
          schemaVersion: 2,
          mediaType: type('manifest.v1+json'),
          config: storedAs(type('config.v1+json'), config),
          layers: packed.map((layer) => storedAs(type('layer.v1.tar+gzip'), layer)),
        },
        2,
      ),
    ),
  );
  return {
    manifest,
    blobs: new Map([config, ...packed].map((blob) => [digestOf(blob), blob] as const)),
  };
};

// Small images: what a registry has of them.
export const pretendImage = {
  digestOf,
  layerOf,
  inDockersForm,
  // One image under a tag, as the workflow pushes it.
  tagged: (
    tag: string,
    layers: readonly Uint8Array[],
    settings: unknown,
    changes?: Changes,
  ): Stored => {
    const { manifest, blobs } = imageOf(layers, settings, changes);
    return { manifests: new Map([[tag, manifest]]), blobs };
  },
  // A base for more than one kind of machine, by the digest of its list.
  base: (layers: readonly Uint8Array[], settings: unknown): { digest: string; stored: Stored } => {
    const { manifest, blobs } = imageOf(layers, settings);
    const list = Buffer.from(
      JSON.stringify({
        schemaVersion: 2,
        mediaType: type('index.v1+json'),
        manifests: [
          {
            digest: digestOf(Buffer.from('other')),
            platform: { os: 'linux', architecture: 'arm64' },
          },
          { digest: digestOf(manifest), platform: { os: 'linux', architecture: 'amd64' } },
        ],
      }),
    );
    const manifests = new Map([list, manifest].map((one) => [digestOf(one), one] as const));
    return { digest: digestOf(list), stored: { manifests, blobs } };
  },
};
