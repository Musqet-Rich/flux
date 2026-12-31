import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { TestContext } from 'node:test';

import { signManifest } from '../../apps/fluxd/src/release/sign-manifest.ts';
import { findRelease } from '../../apps/fluxd/src/update/find-release.ts';
import { placeRelease } from '../../apps/fluxd/src/update/place-release.ts';
import { madeManifest } from './made-manifest.ts';

export interface Broken {
  // The folder of the installed program, and the version that runs.
  readonly program: string;
  readonly running: string;
  // Where the files of a build are.
  readonly build: string;
  readonly version: string;
}

// Says its version as it is tried, and ends at its first line when it is to run.
const text = (version: string): string => `if (process.argv[2] === '--version') {
  console.log('fluxd ${version}, commit none');
} else {
  throw new TypeError('a broken one');
}
`;

const serve = async (t: TestContext, files: ReadonlyMap<string, Uint8Array>): Promise<string> => {
  const server = createServer(({ url = '' }, answer) => {
    const bytes = files.get(url.split('?')[0] ?? '');
    if (bytes === undefined) answer.writeHead(404);
    answer.end(bytes);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  assert.ok(typeof address === 'object' && address !== null);
  return `http://127.0.0.1:${String(address.port)}`;
};

// Updates an installed fluxd to a version that is signed and starts to say its name, and never runs. By the
// same steps as `fluxd update`, but with a key of this test's own and from this machine.
export const placeBroken = async (
  t: TestContext,
  { program, running, build, version }: Broken,
): Promise<void> => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const { manifest, files } = madeManifest(build, version, text(version));
  const published = new Map([
    ['/list', new TextEncoder().encode(JSON.stringify([{ tag_name: `v${version}` }]))],
    [`/v${version}/manifest.json`, manifest],
    [`/v${version}/manifest.json.sig`, signManifest(manifest, privateKey)],
    ...[...files].map(([name, bytes]) => [`/v${version}/${name}`, bytes] as const),
  ]);
  const origin = await serve(t, published);
  const from = {
    source: { list: `${origin}/list`, files: origin },
    keys: [publicKey.export({ type: 'spki', format: 'pem' })],
    running,
    signal: new AbortController().signal,
  };
  const found = await findRelease({ ...from, highest: undefined });
  assert.ok(found.ok, 'the release was found');
  const placing = await placeRelease({
    ...from,
    program,
    env: process.env,
    release: found.release,
  });
  assert.ok(placing.ok, JSON.stringify(placing));
  assert.deepEqual(await placing.placed.switchTo(), { ok: true });
};
