import { createHash } from 'node:crypto';
import { assert, expect, test } from 'vitest';

import examples from '../../test/fixtures/release/examples.json' with { type: 'json' };
import reserved from '../../test/fixtures/release/reserved-names.json' with { type: 'json' };
import { madeRelease } from '../../test/made-release.ts';
import { isFileOf } from './is-file-of.ts';
import type { ReleaseManifest } from './read-manifest.ts';
import { trustedKeys } from './trusted-keys.ts';
import { type VerifiedRelease, verifyRelease } from './verify-release.ts';

const { bytesOf, testKey, signed, signedText } = madeRelease;

interface Example {
  readonly manifest: string;
  readonly signature: string;
  readonly version: string;
  readonly spacesAfter?: number;
}

const readExample = (example: Example, key = examples.key): VerifiedRelease =>
  verifyRelease({
    manifest: bytesOf(example.manifest + ' '.repeat(example.spacesAfter ?? 0)),
    signature: bytesOf(example.signature),
    version: example.version,
    keys: [key],
  });

const saysOf = (read: VerifiedRelease): string => (read.ok ? 'release' : read.refusal);

const manifestOf = (read: VerifiedRelease): ReleaseManifest => {
  if (!read.ok) throw new TypeError(read.refusal);
  return read.manifest;
};

const changedAt = (bytes: Uint8Array, at: number): Uint8Array =>
  bytes.map((byte, index) => (index === at ? byte ^ 1 : byte));

test.each(examples.examples)('reads as it should: $name', (example) => {
  expect(saysOf(readExample(example))).toBe(example.reads);
});

test.each(reserved.examples)('reads as it should: $name', (example) => {
  expect(saysOf(readExample(example, reserved.key))).toBe(example.reads);
});

// ADR 0069, point 7: a box does not know what a later release adds, but holds it to the manifest too.
test('a file that this version does not know is held against its size and hash like the others', () => {
  const { key, trusted } = testKey();
  const added = bytesOf('later');
  const { files, ...about } = JSON.parse(
    new TextDecoder().decode(signed(key).manifest),
  ) as ReleaseManifest;
  const later = {
    name: 'later.mjs',
    size: added.length,
    sha256: createHash('sha256').update(added).digest('hex'),
  };
  const text = JSON.stringify({ ...about, files: [...files, later] });
  const manifest = manifestOf(
    verifyRelease({ ...signedText(key, text), version: '3.0.0-rc.2', keys: [trusted] }),
  );
  expect(isFileOf(manifest, 'later.mjs', added)).toBe(true);
  expect(isFileOf(manifest, 'later.mjs', bytesOf('later!'))).toBe(false);
  expect(isFileOf(manifest, 'later.mjs', bytesOf('Later'))).toBe(false);
});

test('gives what the manifest says, and its files are held against it', () => {
  const [manifest] = examples.examples.slice(0, 1).map((one) => manifestOf(readExample(one)));
  assert(manifest !== undefined);
  expect(manifest).toMatchObject({
    product: 'fluxd',
    version: '3.0.0-rc.2',
    commit: madeRelease.toMake.commit,
    date: '2027-01-31T12:00:00Z',
    rcFormat: 1,
    node: '24.11.0',
  });
  for (const [name, text] of Object.entries(examples.files)) {
    expect(isFileOf(manifest, name, bytesOf(text))).toBe(true);
    expect(isFileOf(manifest, name, bytesOf(`${text} `))).toBe(false);
    expect(isFileOf(manifest, name, bytesOf(text.toUpperCase()))).toBe(false);
  }
  expect(isFileOf(manifest, 'another.mjs', bytesOf(''))).toBe(false);
});

test('takes a release that any one of the keys has signed, so the spare can stand in', () => {
  const live = testKey();
  const spare = testKey();
  const release = { ...signed(spare.key), version: '3.0.0-rc.2' };
  expect(verifyRelease({ ...release, keys: [live.trusted, spare.trusted] }).ok).toBe(true);
  expect(verifyRelease({ ...release, keys: [live.trusted] }).ok).toBe(false);
});

test('refuses every release without a key', () => {
  const release = signed(testKey().key);
  expect(verifyRelease({ ...release, version: '3.0.0-rc.2', keys: [] })).toEqual({
    ok: false,
    refusal: 'bad_signature',
  });
});

test('refuses a manifest of which any one byte was changed', () => {
  const { key, trusted } = testKey();
  const { manifest, signature } = signed(key);
  const release = { signature, version: '3.0.0-rc.2', keys: [trusted] };
  const refusals = new Set(
    [...manifest.keys()].map((at) =>
      saysOf(verifyRelease({ ...release, manifest: changedAt(manifest, at) })),
    ),
  );
  expect([...refusals]).toEqual(['bad_signature']);
});

test('refuses a signed manifest that begins with a byte order mark', () => {
  const { key, trusted } = testKey();
  const good = new TextDecoder().decode(signed(key).manifest);
  const marked = signedText(key, `\uFEFF${good}`);
  expect(verifyRelease({ ...marked, version: '3.0.0-rc.2', keys: [trusted] })).toEqual({
    ok: false,
    refusal: 'malformed',
  });
});

test('a build trusts three keys, and no key of a test', () => {
  expect(new Set(trustedKeys).size).toBe(3);
  const release = signed(testKey().key);
  expect(verifyRelease({ ...release, version: '3.0.0-rc.2', keys: trustedKeys })).toEqual({
    ok: false,
    refusal: 'bad_signature',
  });
});
