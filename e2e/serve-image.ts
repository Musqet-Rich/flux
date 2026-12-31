import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

import { jsonAt } from '../scripts/release/json-at.ts';
import { openRegistry, type Registry } from '../scripts/release/open-registry.ts';
import { pretendRegistry } from '../scripts/release/test/pretend-registry.ts';

const tag = 'the-version';

// Serves an image of this machine's Docker from a registry on a free port. What `docker save` writes
// is laid out as a registry has it. Whatever tag is asked for, it gives this image.
export const serveImage = async (t: TestContext, id: string): Promise<Registry> => {
  const folder = await mkdtemp(join(tmpdir(), 'flux3-image-'));
  t.after(() => rm(folder, { recursive: true }));
  execFileSync('docker', ['save', '--output', join(folder, 'image.tar'), id]);
  execFileSync('tar', ['-xf', join(folder, 'image.tar'), '-C', folder]);
  const blobs = join(folder, 'blobs/sha256');
  const stored = new Map(
    await Promise.all(
      (await readdir(blobs)).map(async (name): Promise<[string, Buffer]> => [
        `sha256:${name}`,
        await readFile(join(blobs, name)),
      ]),
    ),
  );
  const index: unknown = JSON.parse(await readFile(join(folder, 'index.json'), 'utf8'));
  assert.equal(jsonAt(index, 'manifests', '1'), undefined, 'it is one image, not a list');
  const manifest = stored.get(String(jsonAt(index, 'manifests', '0', 'digest')));
  assert.ok(manifest);
  const { address, close } = await pretendRegistry('flux/relay', {
    manifests: new Map([[tag, manifest]]),
    blobs: stored,
  });
  t.after(close);
  const registry = openRegistry(address, 'flux/relay');
  return { ...registry, manifest: () => registry.manifest(tag) };
};
