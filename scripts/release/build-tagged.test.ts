import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { gitIn } from '../git-in.ts';
import { buildTagged } from './build-tagged.ts';

// A repository with a build of its own, which makes a fluxd that says whatever the test wants.

let folder = '';

const write = async (name: string, text: string): Promise<void> => {
  await mkdir(dirname(join(folder, name)), { recursive: true });
  await writeFile(join(folder, name), text);
};

const git = (...args: readonly string[]): string => gitIn(folder, ...args).trim();

const tagWith = async (build: string): Promise<void> => {
  await write('package.json', JSON.stringify({ name: 'flux', version: '3.0.0-rc.1' }));
  await write('scripts/build-release.ts', build);
  await write('scripts/release/notes/3.0.0-rc.1.md', '3.0.0-rc.1 is new.');
  await write('apps/fluxd/dist/fluxd.mjs', "console.log('fluxd 3.0.0-rc.1, commit none');");
  git('init', '-q', '-b', 'v3');
  git('config', 'user.name', 'x');
  git('config', 'user.email', 'x@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.hooksPath', '/dev/null');
  git('add', '-A');
  git('commit', '-q', '-m', 'x');
  git('tag', '--no-sign', 'v3.0.0-rc.1');
  git('update-ref', 'refs/remotes/origin/v3', 'HEAD');
};

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), 'flux3-build-')));
});

afterEach(async () => {
  await rm(folder, { recursive: true });
});

test('a build that fails leaves no release, though an older one is there', async () => {
  await tagWith('process.exitCode = 1;');
  expect(() => buildTagged(folder, 'v3.0.0-rc.1')).toThrow('There is no build');
});

test('a fluxd that names another commit is refused', async () => {
  await tagWith('process.exitCode = 0;');
  expect(() => buildTagged(folder, 'v3.0.0-rc.1')).toThrow(
    'says it is another one: fluxd 3.0.0-rc.1, commit none',
  );
});
