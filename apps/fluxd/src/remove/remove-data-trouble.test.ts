import { chmodSync, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { dataWorld } from '../../test/data-world.ts';
import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { ignoring, put, triedData } from '../../test/tried-data.ts';

// What the system says against a step of `fluxd remove --with-data`: the path and its own error are named, and
// nothing that only the data knew is lost by it.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

test('what git was not told is said before the box goes, and the path that stops it is named', async () => {
  const world = await dataWorld(installer);
  await world.worktree();
  const shut = join(world.data, 'attachments/shut');
  put(join(shut, 'one'));
  chmodSync(shut, 0o555);
  const { said, screen } = await triedData(world, () => {
    world.given.before('case "$*" in *"worktree unlock"*) exit 1;; esac');
    return true;
  });
  chmodSync(shut, 0o755);
  expect(said).toMatch(`${join(shut, 'one')} could not be changed or deleted (EACCES).`);
  expect(said).toContain('Once that is mended, type: fluxd remove --with-data\n');
  expect(screen).toContain('These worktrees are gone, but git could not be told');
  const lines = screen.split('\n').filter((line) => line.startsWith('  git --git-dir='));
  expect(lines).toHaveLength(2);
  expect(existsSync(join(world.data, 'key'))).toBe(true);

  // Later they work as they are.
  world.given.before('');
  world.given.program('typed', `#!/bin/sh\n${lines.join('\n')}\n`);
  world.given.git(world.main, '-c', 'alias.typed=!typed', 'typed');
  expect(world.known()).toEqual([world.main]);
  expect(await triedData(world)).toMatchObject({ code: 0 });
  expect(existsSync(world.data)).toBe(false);
});

test('a worktree that cannot be deleted whole stops it, and the next time git is told', async () => {
  const world = await dataWorld(installer);
  ignoring(world, 'out/');
  const { folder } = await world.worktree();
  put(join(folder, 'out/shut/one'));
  chmodSync(join(folder, 'out/shut'), 0o555);
  const { said } = await triedData(world);
  const top = join(world.data, 'worktrees');
  const names = readdirSync(top).filter((one) => one.startsWith('.gone-'));
  expect(names).toHaveLength(1);
  const shut = join(top, ...names, 'out/shut');
  expect(said).toContain(`${join(shut, 'one')} could not be changed or deleted (EACCES).`);
  expect(existsSync(join(world.data, 'key'))).toBe(true);
  chmodSync(shut, 0o755);
  expect(await triedData(world)).toMatchObject({ code: 0 });
  expect(existsSync(world.data)).toBe(false);
  expect(world.known()).toEqual([world.main]);
});

test('the same where git itself has the .gitignore, in the worktree and in a folder of it', async () => {
  const world = await dataWorld(installer);
  const { given, main } = world;
  put(join(main, '.gitignore'), 'out/\n.env\n');
  put(join(main, '.gitattributes'), '*.txt text\n');
  put(join(main, 'deep/.gitignore'), 'made\n');
  given.git(main, 'add', '.');
  given.git(main, 'commit', '--quiet', '-m', 'ignore');
  given.git(main, 'push', '--quiet');
  const { folder } = await world.worktree();
  const top = join(world.data, 'worktrees');
  for (const name of ['.env', 'deep/made', 'out/shut/one']) put(join(folder, name));
  chmodSync(join(folder, 'out/shut'), 0o555);
  await triedData(world);
  const shut = join(top, ...readdirSync(top).filter((one) => one.startsWith('.gone-')), 'out/shut');
  expect(existsSync(join(shut, 'one'))).toBe(true);
  chmodSync(shut, 0o755);
  const { code, screen } = await triedData(world);
  expect(screen).not.toContain('It has changes or new files');
  expect(code).toBe(0);
  expect(existsSync(world.data)).toBe(false);
  expect(world.known()).toEqual([main]);
});

test('one in which something cannot be read stays and is named, and the others go', async () => {
  const world = await dataWorld(installer);
  ignoring(world, 'out/');
  const [{ folder }, other] = [await world.worktree('a'), await world.worktree('b')];
  const shut = join(folder, 'out/shut');
  put(join(shut, 'one'));
  chmodSync(shut, 0o000);
  const { code, screen } = await triedData(world);
  chmodSync(shut, 0o755);
  expect(screen).toContain(
    `or may be:\n  ${folder}: Whether another disk is in it could not be found out: ${shut} could not be read (EACCES).\n`,
  );
  expect(code).toBe(0);
  expect(existsSync(join(shut, 'one'))).toBe(true);
  expect(existsSync(other.folder)).toBe(false);
  expect(world.known()).toEqual([world.main, folder]);
});

test('a folder that only has the name of a box stays, and is named', async () => {
  const world = await dataWorld(installer);
  const aside = `${world.data}.aside-7`;
  put(join(aside, 'notes/my-diary'), 'mine');
  const { code, screen } = await triedData(world);
  expect(screen).not.toContain('the box that was set aside');
  expect(screen).toContain(`not from fluxd, or are links:\n  ${aside}\n`);
  expect(code).toBe(1);
  expect(readFileSync(join(aside, 'notes/my-diary'), 'utf8')).toBe('mine');
  rmSync(aside, { recursive: true });
});
