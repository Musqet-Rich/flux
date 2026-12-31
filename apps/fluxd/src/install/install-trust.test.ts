import { sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { bundled } from '../../test/install-script.ts';
import { installWorld, type InstallWorld, version } from '../../test/install-world.ts';
import { madeRelease } from '../../test/made-release.ts';
import type { Ended } from '../../test/start-installer.ts';
import { redirectTo } from '../../test/stand-in-releases.ts';
import { trustedKeys } from '../release/trusted-keys.ts';

// The script takes nothing but what was signed as this very release.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const { bytesOf, files, testKey } = madeRelease;

const stopped = (world: InstallWorld, { code, error }: Ended): string => {
  expect(code).toBe(1);
  expect(world.made()).toEqual([]);
  expect(world.left()).toEqual([]);
  return error;
};

const textOf = (signature: Uint8Array): Uint8Array =>
  bytesOf(`${Buffer.from(signature).toString('base64')}\n`);

test('a release of V2 is refused, whatever it calls itself', async () => {
  const world = await installWorld(installer);
  const key = testKey();
  const { manifest } = madeRelease.signed(key.key, { version });
  const own = Object.fromEntries(files);
  world.github.put(`v${version}`, {
    ...own,
    'manifest.json': manifest,
    // As V2 signs: the manifest alone.
    'manifest.json.sig': textOf(sign(null, manifest, key.key)),
  });
  expect(stopped(world, await world.type({ keys: [key.trusted] }))).toContain('is not fluxd');

  const taken = join(import.meta.dirname, '../../test/fixtures/v2-release');
  world.github.put(`v${version}`, {
    ...own,
    'manifest.json': readFileSync(join(taken, 'manifest.json.txt')),
    'manifest.json.sig': readFileSync(join(taken, 'manifest.json.sig.txt')),
  });
  expect(stopped(world, await world.type({ keys: trustedKeys }))).toContain('is not fluxd');
});

test.each<[string, (world: InstallWorld) => void, string]>([
  [
    'another signed version',
    (world) => {
      const other = madeRelease.signed(world.github.key.key, { version: '3.0.0-rc.9' });
      world.github.put(`v${version}`, {
        'manifest.json': other.manifest,
        'manifest.json.sig': other.signature,
      });
    },
    'is not fluxd',
  ],
  [
    'a file that was changed',
    ({ github }) => {
      github.answer(`/files/v${version}/licences.txt`, (answer) => answer.end('a licence.\n'));
    },
    'is not fluxd',
  ],
  [
    'a file that is longer',
    ({ github }) => {
      github.answer(`/files/v${version}/licences.txt`, (answer) => answer.end('A licence.\n\n'));
    },
    'is not fluxd',
  ],
  [
    'a file that is missing',
    ({ github }) => {
      github.answer(`/files/v${version}/fluxd.mjs`, (answer) => answer.writeHead(404).end());
    },
    'is not fluxd',
  ],
  [
    'a server in trouble',
    ({ github }) => {
      github.answer(`/files/v${version}/fluxd.mjs`, (answer) => answer.writeHead(500).end());
    },
    'could not be loaded',
  ],
  [
    'a way on without encryption',
    ({ github }) => {
      github.answer(`/files/v${version}/fluxd.mjs`, redirectTo('http://example.invalid/fluxd.mjs'));
    },
    'could not be loaded',
  ],
  [
    'a program that does not say its version',
    (world) => {
      world.publish(version, 'console.log("fluxd 3.0.0-rc.9, commit x");');
    },
    'does not start here',
  ],
  [
    'a program that fails',
    (world) => {
      world.publish(version, 'process.exitCode = 3;');
    },
    'does not start here',
  ],
])('%s is refused', async (_, spoil, says) => {
  const world = await installWorld(installer);
  spoil(world);
  expect(stopped(world, await world.type())).toContain(says);
});

test.each([
  [{ HTTPS_PROXY: 'http://127.0.0.1:9' }, true],
  [{ HTTPS_PROXY: 'http://127.0.0.1:9', NODE_USE_ENV_PROXY: '1' }, false],
  [{}, false],
])('with %j it names what only curl goes by: %j', async (env, isNamed) => {
  const world = await installWorld(installer);
  world.github.answer(`/files/v${version}/fluxd.mjs`, (answer) => answer.writeHead(500).end());
  const says = stopped(world, await world.type({ env }));
  expect(says).toContain('could not be loaded');
  expect(says.includes('HTTPS_PROXY is set here. curl goes by it, and fluxd does not.')).toBe(
    isNamed,
  );
});

test('a key of its own is all that it trusts, and no variable changes that', async () => {
  const world = await installWorld(installer);
  const release = madeRelease.signed(testKey().key, { version });
  world.github.put(`v${version}`, {
    'manifest.json': release.manifest,
    'manifest.json.sig': release.signature,
  });
  expect(stopped(world, await world.type())).toContain('is not fluxd');
});
