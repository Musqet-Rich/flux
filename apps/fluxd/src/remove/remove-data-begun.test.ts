import { existsSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { dataWorld, type DataWorld } from '../../test/data-world.ts';
import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { ignoring, put, triedData } from '../../test/tried-data.ts';

// What `fluxd remove --with-data` does with a worktree whose removal had begun: fluxd has put it aside, and was
// cut off before it was deleted.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const begin = ({ data }: DataWorld, folder: string): string => {
  const begun = join(data, 'worktrees', `.gone-${basename(folder)}-${crypto.randomUUID()}`);
  renameSync(folder, begun);
  return begun;
};

test('one with a file that is nowhere else stays and is named, and git still knows it', async () => {
  const world = await dataWorld(installer);
  const { folder } = await world.worktree();
  const begun = begin(world, folder);
  put(join(begun, 'new.txt'));
  const { code, screen } = await triedData(world);
  expect(code).toBe(0);
  expect(screen).not.toContain('a worktree whose removal had begun before');
  expect(screen).toContain(`else:\n  ${begun}: It has changes or new files without a commit.`);
  expect(existsSync(join(begun, 'new.txt'))).toBe(true);
  expect(world.known()).toEqual([world.main, folder]);
});

test('one that came after the question stays', async () => {
  const world = await dataWorld(installer);
  const { folder } = await world.worktree();
  let begun = '';
  const { screen } = await triedData(world, () => {
    begun = begin(world, folder);
    return true;
  });
  expect(screen).toContain(`${begun}: It was not among those that you said yes to.`);
  expect(existsSync(join(begun, 'file.txt'))).toBe(true);
});

test('one that is half gone goes, with what git ignores in it named', async () => {
  const world = await dataWorld(installer);
  ignoring(world, '.env');
  const { folder } = await world.worktree();
  const begun = begin(world, folder);
  rmSync(join(begun, 'file.txt'));
  put(join(begun, '.env'));
  const { code, screen } = await triedData(world);
  expect(screen).toContain(
    `\n  ${begun}, a worktree whose removal had begun before, with what git ignores in it: .env\n`,
  );
  expect(code).toBe(0);
  expect(existsSync(world.data)).toBe(false);
  expect(world.known()).toEqual([world.main]);
});

test('one that nobody can look into any more stays', async () => {
  const world = await dataWorld(installer);
  const { folder } = await world.worktree();
  const begun = begin(world, folder);
  rmSync(join(begun, '.git'));
  const { screen } = await triedData(world);
  expect(screen).toContain(`${begun}: Its removal had begun, and git does not know it any more`);
  expect(readdirSync(begun)).toEqual(['file.txt']);
});
