import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { gitWorld, personsClone } from '../../test/git-world.ts';

test('a repo has the name of its remote, its folder and the default branch of the remote', async () => {
  const world = await gitWorld();
  const web = world.remote('team/web');
  web.commit('one', 'trunk');
  world.git(web.folder, 'symbolic-ref', 'HEAD', 'refs/heads/trunk');
  const folder = personsClone(world, web, 'deep/er/web');
  world.git(folder, 'checkout', '--quiet', '-b', 'other');
  expect(await world.open().list()).toEqual({
    repos: [
      {
        repo: { remote: 'example.invalid/team/web', box: null, folder: null },
        folder,
        branch: 'trunk',
      },
    ],
  });
});

test('one without a remote is named by its folder', async () => {
  const world = await gitWorld();
  const folder = join(world.top, 'own');
  world.git(world.top, 'init', '--quiet', folder);
  world.git(folder, 'commit', '--quiet', '--allow-empty', '-m', 'one');
  world.git(folder, 'checkout', '--quiet', '-b', 'other');
  expect(await world.open().list()).toEqual({
    repos: [{ repo: { box: BOX, folder, remote: null }, folder, branch: 'main' }],
  });
});

test.each([
  ['a password', 'https://person:hunter2@example.invalid/team/web.git'],
  ['a token', 'https://hunter2@example.invalid:443/team/web'],
  ['a user of ssh', 'ssh://hunter2@example.invalid:22/team/web.git'],
  ['an alias of ssh', 'hunter2@work:team/web.git'],
])('an address with %s gives the same name, and shows nothing of that', async (_, address) => {
  const world = await gitWorld();
  const folder = join(world.top, 'web');
  world.git(world.top, 'init', '--quiet', folder);
  world.git(folder, 'remote', 'add', 'origin', address);
  const listed = await world.open().list();
  expect(listed.repos.map(({ repo }) => repo.remote)).toEqual(['example.invalid/team/web']);
  expect(JSON.stringify(listed)).not.toContain('hunter2');
});

test('of several remotes it is `origin`, else the only one, else none', async () => {
  const world = await gitWorld();
  const add = (name: string, remotes: string[]): void => {
    const folder = join(world.top, name);
    world.git(world.top, 'init', '--quiet', folder);
    for (const one of remotes) {
      world.git(folder, 'remote', 'add', one, `https://example.invalid/${name}/${one}`);
    }
  };
  add('a', ['fork', 'origin']);
  add('b', ['fork']);
  add('c', ['fork', 'upstream']);
  const { repos } = await world.open().list();
  expect(repos.map(({ repo }) => repo.remote)).toEqual([
    'example.invalid/a/origin',
    'example.invalid/b/fork',
    null,
  ]);
});

test('two clones of one repo are one: the nearer', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  const folder = personsClone(world, web, 'a');
  personsClone(world, web, 'b/below');
  const { repos } = await world.open().list();
  expect(repos.map((one) => one.folder)).toEqual([folder]);
});

// Each stands alone, so that it is not left out only because the same repo is there already.
test.each(['node_modules/thing', '.hidden'])('a repo in %s is none', async (as) => {
  const world = await gitWorld();
  personsClone(world, world.filled('team/web'), as);
  writeFileSync(join(world.top, 'file'), 'x');
  expect(await world.open().list()).toEqual({ repos: [] });
});

test('a worktree is no repo of its own', async () => {
  const world = await gitWorld();
  const elsewhere = personsClone(world, world.filled('team/web'), '../elsewhere');
  world.git(elsewhere, 'worktree', 'add', '--quiet', join(world.top, 'c'));
  expect(await world.open().list()).toEqual({ repos: [] });
});

test('a folder that leads elsewhere is followed, and one that leads round in a circle ends', async () => {
  const world = await gitWorld();
  const elsewhere = join(world.home, 'elsewhere');
  world.git(world.home, 'init', '--quiet', elsewhere);
  symlinkSync(elsewhere, join(world.top, 'link'));
  symlinkSync(world.home, join(world.top, 'round'));
  const { repos } = await world.open().list();
  expect(repos.map((one) => one.folder)).toEqual([elsewhere]);
});

test('no repos and no folder give an empty list', async () => {
  const world = await gitWorld();
  expect(await world.open().list()).toEqual({ repos: [] });
  expect(await world.open({ reposFolder: join(world.top, 'no') }).list()).toEqual({ repos: [] });
});

test('a repo that git cannot read is left out, and the others are there', async () => {
  const world = await gitWorld();
  mkdirSync(join(world.top, 'bad', '.git'), { recursive: true });
  world.git(world.top, 'init', '--quiet', 'good');
  const { repos } = await world.open().list();
  expect(repos.map((one) => one.folder)).toEqual([join(world.top, 'good')]);
});
