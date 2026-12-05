import type { Ephemeral } from '@flux/protocol';
import { chmod, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';

import { signedRelease } from '../../test/signed-release.ts';
import { applyUpdate } from './apply-update.ts';
import type { ApplyUpdateDeps } from './apply-update.ts';

const { enc, bundle, trusted } = signedRelease;
const releaseAssets = signedRelease.assets;
const fakeFetch = signedRelease.fetch;

// A short label per emitted ephemeral, so a test asserts the exact phase order in one array.
const label = (data: Ephemeral): string => {
  if (data.type === 'update.progress') return data.phase;
  if (data.type === 'update.failed') return `failed:${data.reason}`;
  return data.type;
};

interface Harness {
  deps: ApplyUpdateDeps;
  events: string[];
  emitted: Ephemeral[];
  distDir: string;
}

const dirs: string[] = [];
afterEach(() => {
  dirs.length = 0;
});

const harness = async (target: string, assets: Map<string, Uint8Array>): Promise<Harness> => {
  const distDir = await signedRelease.distDir();
  dirs.push(distDir);
  const events: string[] = [];
  const emitted: Ephemeral[] = [];
  const deps: ApplyUpdateDeps = {
    target,
    fetch: fakeFetch(assets),
    emit: (data) => {
      emitted.push(data);
      events.push(label(data));
    },
    stop: () => {
      events.push('stop');
      return Promise.resolve();
    },
    exit: () => {
      events.push('exit');
    },
    distDir,
    keys: trusted,
  };
  return { deps, events, emitted, distDir };
};

test('the happy path fetches, verifies, installs, swaps the files, then stops and exits', async () => {
  const { deps, events, distDir } = await harness(
    '1.2.3',
    releaseAssets('1.2.3', () => {}),
  );
  await applyUpdate(deps);
  expect(events).toEqual(['fetching', 'verifying', 'installing', 'restarting', 'stop', 'exit']);
  const installed = await Promise.all(bundle.map((name) => readFile(join(distDir, name), 'utf8')));
  expect(installed).toEqual(bundle.map((name) => `new ${name}`));
});

test('the wait for busy sessions runs after the verify and before the swap (ADR 0048)', async () => {
  const { deps, events, distDir } = await harness(
    '1.2.3',
    releaseAssets('1.2.3', () => {}),
  );
  let during = '';
  deps.drain = async () => {
    events.push('drain');
    during = await readFile(join(distDir, 'index.mjs'), 'utf8');
  };
  await applyUpdate(deps);
  expect(events).toEqual([
    'fetching',
    'verifying',
    'drain',
    'installing',
    'restarting',
    'stop',
    'exit',
  ]);
  expect(during).toBe('old index.mjs');
});

test('a release that fails its verify never starts the wait', async () => {
  const assets = releaseAssets('1.2.3', (files) => {
    files.set('index.mjs', enc('tampered'));
  });
  const { deps, events } = await harness('1.2.3', assets);
  deps.drain = () => {
    events.push('drain');
    return Promise.resolve();
  };
  await applyUpdate(deps);
  expect(events).not.toContain('drain');
});

test('stages inside distDir and renames within it, leaving no staging behind', async () => {
  // Regression for the cross-filesystem swap: staging must sit beside the installed files so every
  // rename stays on one mount (fs.rename throws EXDEV across mounts). The only directory apply-update
  // is given is distDir; a successful swap that leaves distDir holding exactly the bundle — no
  // `.update-*` staging dir — proves staging happened here and was cleaned up, not on a data mount.
  const { deps, distDir } = await harness(
    '1.2.3',
    releaseAssets('1.2.3', () => {}),
  );
  await applyUpdate(deps);
  const installed = await Promise.all(bundle.map((name) => readFile(join(distDir, name), 'utf8')));
  expect(installed).toEqual(bundle.map((name) => `new ${name}`));
  const entries = await readdir(distDir);
  expect(entries.toSorted()).toEqual([...bundle].toSorted());
});

test('a fetch failure reports download_failed and never swaps or exits', async () => {
  const assets = releaseAssets('1.2.3', (files) => {
    files.delete('flux-mcp.mjs');
  });
  const { deps, events, distDir } = await harness('1.2.3', assets);
  await applyUpdate(deps);
  expect(events).toEqual(['fetching', 'failed:download_failed']);
  const untouched = await readFile(join(distDir, 'index.mjs'), 'utf8');
  expect(untouched).toBe('old index.mjs');
});

test('a tampered file reports bad_signature and never swaps or exits', async () => {
  const assets = releaseAssets('1.2.3', (files) => {
    files.set('flux-mcp.mjs', enc('tampered'));
  });
  const { deps, events, distDir } = await harness('1.2.3', assets);
  await applyUpdate(deps);
  expect(events).toEqual(['fetching', 'verifying', 'failed:bad_signature']);
  const untouched = await readFile(join(distDir, 'flux-mcp.mjs'), 'utf8');
  expect(untouched).toBe('old flux-mcp.mjs');
});

test('a manifest for a different version reports download_failed and never swaps', async () => {
  const { deps, events, distDir } = await harness(
    '1.2.3',
    releaseAssets('2.0.0', () => {}),
  );
  await applyUpdate(deps);
  expect(events).toEqual(['fetching', 'verifying', 'failed:download_failed']);
  const untouched = await readFile(join(distDir, 'index.mjs'), 'utf8');
  expect(untouched).toBe('old index.mjs');
});

test('a swap that fails after the wait reports disk_error and tells the warned (ADR 0048 § 8)', async () => {
  const { deps, events, distDir } = await harness(
    '1.2.3',
    releaseAssets('1.2.3', () => {}),
  );
  deps.drain = () => {
    events.push('drain');
    return Promise.resolve();
  };
  deps.abandon = () => {
    events.push('abandon');
  };
  // A read-only install directory: the staging dir cannot be made, so nothing is swapped.
  await chmod(distDir, 0o555);
  try {
    await applyUpdate(deps);
  } finally {
    await chmod(distDir, 0o755);
  }
  expect(events).toEqual([
    'fetching',
    'verifying',
    'drain',
    'installing',
    'failed:disk_error',
    'abandon',
  ]);
  expect(await readFile(join(distDir, 'index.mjs'), 'utf8')).toBe('old index.mjs');
});

test('a failure before the wait abandons nothing: no one was warned', async () => {
  const assets = releaseAssets('1.2.3', (files) => {
    files.set('index.mjs', enc('tampered'));
  });
  const { deps, events } = await harness('1.2.3', assets);
  deps.abandon = () => {
    events.push('abandon');
  };
  await applyUpdate(deps);
  expect(events).toEqual(['fetching', 'verifying', 'failed:bad_signature']);
});
