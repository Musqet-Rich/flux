import {
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { dataWorld, type DataWorld } from '../../test/data-world.ts';
import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';

// What `fluxd remove --with-data` does with the worktrees of sessions, with the real git. Work that is nowhere
// else stays, whenever it came, and git forgets only what is gone.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

test('git forgets the one that goes, and its branch stays and is free', async () => {
  const world = await dataWorld(installer);
  const { branch } = await world.worktree();
  const { code } = await world.removeData();
  expect(code).toBe(0);
  expect(existsSync(world.data)).toBe(false);
  expect(world.known()).toEqual([world.main]);
  world.given.git(world.main, 'checkout', '--quiet', branch);
});

test.each<[string, (world: DataWorld, folder: string) => void, string]>([
  [
    'a commit that is not pushed',
    ({ given }, folder) => {
      given.git(folder, 'commit', '--quiet', '--allow-empty', '-m', 'mine');
    },
    'Its last commit is not pushed',
  ],
  [
    'a new file',
    (_, folder) => {
      writeFileSync(join(folder, 'new.txt'), 'x');
    },
    'It has changes or new files without a commit.',
  ],
])('%s that came while it asked keeps the worktree', async (_, change, why) => {
  const world = await dataWorld(installer);
  const { folder } = await world.worktree();
  const { code, screen } = await world.removeData(() => {
    change(world, folder);
    return true;
  });
  expect(code).toBe(0);
  expect(screen).toContain(`\n  the worktree ${folder}\n`);
  expect(screen).toContain(`may be nowhere else:\n  ${folder}: ${why}`);
  expect(world.known()).toEqual([world.main, folder]);
  expect(readdirSync(world.data)).toEqual(['worktrees']);
});

test('work that comes while others already go is seen too', async () => {
  const world = await dataWorld(installer);
  await Promise.all(['a', 'b', 'c', 'd', 'e'].map((letter) => world.worktree(letter)));
  const { folder: last } = await world.worktree('f');
  const { code, screen } = await world.removeData(() => {
    // As soon as git is told of the first one that goes.
    world.given.before(
      `case "$*" in *"worktree remove"*) echo x > '${join(last, 'new.txt')}';; esac`,
    );
    return true;
  });
  expect(code).toBe(0);
  expect(screen).toContain(`${last}: It has changes or new files without a commit.`);
  expect(world.known()).toEqual([world.main, last]);
}, 20_000);

test('one that was made while it asked stays', async () => {
  const world = await dataWorld(installer);
  const { screen } = await world.removeData(async () => {
    await world.worktree();
    return true;
  });
  expect(screen).toContain('It was not among those that you said yes to.');
  expect(world.known()).toHaveLength(2);
});

test('the worktree of another tool whose folder is away stays known to git', async () => {
  const world = await dataWorld(installer);
  await world.worktree();
  const other = join(world.given.home, 'of another tool');
  world.given.git(world.main, 'worktree', 'add', '--quiet', '-b', 'other', other);
  renameSync(other, `${other} away`);
  expect(await world.removeData()).toMatchObject({ code: 0 });
  expect(world.known()).toEqual([world.main, other]);
  renameSync(`${other} away`, other);
  expect(world.given.git(other, 'status', '--porcelain')).toBe('');
});

test('one that was deleted by hand is forgotten, and one whose removal had begun is named', async () => {
  const world = await dataWorld(installer);
  const [one, two] = [await world.worktree('a'), await world.worktree('b')];
  rmSync(one.folder, { recursive: true });
  const begun = join(
    world.data,
    'worktrees',
    `.gone-${basename(two.folder)}-${crypto.randomUUID()}`,
  );
  renameSync(two.folder, begun);
  const { code, screen } = await world.removeData();
  expect(screen).toContain(`\n  ${begun}, a worktree whose removal had begun before\n`);
  expect(code).toBe(0);
  expect(existsSync(world.data)).toBe(false);
  expect(world.known()).toEqual([world.main]);
});

test('where its repo is away, the folder of it stays, as nobody can say what is in it', async () => {
  const world = await dataWorld(installer);
  const { folder } = await world.worktree();
  renameSync(world.main, `${world.main} away`);
  const { screen } = await world.removeData();
  expect(screen).toContain(`may be nowhere else:\n  ${folder}: `);
  expect(existsSync(join(folder, 'file.txt'))).toBe(true);
});

test('without a git that works it stops before it asks', async () => {
  const world = await dataWorld(installer);
  await world.worktree();
  world.given.program('git', '#!/bin/sh\nexit 1\n');
  const before = world.made();
  await expect(world.removeData()).rejects.toThrow('git does not work here');
  expect(world.made()).toEqual(before);
});

test('worktrees behind a link are not looked at, and stay whole with the link', async () => {
  const world = await dataWorld(installer);
  const { folder } = await world.worktree();
  const [top, elsewhere] = [join(world.data, 'worktrees'), join(world.home, 'elsewhere')];
  renameSync(top, elsewhere);
  symlinkSync(elsewhere, top);
  const { code, screen } = await world.removeData();
  expect(screen).not.toContain('the worktree ');
  expect(screen).toContain(`not from fluxd, or are links:\n  ${top}\n`);
  expect(code).toBe(1);
  expect(readFileSync(join(folder, 'file.txt'), 'utf8')).toBe('one');
  expect(readdirSync(world.data)).toEqual(['worktrees']);
});
