import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import { openRegistry, type Registry } from '../../scripts/release/open-registry.ts';
import { makeImage } from './make-image.ts';
import { pushRegistry } from './push-registry.ts';

// Has Docker push an image of this machine to a registry of this test, and gives that to read from. The
// image is there under `tag`.
export const pushImage = async (t: TestContext, id: string, tag: string): Promise<Registry> => {
  const host = await pushRegistry(t);
  const name = `${host}/flux/relay:${tag}`;
  makeImage.name(t, id, name);
  // Not in one go, as the registry is in this process.
  const pushing = spawn('docker', ['push', '--quiet', name], {
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  assert.deepEqual(await once(pushing, 'close'), [0, null]);
  return openRegistry(`http://${host}`, 'flux/relay');
};
