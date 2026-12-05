import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { FetchFn, FetchResponse } from '../src/update/fetch-release.ts';
import { signManifest } from '../src/update/sign-manifest.ts';

// A release signed with a key made for the test run, served by a fake fetch, for tests of the
// self-update path (ADR 0022) that must not touch the network: `assets` builds a release's five
// assets by filename (`mutate` tampers a file's served bytes without changing the signed hash),
// `fetch` serves them, `trusted` is the key set that verifies them, and `distDir` makes an
// install directory holding the old bundle.

const enc = (text: string): Uint8Array => new TextEncoder().encode(text);
const bundle = ['index.mjs', 'flux-mcp.mjs', 'flux-pi-extension.mjs'];

const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const trusted = [publicKey.export({ type: 'spki', format: 'pem' })];

const assets = (
  version: string,
  mutate: (files: Map<string, Uint8Array>) => void = () => {},
): Map<string, Uint8Array> => {
  const inputs = bundle.map((name) => ({ name, bytes: enc(`new ${name}`) }));
  const signed = signManifest(inputs, version, privateKey);
  const served = new Map<string, Uint8Array>(inputs.map((f) => [f.name, f.bytes]));
  mutate(served);
  served.set('manifest.json', signed.manifest);
  served.set('manifest.json.sig', enc(`${Buffer.from(signed.signature).toString('base64')}\n`));
  return served;
};

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => new Uint8Array(bytes).buffer;

const fetch =
  (served: Map<string, Uint8Array>): FetchFn =>
  (url) => {
    const name = url.slice(url.lastIndexOf('/') + 1);
    const bytes = served.get(name);
    const response: FetchResponse =
      bytes === undefined
        ? { ok: false, arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)) }
        : { ok: true, arrayBuffer: () => Promise.resolve(toArrayBuffer(bytes)) };
    return Promise.resolve(response);
  };

const distDir = async (): Promise<string> => {
  const dir = await mkdtemp(join(tmpdir(), 'flux-dist-'));
  await Promise.all(bundle.map((name) => writeFile(join(dir, name), enc(`old ${name}`))));
  return dir;
};

export const signedRelease = { enc, bundle, trusted, assets, fetch, distDir };
