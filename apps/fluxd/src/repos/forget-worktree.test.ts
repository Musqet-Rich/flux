// @full-writes
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { expect, test } from 'vitest';

import { personsClone } from '../../test/git-world.ts';
import { lockWorld } from '../../test/lock-world.ts';
import { wanted } from '../../test/wanted.ts';

const ours = 'A Flux session uses it';

test('one that was deleted by hand is forgotten once its session is done with it, and its branch is free', async () => {
  const { folder, branch, main, git, take, lock, note } = await lockWorld();
  rmSync(folder, { recursive: true });
  git(main, 'worktree', 'prune', '--expire=now');
  expect(lock()).toBe(ours);
  const taken = await take();
  await Promise.all([taken.forget(), taken.clear()]);
  expect(lock()).toBeUndefined();
  expect(existsSync(note)).toBe(false);
  // It is still there, and nobody has it.
  git(main, 'checkout', '--quiet', branch);
});

test('whatever is at its place keeps all as it is', async () => {
  const { folder, repos, lock } = await lockWorld();
  await repos.forget(folder);
  expect([existsSync(folder), lock()]).toEqual([true, ours]);
  rmSync(folder, { recursive: true });
  writeFileSync(folder, 'a file');
  await repos.forget(folder);
  expect([existsSync(folder), lock()]).toEqual([true, ours]);
});

test.each(['.git rev-parse', 'worktree unlock'])(
  'one that is put back at %s stays as it was, with what is staged',
  async (asked) => {
    const { folder, main, repos, before, lock, work, git } = await lockWorld();
    work();
    renameSync(folder, `${folder}-away`);
    before(`case "$*" in *'${asked}'*) mv '${folder}-away' '${folder}' 2>&- ;; esac`);
    await repos.forget(folder);
    expect([existsSync(join(folder, '.env')), lock()]).toEqual([true, ours]);
    git(main, 'worktree', 'prune', '--expire=now');
    expect(git(folder, 'status', '--porcelain')).toBe('A  .gitignore');
  },
);

// git would take a clean folder away, with all that it ignores.
test('one that is put back as git forgets it keeps its files', async () => {
  const { folder, main, repos, before, lock, git } = await lockWorld();
  mkdirSync(join(main, '.git/info'), { recursive: true });
  writeFileSync(join(main, '.git/info/exclude'), '.env\n');
  writeFileSync(join(folder, '.env'), 'mine');
  expect(git(folder, 'status', '--porcelain')).toBe('');
  renameSync(folder, `${folder}-away`);
  before(`case "$*" in *'worktree remove'*) mv '${folder}-away' '${folder}' ;; esac`);
  await repos.forget(folder);
  expect(readFileSync(join(folder, '.env'), 'utf8')).toBe('mine');
  expect(readFileSync(join(folder, 'file.txt'), 'utf8')).toBe('one');
  expect(lock()).toBeUndefined();
});

test('the next fluxd has those forgotten that were deleted by hand, unless a session still has one', async () => {
  const { folder, open, lock } = await lockWorld();
  rmSync(folder, { recursive: true });
  await open().finish((one) => one === folder);
  expect(lock()).toBe(ours);
  await open().finish(() => false);
  expect(lock()).toBeUndefined();
});

test('with the disk of the worktrees away, none counts as deleted', async () => {
  const { folder, data, open, repos, lock } = await lockWorld();
  renameSync(join(data, 'worktrees'), join(data, 'away'));
  await open().finish(() => false);
  // The empty folder that a disk is put in.
  mkdirSync(join(data, 'worktrees'));
  await open().finish(() => false);
  await repos.forget(folder);
  expect(lock()).toBe(ours);
});

test('with all worktrees deleted meanwhile, a removal comes to its end', async () => {
  const { folder, take } = await lockWorld();
  const taken = await take();
  rmSync(dirname(folder), { recursive: true });
  await expect(taken.forget()).resolves.toBeUndefined();
  await expect(taken.clear()).resolves.toBeUndefined();
});

