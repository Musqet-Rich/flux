import { mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import type { GitWorld } from '../../test/git-world.ts';
import { gitWorld, personsClone } from '../../test/git-world.ts';
import { wanted } from '../../test/wanted.ts';

const write = (folder: string, files: Readonly<Record<string, string>>): void => {
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
};

// A repo of the person with these files in its one commit.
const own = (world: GitWorld, files: Readonly<Record<string, string>>): string => {
  const { git, top } = world;
  const folder = join(top, 'own');
  git(top, 'init', '--quiet', folder);
  write(folder, files);
  git(folder, 'add', '.');
  git(folder, 'commit', '--quiet', '-m', 'one');
  return folder;
};

// One of each kind of change, none of them committed.
const ofEachKind = async (): Promise<{ world: GitWorld; folder: string }> => {
  const world = await gitWorld();
  const folder = own(world, {
    '-rf': '1\n',
    gone: '1\n',
    old: '1\n2\n3\n4\n',
    pointer: '1\n',
    picture: 'a\0b',
    '[a]*?': '1\n',
  });
  write(folder, { '-rf': '2\n', '[a]*?': '2\n', aX: '1\n', picture: 'a\0c', 'a "b\nc é': 'n\n' });
  for (const name of ['gone', 'pointer']) rmSync(join(folder, name));
  renameSync(join(folder, 'old'), join(folder, 'new'));
  world.git(folder, 'add', 'old', 'new');
  symlinkSync('/etc/hosts', join(folder, 'pointer'));
  symlinkSync('/etc', join(folder, 'way-out'));
  world.git(folder, 'init', '--quiet', 'inner');
  world.git(join(folder, 'inner'), 'commit', '--quiet', '--allow-empty', '-m', 'one');
  return { world, folder };
};

test('in a worktree it is all since the branch left the default one, committed or not', async () => {
  const world = await gitWorld();
  const { git, open } = world;
  const web = world.filled('team/web');
  const main = personsClone(world, web);
  const repos = open();
  const { folder } = await repos.worktree(wanted(web.name));
  expect(await repos.changes(folder)).toEqual({
    since: 'origin/main',
    files: [],
    isCut: false,
    isFiltered: false,
  });
  write(folder, { 'committed.txt': '1\n2\n', '.gitignore': 'ignored\n' });
  git(folder, 'add', '.');
  git(folder, 'commit', '--quiet', '-m', 'two');
  write(folder, { 'staged.txt': '1\n' });
  git(folder, 'add', '.');
  write(folder, { 'file.txt': 'changed\n', 'new.txt': '1\n2', ignored: 'x' });
  // What others have done on the default branch since is not a change of this session.
  web.commit('theirs');
  git(main, 'fetch', '--quiet');
  const { since, files } = await repos.changes(folder);
  expect(since).toBe('origin/main');
  expect(files).toEqual([
    { path: '.gitignore', kind: 'added', added: 1, removed: 0 },
    { path: 'committed.txt', kind: 'added', added: 2, removed: 0 },
    { path: 'file.txt', kind: 'changed', added: 1, removed: 1 },
    { path: 'new.txt', kind: 'added', added: 2, removed: 0 },
    { path: 'staged.txt', kind: 'added', added: 1, removed: 0 },
  ]);
  expect(await repos.change(folder, { path: 'file.txt' })).toEqual({
    file: { path: 'file.txt', kind: 'changed' },
    pieces: [
      {
        before: 1,
        after: 1,
        lines: ['-one', String.raw`\ No newline at end of file`, '+changed'],
      },
    ],
    isCut: false,
  });
});

test('in a folder of the person it is what is not committed, of each kind', async () => {
  const { world, folder } = await ofEachKind();
  const repos = world.open();
  const { since, files } = await repos.changes(folder);
  expect(since).toBeUndefined();
  const one = { added: 1, removed: 1 };
  expect(files).toEqual([
    { path: '-rf', kind: 'changed', ...one },
    { path: '[a]*?', kind: 'changed', ...one },
    { path: 'a "b\nc é', kind: 'added', added: 1, removed: 0 },
    { path: 'aX', kind: 'added', added: 1, removed: 0 },
    { path: 'gone', kind: 'deleted', added: 0, removed: 1 },
    { path: 'inner', kind: 'added', type: 'repo' },
    { path: 'new', kind: 'renamed', was: 'old', added: 0, removed: 0 },
    { path: 'picture', kind: 'changed', binary: true },
    { path: 'pointer', kind: 'changed', type: 'link', ...one },
    { path: 'way-out', kind: 'added', type: 'link', added: 1, removed: 0 },
  ]);
  const shown = await Promise.all(files.map(async (asked) => repos.change(folder, asked)));
  expect(shown.map(({ file }) => file)).toEqual(
    files.map(({ added: _added, removed: _removed, ...file }) => file),
  );
  const lines = shown.map(({ pieces }) => pieces.flatMap((piece) => piece.lines).join('|'));
  const end = String.raw`|\ No newline at end of file`;
  expect(lines).toEqual([
    '-1|+2',
    '-1|+2',
    '+n',
    '+1',
    '-1',
    '',
    '',
    '',
    `-1|+/etc/hosts${end}`,
    `+/etc${end}`,
  ]);
});

test('nothing but a changed file in the folder can be read', async () => {
  const world = await gitWorld();
  const folder = own(world, { same: 'hunter2\n', '.gitignore': 'secret\n' });
  write(folder, { secret: 'hunter2\n' }); // secrets-allow
  write(world.top, { outside: 'hunter2\n' });
  symlinkSync(world.top, join(folder, 'up'));
  const repos = world.open();
  const names = [
    'same',
    'secret',
    '../outside',
    'up/outside',
    join(world.top, 'outside'),
    '.git/config',
    'a\0b',
    '.',
    '*',
    ':(top)same',
  ];
  const asked = names.map(async (path) => repos.change(folder, { path }));
  const code = { code: 'not_found', message: expect.not.stringContaining('hunter2') };
  for (const { reason } of (await Promise.allSettled(asked)) as PromiseRejectedResult[]) {
    expect(reason).toMatchObject(code);
  }
  await expect(repos.change(folder, { path: 'up', was: '../outside' })).rejects.toMatchObject(code);
});

test('a folder inside a repo shows only what is in it, and a repo without a commit all of it', async () => {
  const world = await gitWorld();
  const folder = own(world, { top: '1\n' });
  mkdirSync(join(folder, 'part'));
  write(folder, { top: '2\n', 'part/new': '1\n' });
  const repos = world.open();
  const inPart = await repos.changes(join(folder, 'part'));
  expect(inPart.files).toEqual([{ path: 'new', kind: 'added', added: 1, removed: 0 }]);
  const fresh = join(world.top, 'fresh');
  world.git(world.top, 'init', '--quiet', fresh);
  write(fresh, { a: '1\n', b: '1\n' });
  world.git(fresh, 'add', 'a');
  expect((await repos.changes(fresh)).files.map(({ path }) => path)).toEqual(['a', 'b']);
});

test('it says why it cannot be shown', async () => {
  const world = await gitWorld();
  const { top, git, before } = world;
  const folder = own(world, { a: '1\n' });
  const repos = world.open();
  await expect(repos.changes(top)).rejects.toMatchObject({ code: 'no_repo' });
  await expect(repos.changes(join(top, 'none'))).rejects.toMatchObject({ code: 'no_folder' });
  // A repo whose files are somewhere else would show those.
  git(folder, 'config', 'core.worktree', world.data);
  await expect(repos.changes(folder)).rejects.toMatchObject({ code: 'no_repo' });
  git(folder, 'config', '--unset', 'core.worktree');
  before('case "$*" in *" --raw "*) echo "fatal: hunter2" >&2; exit 128;; esac');
  await expect(repos.changes(folder)).rejects.toMatchObject({
    code: 'failed',
    message: expect.not.stringContaining('hunter2'),
  });
});

test('one that is named by box and folder is found by its name in a repo without a remote', async () => {
  const world = await gitWorld();
  const folder = own(world, { a: '1\n' });
  const repos = world.open();
  const made = await repos.worktree(wanted({ box: BOX, folder }));
  write(made.folder, { a: '2\n' });
  world.git(made.folder, 'commit', '--quiet', '-a', '-m', 'two');
  expect(await repos.changes(made.folder)).toEqual({
    since: 'main',
    files: [{ path: 'a', kind: 'changed', added: 1, removed: 1 }],
    isCut: false,
    isFiltered: false,
  });
});

test('it says if git keeps files of the repo through a filter, as those may be listed unchanged', async () => {
  const world = await gitWorld();
  const folder = own(world, {
    '.gitattributes': '*.bin filter=lfs\n*.txt -filter\n',
    'a.bin': '1\n',
  });
  expect((await world.open().changes(folder)).isFiltered).toBe(false);
  world.git(folder, 'config', 'filter.lfs.clean', 'cat');
  expect((await world.open().changes(folder)).isFiltered).toBe(true);
});

test('a filter that is set up for all repos says nothing of one that does not use it', async () => {
  const world = await gitWorld();
  const folder = own(world, {
    '.gitattributes': '*.txt -filter\n',
    'a.bin': '1\n',
    'a.txt': '1\n',
  });
  world.git(folder, 'config', 'filter.lfs.clean', 'cat');
  expect((await world.open().changes(folder)).isFiltered).toBe(false);
});
