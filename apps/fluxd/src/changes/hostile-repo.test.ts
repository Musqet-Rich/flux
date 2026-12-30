import { appendFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { gitWorld } from '../../test/git-world.ts';
import { hostileRepo } from '../../test/hostile-repo.ts';

test('nothing that a repo is set up to run runs when its changes are looked at', async () => {
  const world = await gitWorld();
  const { folder, ran } = hostileRepo(world);
  const repos = world.open();
  const { files } = await repos.changes(folder);
  expect(files.map(({ path }) => path)).toEqual(['a.txt', 'b.bin', 'c.txt']);
  const shown = await Promise.all(files.map(async (asked) => repos.change(folder, asked)));
  expect(shown.flatMap(({ pieces }) => pieces.map(({ lines }) => lines))).toEqual([
    ['-one', '+two!', ' ', ' same'],
    ['-one', '+two!', ' ', ' same'],
    ['+new'],
  ]);
  expect(ran()).toEqual([]);
  // The traps are real: without all that is done here they go off.
  const git = (...args: string[]): string =>
    world.git(folder, '-c', 'diff.orderFile=/dev/null', ...args);
  expect(() => git('diff', 'HEAD')).toThrow('fatal');
  git('diff', '--no-ext-diff', 'HEAD', '--', 'a.txt', 'inner');
  git('diff', 'HEAD', '--', 'a.txt');
  git('status');
  expect(ran()).toEqual(
    expect.arrayContaining([
      'inner-fsmonitor',
      'inner-hook',
      'outer-clean',
      'outer-command',
      'outer-fsmonitor',
      'outer-hook',
      'outer-process',
      'outer-smudge',
      'outer-textconv',
    ]),
  );
});

test('a filter that cannot be switched off by its name keeps the files from being looked at', async () => {
  const world = await gitWorld();
  const folder = join(world.top, 'own');
  world.git(world.top, 'init', '--quiet', folder);
  appendFileSync(join(folder, '.git', 'config'), '[filter "a=b"]\n\tclean = cat\n');
  await expect(world.open().changes(folder)).rejects.toMatchObject({
    code: 'failed',
    message: expect.stringContaining('cannot switch off'),
  });
});

test('what is not on this box is not fetched', async () => {
  const world = await gitWorld();
  const { git, top, data } = world;
  const folder = join(top, 'own');
  git(top, 'init', '--quiet', folder);
  writeFileSync(join(folder, 'a.txt'), 'one\n');
  git(folder, 'add', '.');
  git(folder, 'commit', '--quiet', '-m', 'one');
  const id = git(folder, 'rev-parse', 'HEAD:a.txt');
  const settings = `[core]
	repositoryFormatVersion = 1
[extensions]
	partialClone = origin
[remote "origin"]
	url = "ext::touch ${join(data, 'fetched')}"
	promisor = true
[protocol "ext"]
	allow = always
`;
  appendFileSync(join(folder, '.git', 'config'), settings);
  rmSync(join(folder, '.git', 'objects', id.slice(0, 2), id.slice(2)));
  writeFileSync(join(folder, 'a.txt'), 'two!\n');
  await expect(world.open().change(folder, { path: 'a.txt' })).rejects.toMatchObject({
    code: 'failed',
  });
  // Only the shared folder, which fluxd made itself.
  expect(readdirSync(data)).toEqual(['files']);
  // It would have been.
  expect(() => git(folder, 'diff', 'HEAD')).toThrow('fatal');
  expect(readdirSync(data).toSorted()).toEqual(['fetched', 'files']);
});
