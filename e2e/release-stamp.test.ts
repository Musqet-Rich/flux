import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { test } from 'node:test';

import { built } from './built.ts';
import { startRelay } from './start-relay.ts';
import { emptyFolder } from './test/empty-folder.ts';

// Which build it is, as fluxd, the relay and the app say it: all three the same. Run by
// `pnpm run e2e`, which makes a development build first.

const root = join(import.meta.dirname, '..');
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as {
  version: string;
};
const commit = 'c0ffee'.padEnd(40, '0');

const saidBy = (fluxd: string): string =>
  execFileSync(process.execPath, [fluxd, '--version'], {
    encoding: 'utf8',
    // It needs no data folder for this, and would stop at one that it cannot make.
    env: { PATH: '/usr/bin:/bin', HOME: '/dev/null', FLUXD_DATA: '/dev/null/data' },
  });

const healthOf = async (t: TestContext, relay?: string): Promise<unknown> => {
  const { address } = await startRelay(t, {}, relay);
  return (await fetch(`${address}/healthz`)).json();
};

const scriptsIn = async (app: string): Promise<string> => {
  const names = (await readdir(join(app, 'assets'))).filter((name) => name.endsWith('.js'));
  return (
    await Promise.all(names.map(async (name) => readFile(join(app, 'assets', name), 'utf8')))
  ).join('\n');
};

const limit = { timeout: 60_000 };

await test('a build by hand says that it is a development build', limit, async (t) => {
  const version = `${manifest.version.split('-')[0]}-dev`;
  assert.equal(saidBy(built('fluxd')), `fluxd ${version}, a development build\n`);
  assert.deepEqual(await healthOf(t), { ok: true, protocol: 3, version, commit: null });
  const app = await scriptsIn(join(root, 'apps/app/dist'));
  assert.ok(app.includes(version));
});

// Both can be on one home screen.
await test('a candidate has a name and icons of its own, and all else as a release has it', async () => {
  const [release, candidate] = [join(root, 'apps/app/public'), join(root, 'apps/app/public-rc')];
  const names = (await readdir(release)).toSorted();
  assert.deepEqual((await readdir(candidate)).toSorted(), names);
  const read = async (file: string): Promise<[Buffer, Buffer]> =>
    Promise.all([readFile(join(release, file)), readFile(join(candidate, file))]);
  const pairs = await Promise.all(names.map(async (name) => read(name)));
  const same = names.filter((_name, at) => pairs[at]?.[0].equals(pairs[at][1]) === true);
  assert.deepEqual(same, []);
  const [one, other] = await read('manifest.webmanifest');
  assert.equal(other.toString(), one.toString().replaceAll('"Flux"', '"Flux RC"'));
});

await test('all parts of a release name one version and one commit', limit, async (t) => {
  const folder = await emptyFolder(t);
  // As `scripts/build-release.ts` does it, but not into the folders of the other tests.
  const make = (app: string, tool: string, ...args: readonly string[]): string => {
    const cwd = join(root, 'apps', app);
    execFileSync(join(root, 'node_modules/.bin', tool), args, {
      cwd,
      env: { ...process.env, NODE_ENV: 'production', FLUX3_RELEASE_COMMIT: commit },
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    return join(folder, app);
  };
  const fluxd = make('fluxd', 'tsdown', '--out-dir', join(folder, 'fluxd'));
  const relay = make('relay', 'tsdown', '--out-dir', join(folder, 'relay'));
  const app = make('app', 'vite', 'build', '--outDir', join(folder, 'app'), '--emptyOutDir');

  const { version } = manifest;
  assert.equal(saidBy(join(fluxd, 'fluxd.mjs')), `fluxd ${version}, commit ${commit}\n`);
  assert.deepEqual(await healthOf(t, join(relay, 'relay.mjs')), {
    ok: true,
    protocol: 3,
    version,
    commit,
  });
  const scripts = await scriptsIn(app);
  for (const part of [version, commit]) assert.ok(scripts.includes(part), part);
  const called = /-rc\.\d+$/u.test(version) ? 'Flux RC' : 'Flux';
  const page = await readFile(join(app, 'index.html'), 'utf8');
  assert.ok(page.includes(`<title>${called}</title>`));
  const shown = await readFile(join(app, 'manifest.webmanifest'), 'utf8');
  assert.ok(shown.includes(`"name": "${called}"`));
});
