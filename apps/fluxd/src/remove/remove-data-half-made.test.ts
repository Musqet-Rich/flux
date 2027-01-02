import { existsSync, mkdirSync, readdirSync, renameSync, symlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { dataWorld } from '../../test/data-world.ts';
import { halfMadeIn } from '../../test/half-made-in.ts';
import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { mountedAt } from '../../test/mounted-disk.ts';
import { removeIn } from '../../test/remove-in.ts';
import { put, triedData } from '../../test/tried-data.ts';

// What `fluxd remove --with-data` does with a worktree that a fluxd was making when it was killed. No agent has
// worked in it, so nobody has to be asked what is in it.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const begunToMake = (folder: string): string =>
  `\n  ${folder}, a worktree that fluxd had begun to make, in which no agent has worked\n`;

test('it is named and goes, and its branch is free', async () => {
  const world = await dataWorld(installer);
  const folder = halfMadeIn(world);
  const { code, screen } = await triedData(world);
  expect(screen).toContain(begunToMake(folder));
  expect(screen).not.toContain('not from fluxd');
  expect(code).toBe(0);
  expect(existsSync(world.data)).toBe(false);
  expect(world.known()).toEqual([world.main]);
  world.given.git(world.main, 'checkout', '--quiet', 'half');
});

test('with another disk in it, it stays, and its lines come after the word on the disk', async () => {
  const world = await dataWorld(installer);
  const folder = halfMadeIn(world);
  const mount = join(folder, 'mnt');
  put(join(mount, 'mine'));
  mountedAt(mount);
  const { screen } = await triedData(world);
  expect(screen).not.toContain('not from fluxd');
  expect(screen).not.toContain('had begun to make');
  expect(screen).toContain(
    `or may be:\n  ${folder}: Another disk is in it: ${mount}\nTake that disk out`,
  );
  const line = `worktree remove --force '${folder}'`;
  expect(screen.indexOf('Take that disk out')).toBeLessThan(screen.indexOf(line));
  expect(readdirSync(mount)).toEqual(['mine']);
  expect(world.known()).toEqual([world.main, folder]);
});

test('one that came after the question stays', async () => {
  const world = await dataWorld(installer);
  let folder = '';
  const { screen } = await triedData(world, () => {
    folder = halfMadeIn(world);
    return true;
  });
  expect(screen).toContain(`${folder}: It was not among those that you said yes to.`);
  expect(world.known()).toEqual([world.main, folder]);
});

test('where its repo is away it stays, as git could not be told', async () => {
  const world = await dataWorld(installer);
  const folder = halfMadeIn(world);
  renameSync(world.main, `${world.main} away`);
  const { screen } = await triedData(world);
  expect(screen).toContain(
    `${folder}: Its repo gives no answer, so git cannot be told that it goes.`,
  );
  expect(existsSync(folder)).toBe(true);
});

test('a link with such a name is not from fluxd, and stays with what is behind it', async () => {
  const world = await dataWorld(installer);
  const folder = halfMadeIn(world);
  const mine = join(world.home, 'mine');
  renameSync(folder, mine);
  symlinkSync(mine, folder);
  const { screen } = await triedData(world);
  expect(screen).toContain(`not from fluxd, or are links:\n  ${folder}\n`);
  expect(readdirSync(mine)).toEqual(['.git']);
  expect(world.known()).toEqual([world.main, folder]);
});

test('one of a copy of the data folder goes, and that in the other one stays known to git', async () => {
  const world = await dataWorld(installer);
  const folder = halfMadeIn(world);
  const other = join(world.home, 'other', 'worktrees');
  mkdirSync(dirname(other));
  renameSync(dirname(folder), other);
  const its = folder.replace(dirname(folder), other);
  world.given.git(world.main, 'worktree', 'repair', its);
  put(
    join(folder, '.git'),
    `gitdir: ${world.given.git(its, 'rev-parse', '--absolute-git-dir').trim()}\n`,
  );
  expect(await triedData(world)).toMatchObject({ code: 0 });
  expect(existsSync(world.data)).toBe(false);
  expect(world.known()).toEqual([world.main, its]);
});

test.each([
  ['before', ''],
  ['after', '"$(git --exec-path)/git" "$@";'],
])('killed right %s git forgets it, the same again takes the rest', async (_, asked) => {
  const world = await dataWorld(installer);
  const folder = halfMadeIn(world);
  const { given } = world;
  given.before(`case "$*" in *'remove --force'*) ${asked} kill -9 $PPID; exit 1 ;; esac`);
  expect(await removeIn(world, undefined, given.env)).toMatchObject({ signal: 'SIGKILL' });
  given.before('');
  expect(existsSync(folder)).toBe(true);
  expect(await triedData(world)).toMatchObject({ code: 0 });
  expect(existsSync(world.data)).toBe(false);
  expect(world.known()).toEqual([world.main]);
});