test('without a clear word from git nothing is done', async () => {
  const { folder, branch, main, git, repos, before, open, lock, note } = await lockWorld();
  rmSync(note);
  before(`case "$*" in *'.git rev-parse'*) exit 1 ;; esac`);
  await open().finish(() => true);
  expect(existsSync(note)).toBe(false);
  before('');
  await open().finish(() => true);
  // Locked and not noted, as by a fluxd that was killed in between.
  expect([existsSync(note), lock()]).toEqual([true, ours]);
  rmSync(folder, { recursive: true });
  before(`case "$*" in *'.git rev-parse'*) exit 1 ;; esac`);
  await repos.forget(folder);
  before('');
  expect([existsSync(note), lock()]).toEqual([true, ours]);
  // Somebody was quicker.
  git(main, 'worktree', 'remove', '--force', '--force', folder);
  await repos.forget(folder);
  expect(existsSync(note)).toBe(false);
  git(main, 'checkout', '--quiet', branch);
});

test('if git cannot forget it now, the next fluxd tries again', async () => {
  const { folder, repos, before, open, lock } = await lockWorld();
  rmSync(folder, { recursive: true });
  before(`case "$*" in *'worktree remove'*) exit 1 ;; esac`);
  await repos.forget(folder);
  expect(lock()).toBe('');
  before('');
  await open().finish(() => false);
  expect(lock()).toBeUndefined();
});

test('a note that says nothing of use is passed over', async () => {
  const { folder, repos, open, lock, note } = await lockWorld();
  rmSync(folder, { recursive: true });
  writeFileSync(note, 'web');
  await repos.forget(folder);
  await open().finish(() => false);
  expect(lock()).toBe(ours);
});

// As a fluxd leaves it that is killed after the step before.
test.each(['worktree unlock', 'worktree remove'])(
  'what was not done from %s on, the next fluxd does, or takes back',
  async (asked) => {
    const { folder, main, repos, before, open, lock, work, git, note } = await lockWorld();
    work();
    const away = `${folder}-away`;
    renameSync(folder, away);
    before(`case "$*" in *'${asked}'*) exit 1 ;; esac`);
    await repos.forget(folder);
    expect(existsSync(note)).toBe(true);
    before('');
    renameSync(away, folder);
    await open().finish(() => true);
    expect(lock()).toBe(ours);
    expect(git(main, 'worktree', 'list')).toContain(`${folder} `);
    git(main, 'worktree', 'prune', '--expire=now');
    expect(git(folder, 'status', '--porcelain')).toBe('A  .gitignore');
    rmSync(folder, { recursive: true });
    before(`case "$*" in *'${asked}'*) exit 1 ;; esac`);
    await repos.forget(folder);
    before('');
    await open().finish(() => false);
    expect([lock(), existsSync(note)]).toEqual([undefined, false]);
  },
);

test('after the data folder was moved, one that is back at its new place stays', async () => {
  const { folder, main, data, git, before, open, work, lock } = await lockWorld();
  work();
  renameSync(data, `${data}-moved`);
  const now = join(`${data}-moved`, 'worktrees', basename(folder));
  git(main, 'worktree', 'repair', now);
  renameSync(now, `${now}-away`);
  before(`case "$*" in *'worktree unlock'*) mv '${now}-away' '${now}' ;; esac`);
  await open({ folder: `${data}-moved` }).forget(folder);
  expect(existsSync(join(now, '.env'))).toBe(true);
  expect([git(now, 'status', '--porcelain'), lock()]).toEqual(['A  .gitignore', ours]);
});

test('after the data folder was moved, one that is there stays as its person wants it', async () => {
  const { folder, main, data, git, open, lock } = await lockWorld();
  renameSync(data, `${data}-moved`);
  const now = join(`${data}-moved`, 'worktrees', basename(folder));
  git(main, 'worktree', 'repair', now);
  git(main, 'worktree', 'unlock', now);
  await open({ folder: `${data}-moved` }).forget(folder);
  expect([existsSync(now), lock()]).toEqual([true, '']);
});

test('after the data folder was moved, git forgets one under its old place too', async () => {
  const { folder, main, data, git, open, lock, branch } = await lockWorld();
  renameSync(data, `${data}-moved`);
  rmSync(join(`${data}-moved`, 'worktrees', basename(folder)), { recursive: true });
  await open({ folder: `${data}-moved` }).finish(() => false);
  expect(lock()).toBeUndefined();
  git(main, 'checkout', '--quiet', branch);
});

