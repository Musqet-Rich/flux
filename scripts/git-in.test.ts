import { mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { gitIn } from './git-in.ts';

let folder = '';

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), 'flux3-git-')));
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(folder, { recursive: true });
});

test('the repo of a hook that runs is left alone', async () => {
  const [other, mine] = [join(folder, 'other'), join(folder, 'mine')];
  gitIn(folder, 'init', '-q', other);
  gitIn(folder, 'init', '-q', mine);
  const before = gitIn(other, 'config', '--local', '--list');
  vi.stubEnv('GIT_DIR', join(other, '.git'));
  vi.stubEnv('GIT_INDEX_FILE', join(other, '.git', 'index'));
  gitIn(mine, 'init', '-q');
  gitIn(mine, 'config', 'user.name', 'x');
  gitIn(mine, 'update-index', '--force-write-index');
  expect(gitIn(mine, 'rev-parse', '--absolute-git-dir').trim()).toBe(join(mine, '.git'));
  expect(gitIn(other, 'config', '--local', '--list')).toBe(before);
  expect(await readdir(join(other, '.git'))).not.toContain('index');
  expect(await readdir(join(mine, '.git'))).toContain('index');
});
