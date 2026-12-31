import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { BuildError } from './build-error.ts';
import { gitIn } from './git-in.ts';
import { refuseUncommitted } from './refuse-uncommitted.ts';

let folder = '';

const git = (...args: readonly string[]): void => {
  gitIn(folder, ...args);
};

const write = async (name: string, text = 'x'): Promise<void> => {
  await mkdir(dirname(join(folder, name)), { recursive: true });
  await writeFile(join(folder, name), text);
};

const refused = (): string => {
  try {
    refuseUncommitted(folder);
    return '';
  } catch (error) {
    expect(error).toBeInstanceOf(BuildError);
    return (error as BuildError).message;
  }
};

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), 'flux3-commit-')));
  git('init', '-q');
  await write('.gitignore', 'node_modules/\ndist/\n.DS_Store\n.env\n*.log\n');
  await write('apps/app/public/icon.png');
  git('add', '-A');
  git('config', 'user.name', 'x');
  git('config', 'user.email', 'x@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.hooksPath', '/dev/null');
  git('commit', '-qm', 'one');
});

afterEach(async () => {
  await rm(folder, { recursive: true });
});

test('a commit with what was installed and built beside it is fine', async () => {
  await write('node_modules/one/index.js');
  await write('apps/app/node_modules/one/index.js');
  await write('packages/one/node_modules/two/index.js');
  await write('apps/app/dist/index.html');
  expect(refused()).toBe('');
});

test.each([
  'apps/app/public/.DS_Store',
  'apps/app/public/a.log',
  'apps/app/public/dist/a.js',
  'apps/app/.env',
  'apps/fluxd/src/a.log',
  'packages/one/src/.env',
  'scripts/a.log',
])('%s is named, though git ignores it', async (name) => {
  await write(name);
  expect(refused()).toContain(`\n${name}`);
});

test('a new file is named, also if git is set to say nothing of new files', async () => {
  git('config', 'status.showUntrackedFiles', 'no');
  await write('docs/new.md');
  expect(refused()).toContain('\ndocs/new.md');
});

test('a file that was changed is named, staged or not', async () => {
  await write('apps/app/public/icon.png', 'y');
  expect(refused()).toContain('\napps/app/public/icon.png');
  git('add', '-A');
  expect(refused()).toContain('\napps/app/public/icon.png');
});
