import { existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { dataWorld, type DataWorld } from '../../test/data-world.ts';
import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { mountedAt } from '../../test/mounted-disk.ts';
import { ignoring, put, triedData } from '../../test/tried-data.ts';

// `fluxd remove --with-data` never goes into another disk that is mounted in what it deletes. Nothing is mounted
// for these: the system is made to say that a folder is on another one.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const named = (path: string): string =>
  `At these another disk is mounted. They stay, and nothing on them is touched:\n  ${path}\n`;

test('one in the attachments stays whole and is named, and the rest goes', async () => {
  const world = await dataWorld(installer);
  const mount = join(world.data, 'attachments/deep/mnt');
  put(join(mount, 'mine'));
  put(join(world.data, 'attachments/deep/one'));
  mountedAt(mount);
  const { code, screen } = await triedData(world);
  const [before = '', after = ''] = screen.split('fluxd and its data are removed.');
  expect(before).toContain(named(mount));
  expect(after).toContain(named(mount));
  expect(code).toBe(1);
  expect(readdirSync(mount)).toEqual(['mine']);
  expect(readdirSync(dirname(mount))).toEqual(['mnt']);
  expect(readdirSync(world.data)).toEqual(['attachments']);
});

const work = 'These worktrees stay, as work in them may be nowhere else:\n';
const head = 'These worktrees stay, and another disk is mounted in them, or may be:\n';
const warning =
  'Take that disk out (unmount it) before you delete anything there, by hand or with git. Else what is on the disk is deleted too.\n';
const lines = (main: string, folder: string): string =>
  ['unlock', 'remove']
    .map((word) => `  git --git-dir='${main}/.git' worktree ${word} '${folder}'\n`)
    .join('');
const withDisk = (main: string, folder: string): string =>
  `${warning}Once the disk is out and any work in them is saved, these take them away, two lines for each:\n${lines(main, folder)}`;
const byHand = ({ data }: DataWorld): string =>
  `First take every other disk out of ${join(data, 'worktrees')} (unmount it), or what is on it is deleted too. Then, once nothing in it is needed, delete it yourself`;
const files =
  'If git says that one has submodules, type --force behind "remove" in its second line.\n';

test('a worktree with one in it stays whole, and it says to take the disk out before all else', async () => {
  const world = await dataWorld(installer);
  ignoring(world, 'mnt/');
  const { folder } = await world.worktree();
  const mount = join(folder, 'mnt');
  put(join(mount, 'mine'));
  mountedAt(mount);
  const { screen } = await triedData(world);
  expect(screen).not.toContain(`the worktree ${folder}`);
  expect(screen).not.toContain(work);
  const shown = `${head}  ${folder}: Another disk is in it: ${mount}\n${warning}`;
  expect(screen.split(shown)).toHaveLength(3);
  expect(screen).toContain(`${withDisk(world.main, folder)}${files}${byHand(world)}`);
  expect(readdirSync(mount)).toEqual(['mine']);
  expect(existsSync(join(folder, 'file.txt'))).toBe(true);
});

test('with unsaved work in it too, and beside one that only has work, the disk comes first', async () => {
  const world = await dataWorld(installer);
  ignoring(world, 'mnt/');
  const [one, two] = [await world.worktree('a'), await world.worktree('b')];
  for (const { folder } of [one, two]) put(join(folder, 'new.txt'));
  const mount = join(two.folder, 'mnt');
  put(join(mount, 'mine'));
  mountedAt(mount);
  const { screen } = await triedData(world);
  const why = 'It has changes or new files without a commit.';
  expect(screen).toContain(
    [
      `${work}  ${one.folder}: ${why}\n`,
      `Once you have saved that work, these take them away, two lines for each:\n${lines(world.main, one.folder)}`,
      `${head}  ${two.folder}: ${why} Another disk is in it: ${mount}\n`,
      withDisk(world.main, two.folder),
      files,
      byHand(world),
    ].join(''),
  );
});

test('one that comes after the yes is found too, also where the removal had begun', async () => {
  const world = await dataWorld(installer);
  ignoring(world, 'mnt/');
  const [one, two] = [await world.worktree('a'), await world.worktree('b')];
  const begun = join(dirname(two.folder), `.gone-${basename(two.folder)}-${crypto.randomUUID()}`);
  renameSync(two.folder, begun);
  const mounts = [one.folder, begun].map((folder) => join(folder, 'mnt'));
  for (const mount of mounts) put(join(mount, 'mine'));
  const { screen } = await triedData(world, () => {
    mountedAt(...mounts);
    return true;
  });
  const [before = '', after = ''] = screen.split(head);
  expect(before).toContain(`the worktree ${one.folder}`);
  expect(before).not.toContain('git --git-dir');
  expect(after).toContain(`  ${begun}: Another disk is in it: ${join(begun, 'mnt')}\n`);
  expect(after.indexOf(warning)).toBeLessThan(after.indexOf('git --git-dir'));
  expect(after).toContain(byHand(world));
  for (const mount of mounts) expect(readdirSync(mount)).toEqual(['mine']);
});

test('one in a folder that is not of fluxd is named before the folder around it is to be deleted', async () => {
  const world = await dataWorld(installer);
  const { folder } = await world.worktree();
  put(join(folder, 'new.txt'));
  const mount = join(dirname(folder), 'mine/mnt');
  put(join(mount, 'mine'));
  mountedAt(mount);
  const { screen } = await triedData(world);
  expect(screen).not.toContain(head);
  expect(screen).toContain(byHand(world));
  expect(readdirSync(mount)).toEqual(['mine']);
});

test('worktrees on a disk of their own are not looked at, and stay', async () => {
  const world = await dataWorld(installer);
  const { folder } = await world.worktree();
  const top = dirname(folder);
  mountedAt(top);
  const { screen } = await triedData(world);
  expect(screen).toContain(named(top));
  expect(screen).not.toContain(folder);
  expect(existsSync(join(folder, 'file.txt'))).toBe(true);
});

const mounts: readonly [string, (world: DataWorld) => string][] = [
  ['the data folder', ({ data }) => data],
  ['one that a box was set aside in', ({ data }) => `${data}.aside-1`],
];
test.each(mounts)('%s is a mount: it stays, emptied, and all is well', async (_, which) => {
  const world = await dataWorld(installer);
  const mount = which(world);
  put(join(`${world.data}.aside-1`, 'key'), `{"id":"${'b'.repeat(22)}"}`);
  mkdirSync(join(mount, '.Trashes'));
  mountedAt(mount);
  const { code, screen } = await triedData(world);
  expect(screen).toContain(
    `A disk is mounted at these, so the folders stay, with no box in them:\n  ${mount}\n`,
  );
  expect(screen).not.toContain(`${mount} is gone.`);
  expect(code).toBe(0);
  expect(readdirSync(mount)).toEqual(['.Trashes']);
});
