import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';

import { madeRelease } from '../../test/made-release.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { readManifest } from '../release/read-manifest.ts';
import { trustedKeys } from '../release/trusted-keys.ts';
import { downloadRelease } from './download-release.ts';
import { findRelease } from './find-release.ts';
import { loadBytes } from './load-bytes.ts';

// What fluxd asks and whom it trusts if nobody gives it anything, as in a release. Nothing here leaves
// this computer: `fetch` is a stand-in.

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const taken = join(import.meta.dirname, '..', '..', 'test', 'fixtures', 'v2-release');
const { signal } = new AbortController();
const about = { running: '3.0.0-rc.1', highest: undefined, signal };
const api = 'https://api.github.com/repos/Musqet-Rich/flux/releases?per_page=50&page=1';
const files = 'https://github.com/Musqet-Rich/flux/releases/download/v3.0.0-rc.2';

// Answers every address with what is given for the end of its path.
const answering = (bodies: Readonly<Record<string, Uint8Array | string>>): string[] => {
  const asked: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    const url = input instanceof Request ? input.url : String(input);
    asked.push(url);
    const body = bodies[new URL(url).pathname.split('/').at(-1) ?? ''] ?? '';
    return Promise.resolve(new Response(Buffer.from(body)));
  });
  return asked;
};

const list = JSON.stringify([{ tag_name: 'v3.0.0-rc.2' }]);

test('no variable leads to another place or to another key', async () => {
  const { key, trusted } = madeRelease.testKey();
  for (const start of ['FLUX', 'FLUXD', 'GITHUB', 'GH']) {
    for (const end of ['RELEASE_REPO', 'REPO', 'REPOSITORY', 'API_URL', 'SERVER_URL', 'HOST']) {
      vi.stubEnv(`${start}_${end}`, 'http://127.0.0.1:1/elsewhere');
    }
    for (const end of ['TRUSTED_KEYS', 'RELEASE_KEY', 'KEYS'])
      vi.stubEnv(`${start}_${end}`, trusted);
  }
  const { manifest, signature } = madeRelease.signed(key);
  const asked = answering({
    releases: list,
    'manifest.json': manifest,
    'manifest.json.sig': signature,
  });
  // Loaded anew, so that they would find the variables from their first line on.
  vi.resetModules();
  const anew = await import('./find-release.ts');
  expect(await anew.findRelease(about)).toEqual({ ok: false, why: 'not_trusted' });
  expect(asked).toEqual([api, `${files}/manifest.json`, `${files}/manifest.json.sig`]);
});

test('the files come from the same place', async () => {
  const { key } = madeRelease.testKey();
  const signed = madeRelease.signed(key);
  const manifest = readManifest(signed.manifest);
  expect.assert(manifest !== undefined);
  const asked = answering(Object.fromEntries(madeRelease.files));
  const into = await tempFolder();
  const downloaded = await downloadRelease({ release: { manifest, signed }, into, signal });
  expect(downloaded.ok).toBe(true);
  expect(asked).toEqual([...madeRelease.files.keys()].map((name) => `${files}/${name}`));
});

test('goes on to another server with encryption, as GitHub sends one there for a file', async () => {
  const elsewhere = 'https://files.example/it';
  const fetched = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: elsewhere } }))
    .mockResolvedValueOnce(new Response('here'));
  const loaded = await loadBytes({ url: `${files}/it`, max: 10, within: 10_000, signal });
  expect(loaded).toEqual({ ok: true, bytes: Buffer.from('here') });
  expect(fetched.mock.calls.map(([url]) => url)).toEqual([
    new URL(`${files}/it`),
    new URL(elsewhere),
  ]);
});

test('does not go on to the same server without encryption', async () => {
  const fetched = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: 'http://github.com/it' } }),
    )
    .mockResolvedValueOnce(new Response('here'));
  const loaded = await loadBytes({ url: `${files}/it`, max: 10, within: 10_000, signal });
  expect(loaded).toEqual({ ok: false, why: 'unreachable' });
  expect(fetched).toHaveBeenCalledTimes(1);
});

// Each time the same piece with another byte in it, so whoever kept it has only the last one.
const byByte = (all: Uint8Array): ReadableStream<Uint8Array> => {
  const piece = new Uint8Array(1);
  let at = 0;
  const pull = (stream: ReadableStreamDefaultController<Uint8Array>): void => {
    if (at === all.length) {
      stream.close();
      return;
    }
    piece.set(all.subarray(at, at + 1));
    at += 1;
    stream.enqueue(piece);
  };
  return new ReadableStream({ pull }, { highWaterMark: 0 });
};

test('keeps no piece of an answer, however many there are', async () => {
  const all = Buffer.from('0123456789'.repeat(20_000));
  const body = byByte(all);
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response(body));
  const loaded = await loadBytes({ url: `${files}/it`, max: all.length, within: 60_000, signal });
  expect.assert(loaded.ok);
  expect(all.equals(loaded.bytes)).toBe(true);
});

test('a release of V2 is not taken under a tag of V3, though the same keys have signed it', async () => {
  const [manifest, signature] = await Promise.all([
    readFile(join(taken, 'manifest.json.txt')),
    readFile(join(taken, 'manifest.json.sig.txt')),
  ]);
  answering({ releases: list, 'manifest.json': manifest, 'manifest.json.sig': signature });
  expect(await findRelease({ ...about, keys: trustedKeys })).toEqual({
    ok: false,
    why: 'not_trusted',
  });
});
