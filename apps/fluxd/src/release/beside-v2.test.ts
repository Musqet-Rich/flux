import { createHash, type KeyObject, sign, verify } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { madeRelease } from '../../test/made-release.ts';
import { type V2Verifier, v2Verifier } from '../../test/v2-verifier.ts';
import { signedBytes } from './signed-bytes.ts';
import { trustedKeys } from './trusted-keys.ts';
import { verifyRelease } from './verify-release.ts';

// Both versions trust the same keys, and the signed words keep their releases apart. So in each of
// these the key is one that both trust: V2's own code of 2.0.3 is given what V3 signed, and fluxd what
// V2 signed.

const { bytesOf, testKey, files, toMake, signed } = madeRelease;
const taken = join(import.meta.dirname, '..', '..', 'test', 'fixtures', 'v2-release');

const rawOf = (signature: Uint8Array): Uint8Array =>
  Buffer.from(Buffer.from(signature).toString(), 'base64');
const textOf = (signature: Uint8Array): Uint8Array =>
  bytesOf(`${Buffer.from(signature).toString('base64')}\n`);
const pemOf = (key: KeyObject): string => key.export({ type: 'pkcs8', format: 'pem' });

const v2Files: ReadonlyMap<string, Uint8Array> = new Map(
  ['index.mjs', 'flux-mcp.mjs', 'flux-pi-extension.mjs'].map((name) => [name, bytesOf(name)]),
);

// All that V3 says of a release, with any files, also those that no release of V3 may have.
const v3Manifest = (named: ReadonlyMap<string, Uint8Array>, version: string): Uint8Array =>
  bytesOf(
    `${JSON.stringify({
      ...toMake,
      product: 'fluxd',
      version,
      files: [...named].map(([name, bytes]) => ({
        name,
        size: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      })),
    })}\n`,
  );

const cases = [
  { names: "V3's files", named: files, version: '3.0.0-rc.2' },
  { names: "V3's files", named: files, version: '3.0.0' },
  { names: "V2's files", named: v2Files, version: '3.0.0-rc.2' },
  { names: "V2's files", named: v2Files, version: '3.0.0' },
  { names: "V2's files", named: v2Files, version: '2.9.0' },
];

let v2: V2Verifier;
beforeAll(async () => {
  v2 = await v2Verifier(afterAll);
});

describe('V2 is given a release of V3', () => {
  test.each(cases)('$version with $names: the signature is not over it', async (one) => {
    const { key, trusted } = testKey();
    const manifest = v3Manifest(one.named, one.version);
    const signature = sign(null, signedBytes(manifest), key);
    expect(await v2.verify({ manifest, signature }, one.named, [trusted])).toEqual({
      ok: false,
      reason: 'bad_signature',
    });
  });

  test.each(cases)('$version with $names and the words in front: no JSON', async (one) => {
    const { key, trusted } = testKey();
    // Served as the manifest is what was signed, so the signature is a good one.
    const manifest = signedBytes(v3Manifest(one.named, one.version));
    const signature = sign(null, manifest, key);
    expect(await v2.verify({ manifest, signature }, one.named, [trusted])).toEqual({
      ok: false,
      reason: 'malformed',
    });
  });

  test('a candidate as V3 makes it', async () => {
    const { key, trusted } = testKey();
    const { manifest, signature } = signed(key);
    expect(await v2.verify({ manifest, signature: rawOf(signature) }, files, [trusted])).toEqual({
      ok: false,
      reason: 'bad_signature',
    });
  });

  test('the same manifest is taken when V2 has signed it, so it is the words that count', async () => {
    const { key, trusted } = testKey();
    const manifest = v3Manifest(v2Files, '3.0.0');
    const signature = sign(null, manifest, key);
    expect(await v2.verify({ manifest, signature }, v2Files, [trusted])).toMatchObject({
      ok: true,
    });
  });
});

describe('fluxd is given a release of V2', () => {
  test.each(cases)('$version with $names', async (one) => {
    const { key, trusted } = testKey();
    const release = await v2.sign(one.named, one.version, pemOf(key));
    expect(await v2.verify(release, one.named, [trusted])).toEqual({
      ok: true,
      version: one.version,
    });
    const offered = { signature: textOf(release.signature), version: one.version, keys: [trusted] };
    for (const manifest of [release.manifest, signedBytes(release.manifest)]) {
      expect(verifyRelease({ ...offered, manifest })).toEqual({
        ok: false,
        refusal: 'bad_signature',
      });
    }
  });

  test('one that says all that a release of V3 says, signed as V2 signs', () => {
    const { key, trusted } = testKey();
    const { manifest } = signed(key);
    const signature = textOf(sign(null, manifest, key));
    expect(verifyRelease({ manifest, signature, version: '3.0.0-rc.2', keys: [trusted] })).toEqual({
      ok: false,
      refusal: 'bad_signature',
    });
  });

  test('2.0.3 as it was published, with the real keys', async () => {
    const [manifest, signature, code] = await Promise.all([
      readFile(join(taken, 'manifest.json.txt')),
      readFile(join(taken, 'manifest.json.sig.txt')),
      readFile(join(taken, 'trusted-keys.ts.txt'), 'utf8'),
    ]);
    expect(code.match(/-----BEGIN[^`]+/gu)).toEqual(trustedKeys);
    // The signature is good, over the manifest alone.
    expect(trustedKeys.some((key) => verify(null, manifest, key, rawOf(signature)))).toBe(true);
    expect(verifyRelease({ manifest, signature, version: '2.0.3', keys: trustedKeys })).toEqual({
      ok: false,
      refusal: 'bad_signature',
    });
  });
});