test('one that is deleted in a copy of the data folder stays in the other', async () => {
  const { folder, data, git, open, lock, work } = await lockWorld();
  work();
  cpSync(data, `${data}-copy`, { recursive: true });
  rmSync(join(`${data}-copy`, 'worktrees', basename(folder)), { recursive: true });
  await open({ folder: `${data}-copy` }).finish(() => false);
  expect([git(folder, 'status', '--porcelain'), lock()]).toEqual(['A  .gitignore', ours]);
});

test('whatever else is at its place by then, nothing is deleted', async () => {
  const { folder, repos, before, lock } = await lockWorld();
  rmSync(folder, { recursive: true });
  before(`case "$*" in *'.git rev-parse'*) echo mine > '${folder}' ;; esac`);
  await repos.forget(folder);
  expect([readFileSync(folder, 'utf8'), lock()]).toEqual(['mine\n', ours]);
});

test('one that somebody has moved elsewhere stays known to git', async () => {
  const { folder, main, data, git, repos, lock, note } = await lockWorld();
  git(main, 'worktree', 'unlock', folder);
  git(main, 'worktree', 'move', folder, join(data, 'mine'));
  await repos.forget(folder);
  expect([lock(), existsSync(note)]).toEqual(['', false]);
  expect(git(join(data, 'mine'), 'status', '--porcelain')).toBe('');
});

test('a worktree of another repo at a place that git still has for a deleted one is not touched', async () => {
  const { folder, main, top, git, repos, lock, filled, ...given } = await lockWorld();
  const other = personsClone({ ...given, git, top, filled }, filled('team/other'));
  const theirs = join(top, 'theirs');
  git(main, 'worktree', 'add', '--quiet', '-b', 'old', theirs);
  rmSync(theirs, { recursive: true });
  git(other, 'worktree', 'add', '--quiet', '-b', 'new', theirs);
  rmSync(folder, { recursive: true });
  await repos.forget(folder);
  expect(lock()).toBeUndefined();
  expect(git(theirs, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('new');
});

test('one that was put aside is not deleted as long as it cannot be noted', async () => {
  const { folder, open, take, lock, note } = await lockWorld();
  await take();
  rmSync(note);
  mkdirSync(`${note}.new`);
  await open().finish(() => false);
  expect([readdirSync(dirname(folder)).length, lock()]).toEqual([2, ours]);
  rmSync(`${note}.new`, { recursive: true });
  await open().finish(() => false);
  expect([readdirSync(dirname(folder)), lock()]).toEqual([[], undefined]);
});

test.each(['worktree unlock', 'worktree remove'])(
  'what was not done from %s on, making the next one does',
  async (asked) => {
    const { folder, name, main, branch, repos, before, git } = await lockWorld();
    rmSync(folder, { recursive: true });
    before(`case "$*" in *'${asked}'*'.lost-'*) exit 1 ;; esac`);
    await repos.forget(folder);
    before('');
    const made = await repos.worktree(wanted(name));
    expect(made.branch).toBe(branch);
    expect(git(main, 'worktree', 'list')).not.toContain('.lost-');
  },
);

test('one that is deleted in a copy stays in the other, also while that is away', async () => {
  const { folder, data, git, open, lock, work } = await lockWorld();
  work();
  cpSync(data, `${data}-copy`, { recursive: true, preserveTimestamps: true });
  renameSync(data, `${data}-away`);
  rmSync(join(`${data}-copy`, 'worktrees', basename(folder)), { recursive: true });
  await open({ folder: `${data}-copy` }).finish(() => false);
  renameSync(`${data}-away`, data);
  expect([git(folder, 'status', '--porcelain'), lock()]).toEqual(['A  .gitignore', ours]);
});

test('what an earlier try has left in the repo is no hindrance', async () => {
  const { folder, main, repos, lock } = await lockWorld();
  const own = join(main, '.git/worktrees', basename(folder));
  writeFileSync(join(own, 'gitdir.flux'), 'x', { mode: 0o444 });
  rmSync(folder, { recursive: true });
  await repos.forget(folder);
  expect(lock()).toBeUndefined();
});
