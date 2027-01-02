// @full-writes
import {
  cpSync,
  existsSync,
  readdirSync,
  mkdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';

import { gitWorld, personsClone } from '../../test/git-world.ts';
import { lockWorld } from '../../test/lock-world.ts';
import { wanted } from '../../test/wanted.ts';
import { inTurn } from './in-turn.ts';
import type { Git } from './open-git.ts';
import { ownWorktrees } from './own-worktrees.ts';
import { worktreeLock } from './worktree-lock.ts';

const { session } = wanted('');
const ours = 'A Flux session uses it';

test('it outlives a prune while its folder cannot be seen, with what was staged', async () => {
  const { folder, main, data, git, lock } = await lockWorld();
  expect(lock()).toBe(ours);
  writeFileSync(join(folder, 'new.txt'), 'new');
  git(folder, 'add', 'new.txt');
  renameSync(join(data, 'worktrees'), join(data, 'away'));
  git(main, 'worktree', 'prune', '--expire=now');
  renameSync(join(data, 'away'), join(data, 'worktrees'));
  expect(git(folder, 'status', '--porcelain')).toBe('A  new.txt');
});

test('one that was taken away comes back whole after a prune, by the next fluxd too', async () => {
  const { folder, main, git, take, open } = await lockWorld();
  await take();
  git(main, 'worktree', 'prune', '--expire=now');
  await open().finish(() => true);
  expect(git(folder, 'status', '--porcelain')).toBe('');
});

test('the lock of somebody else stays, whatever becomes of the folder', async () => {
  const { folder, main, git, repos, open, lock } = await lockWorld();
  git(main, 'worktree', 'unlock', folder);
  git(main, 'worktree', 'lock', '--reason', 'mine', folder);
  const wish = { session, folder, merged: [] };
  expect(await repos.leaving(wish)).toEqual({
    why: 'Somebody locked it with "git worktree lock".',
  });
  rmSync(folder, { recursive: true });
  await repos.forget(folder);
  await open().finish(() => false);
  expect(lock()).toBe('mine');
});

test('one that somebody else had locked before is not taken for ours', async () => {
  const { folder, main, git, open, lock, note } = await lockWorld();
  rmSync(note);
  git(main, 'worktree', 'unlock', folder);
  git(main, 'worktree', 'lock', folder);
  await open().finish(() => true);
  expect([lock(), existsSync(note)]).toEqual(['', false]);
});

test('the next fluxd locks one that was made before, once', async () => {
  const { folder, main, git, open, lock, note } = await lockWorld();
  // As an earlier fluxd has left it.
  git(main, 'worktree', 'unlock', folder);
  rmSync(note);
  await open().finish(() => true);
  expect(lock()).toBe(ours);
  // Whoever takes it off wants it so.
  git(main, 'worktree', 'unlock', folder);
  await open().finish(() => true);
  expect(lock()).toBe('');
});

test('a repo that gives no answer holds up neither the start nor another repo', async () => {
  const { folder, main, git, open, before, filled, lock, note, ...given } = await lockWorld();
  git(main, 'worktree', 'unlock', folder);
  rmSync(note);
  before(`case "$*" in *'${main}/.git worktree'*) sleep 1000 ;; esac`);
  const next = open();
  let isOver = false;
  const finishing = next.finish(() => true).then(() => (isOver = true));
  const other = filled('team/other');
  personsClone({ ...given, git, open, before, filled }, other);
  const made = await next.worktree(wanted(other.name, { term: 2 }));
  expect([isOver, git(made.folder, 'status', '--porcelain')]).toEqual([false, '']);
  next.close();
  await finishing;
  expect(lock()).toBe('');
});

test.each([
  ['worktree lock', ''],
  // It is locked before that, where it was made.
  ['.git rev-parse', `locked ${ours}`],
])(
  'without an answer to %s it works all the same, and the next fluxd locks it at its place',
  async (asked, locked) => {
    const given = await gitWorld();
    const web = given.filled('team/web');
    const main = personsClone(given, web);
    given.before(`case "$*" in *'${asked}'*) exit 1 ;; esac`);
    const { folder } = await given.open().worktree(wanted(web.name));
    const list = (): string => given.git(main, 'worktree', 'list', '--porcelain');
    expect(
      list()
        .split('\n')
        .filter((line) => line.startsWith('locked'))
        .join(),
    ).toBe(locked);
    given.before('');
    await given.open().finish(() => true);
    expect(list()).toMatch(new RegExp(`^worktree ${folder}\n.*\n.*\nlocked ${ours}$`, 'mu'));
    expect(given.git(folder, 'status', '--porcelain')).toBe('');
  },
);

test('a folder of that name that is no worktree is left alone', async () => {
  const { folder, main, git, open, lock, note } = await lockWorld();
  git(main, 'worktree', 'remove', '--force', '--force', folder);
  rmSync(note);
  mkdirSync(folder);
  await open().finish(() => true);
  expect([existsSync(folder), lock()]).toEqual([true, undefined]);
});

// An earlier version makes the next one of the session at the same place, and knows of no note.
test('a new one at the same place is locked, though there is a note of the one before', async () => {
  const { folder, branch, main, git, open, lock } = await lockWorld();
  git(main, 'worktree', 'unlock', folder);
  git(main, 'worktree', 'remove', folder);
  git(main, 'worktree', 'add', '--quiet', '-B', branch, folder, 'HEAD');
  await open().finish(() => true);
  expect(lock()).toBe(ours);
});

test('a new one that cannot be locked is not taken for locked by the note of the one before', async () => {
  const { folder, name, repos, before, open, lock } = await lockWorld();
  rmSync(folder, { recursive: true });
  before(`case "$*" in *'worktree lock'*) exit 1 ;; esac`);
  await repos.worktree(wanted(name));
  expect(lock()).toBe('');
  before('');
  await open().finish(() => true);
  expect(lock()).toBe(ours);
});

test('with many in a repo that gives no answer, one in another repo is locked at once', async () => {
  const { main, data, git, open, before, filled, ...given } = await lockWorld();
  const other = personsClone({ ...given, data, git, open, before, filled }, filled('team/other'));
  const add = (repo: string, first: string): void => {
    const name = `${first}1234567-89ab-4cde-8f01-23456789abcd-2`;
    git(repo, 'worktree', 'add', '--quiet', '-b', `b${first}`, join(data, 'worktrees', name));
  };
  for (const first of ['1', '2', '3', '4', '5']) add(main, first);
  add(other, 'f');
  before(`case "$*" in *'${main}/.git '*) sleep 1000 ;; esac`);
  const next = open();
  const finishing = next.finish(() => true);
  await vi.waitFor(
    () => {
      expect(git(other, 'worktree', 'list', '--porcelain')).toContain(`locked ${ours}`);
    },
    { timeout: 5000 },
  );
  next.close();
  await finishing;
});

test('a repo that gave no answer once is asked no more at this start', async () => {
  const { folder, data } = await lockWorld();
  const places = ownWorktrees(data);
  const asked: string[] = [];
  const late: Git = {
    run: (_, args) => {
      asked.push(args.join(' '));
      return Promise.resolve({ how: 'late', code: null, output: '', said: '' });
    },
    hostOf: (alias) => Promise.resolve(alias),
    close: () => {},
  };
  places.notes.drop(folder);
  const standing = [folder, folder, folder];
  await worktreeLock.catchUp({ git: late, places, inTurn: inTurn() }, { lost: [], standing });
  expect(asked).toHaveLength(1);
});

test('the worktrees of a copied data folder are left to the other one', async () => {
  const { data, note, main, git, open } = await lockWorld();
  const list = (): string => git(main, 'worktree', 'list', '--porcelain');
  const before = list();
  rmSync(note);
  cpSync(data, `${data}-copy`, { recursive: true });
  await open({ folder: `${data}-copy` }).finish(() => true);
  expect(list()).toBe(before);
  expect(readdirSync(join(`${data}-copy`, 'worktrees'))).toHaveLength(1);
});

// On a Mac git writes such a name in another way than the folder has it.
test('with an accent in the name of the data folder, one is locked and forgotten as well', async () => {
  const { data, name, main, git, open } = await lockWorld();
  const folder = `${data}-e\u0301`;
  mkdirSync(folder);
  const repos = open({ folder });
  const made = await repos.worktree(wanted(name, { term: 2 }));
  const list = (): string => git(main, 'worktree', 'list', '--porcelain');
  expect(list().split(`locked ${ours}`)).toHaveLength(3);
  rmSync(made.folder, { recursive: true });
  await repos.forget(made.folder);
  expect(list()).not.toContain(made.branch);
});
