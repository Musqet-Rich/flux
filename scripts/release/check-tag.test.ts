import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { gitIn } from '../git-in.ts';
import { checkTag } from './check-tag.ts';

let folder = '';

const notes = (): string => join(folder, 'scripts/release/notes');

const git = (...args: readonly string[]): string => gitIn(folder, ...args).trim();

const commit = async (version: string): Promise<void> => {
  await writeFile(join(folder, 'package.json'), JSON.stringify({ name: 'flux', version }));
  await writeFile(join(notes(), `${version}.md`), `${version} is new.`);
  git('add', '-A');
  git('commit', '-q', '--allow-empty', '--date', '2026-01-01T00:00:00Z', '-m', version);
};

// As in a checkout of GitHub's: what is on v3 there is known as `origin/v3`.
const push = (): string => git('update-ref', 'refs/remotes/origin/v3', 'HEAD');

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), 'flux3-tag-')));
  await mkdir(notes(), { recursive: true });
  git('init', '-q', '-b', 'v3');
  git('config', 'user.name', 'x');
  git('config', 'user.email', 'x@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'tag.gpgsign', 'false');
  git('config', 'core.hooksPath', '/dev/null');
  await commit('3.0.0-rc.1');
  push();
});

afterEach(async () => {
  await rm(folder, { recursive: true });
});

test.each([['tag'], ['tag', '-a', '-m', 'words']])(
  'a candidate on v3 may be made: %j',
  (...tag) => {
    git(...tag, 'v3.0.0-rc.1');
    const seconds = Number(git('show', '--no-patch', '--format=%ct', 'HEAD'));
    const { date, ...rest } = checkTag(folder, 'v3.0.0-rc.1');
    expect(rest).toEqual({ version: '3.0.0-rc.1', commit: git('rev-parse', 'HEAD') });
    expect(date).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/u);
    // When it was committed, not when it was first written.
    expect(Date.parse(date)).toBe(seconds * 1000);
  },
);

test('so may one that v3 has gone on from', async () => {
  git('tag', 'v3.0.0-rc.1');
  await commit('3.0.0-rc.2');
  push();
  git('checkout', '-q', 'v3.0.0-rc.1');
  expect(checkTag(folder, 'v3.0.0-rc.1').version).toBe('3.0.0-rc.1');
});

test.each(['3.0.0-dev.0', '3.0.0', '3.0.0-rc.01', '2.9.0-rc.1'])(
  'the version %s is not that of a candidate',
  async (version) => {
    await commit(version);
    push();
    git('tag', `v${version}`);
    expect(() => checkTag(folder, `v${version}`)).toThrow('is not that of a candidate');
  },
);

test('the tag has to name the version', () => {
  git('tag', 'v3.0.0-rc.2');
  expect(() => checkTag(folder, 'v3.0.0-rc.2')).toThrow(
    'The tag is v3.0.0-rc.2, but package.json says 3.0.0-rc.1.',
  );
});

test('the tag has to be at what is checked out', () => {
  expect(() => checkTag(folder, 'v3.0.0-rc.1')).toThrow('is not at');
  git('tag', 'v3.0.0-rc.1');
  git('commit', '-q', '--allow-empty', '-m', 'one more');
  push();
  expect(() => checkTag(folder, 'v3.0.0-rc.1')).toThrow('is not at');
});

test('a commit that is only on a branch is refused', async () => {
  await commit('3.0.0-rc.2');
  git('tag', 'v3.0.0-rc.2');
  expect(() => checkTag(folder, 'v3.0.0-rc.2')).toThrow('is not on v3.');
});

test('a version without notes of its own is refused, though the one before has some', async () => {
  await commit('3.0.0-rc.2');
  git('rm', '-q', 'scripts/release/notes/3.0.0-rc.2.md');
  git('commit', '-q', '-m', 'without');
  push();
  git('tag', 'v3.0.0-rc.2');
  expect(() => checkTag(folder, 'v3.0.0-rc.2')).toThrow('There are no notes for 3.0.0-rc.2.');
});
