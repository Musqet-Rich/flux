import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { gitWorld, personsClone } from '../../test/git-world.ts';
import { wanted } from '../../test/wanted.ts';
import { NoBranchError } from './no-branch-error.ts';

test('a repo that the box lacks is asked for at its server, and not cloned', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  const { check } = world.open();
  await check(wanted(web.name));
  await check(wanted(web.name, { branch: 'main' }));
  const none = check(wanted(web.name, { branch: 'topic' }));
  await expect(none).rejects.toThrow(NoBranchError);
  await expect(none).rejects.toThrow('The remote has no branch "topic".');
  await expect(check(wanted('example.invalid/team/none'))).rejects.toThrow('no such repo');
  expect(readdirSync(world.top)).toEqual([]);
});

test('where https does not let it in, ssh may', async () => {
  const world = await gitWorld();
  const web = world.filled('ssh/team/web');
  await world.open().check(wanted(web.name));
  const none = world.open().check(wanted(web.name, { branch: 'topic' }));
  await expect(none).rejects.toThrow(NoBranchError);
});

test('of a repo that is here the remote is asked, not the clone, and nothing is fetched', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  const main = personsClone(world, web);
  const { check } = world.open();
  world.git(main, 'branch', 'mine');
  await expect(check(wanted(web.name, { branch: 'mine' }))).rejects.toThrow(NoBranchError);
  web.commit('two', 'topic');
  await check(wanted(web.name, { branch: 'topic' }));
  await check(wanted({ box: BOX, folder: main }, { branch: 'topic' }));
  expect(world.git(main, 'branch', '--all', '--list', '*topic*')).toBe('');
});

test('without a remote the repo itself has to have it', async () => {
  const world = await gitWorld();
  const folder = personsClone(world, world.filled('team/web'));
  world.git(folder, 'remote', 'remove', 'origin');
  const { check } = world.open();
  await check(wanted({ box: BOX, folder }));
  const none = check(wanted({ box: BOX, folder }, { branch: 'topic' }));
  await expect(none).rejects.toThrow(NoBranchError);
  const plain = join(world.top, 'plain');
  mkdirSync(plain);
  await expect(check(wanted({ box: BOX, folder: plain }))).rejects.toThrow('There is no git repo');
});

test('a server that never answers is given up, whether the repo is here or not', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  world.before('case "$*" in *" ls-remote "*) exec sleep 1000;; esac');
  const { check } = world.open({ fetchWithin: 500 });
  await expect(check(wanted(web.name))).rejects.toThrow('The server did not answer within');
  personsClone(world, web);
  await expect(check(wanted(web.name))).rejects.toThrow('The server did not answer within');
});

test('it never gets a password asked for, and is marked as of its session', async () => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  const seen = join(world.home, 'seen');
  world.before(`case "$*" in *" ls-remote "*) env > "${seen}";; esac`);
  await world.open().check(wanted(web.name, { mark: { MARK: 'this one' } }));
  const env = readFileSync(seen, 'utf8').split('\n');
  expect(env).toContain('GIT_TERMINAL_PROMPT=0');
  expect(env).toContain('MARK=this one');
});
