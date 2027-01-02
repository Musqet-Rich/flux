// @full-writes
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { expect, test } from 'vitest';

import { cutShort } from '../../test/cut-short.ts';
import { lockWorld } from '../../test/lock-world.ts';
import { wanted } from '../../test/wanted.ts';
import { ownWorktrees } from './own-worktrees.ts';
import { RepoError } from './repo-error.ts';

const ours = 'A Flux session uses it';

// The next one of the same session, with another number.
const second = (folder: string): string => folder.replace(/-1$/u, '-2');

test('a folder that is put back after git forgot it stays, and the next one is made beside it', async () => {
  const { folder, name, branch, repos, work, git } = await lockWorld();
  work();
  renameSync(folder, `${folder}-away`);
  await repos.forget(folder);
  renameSync(`${folder}-away`, folder);
  const made = await repos.worktree(wanted(name));
  expect(readFileSync(join(folder, '.env'), 'utf8')).toBe('mine');
  expect([made.folder, made.branch]).toEqual([second(folder), branch]);
  expect(made.text).toContain(`something at ${folder} already`);
  expect(git(made.folder, 'status', '--porcelain')).toBe('');
});

test.each(['ls-remote', 'fetch', 'worktree add', 'worktree lock'])(
  'one that is put back at %s keeps its files',
  async (asked) => {
    const { folder, name, repos, work, before, git } = await lockWorld();
    work();
    renameSync(folder, `${folder}-away`);
    before(`case "$*" in *'${asked}'*) mv '${folder}-away' '${folder}' 2>&- ;; esac`);
    const made = await repos.worktree(wanted(name));
    expect(existsSync(`${folder}-away`)).toBe(false);
    expect(readFileSync(join(folder, '.env'), 'utf8')).toBe('mine');
    expect(readFileSync(join(folder, 'file.txt'), 'utf8')).toBe('one');
    expect(made.folder).toBe(second(folder));
    expect(git(made.folder, 'status', '--porcelain')).toBe('');
  },
);

test('one that is back before git forgot it stays a worktree, with what is staged', async () => {
  const { folder, name, repos, work, git } = await lockWorld();
  work();
  const made = await repos.worktree(wanted(name));
  expect(made.folder).toBe(second(folder));
  expect(git(folder, 'status', '--porcelain')).toBe('A  .gitignore');
});

// To rename a folder to the place of an empty one would replace that without a word.
test.each(['mkdir', 'touch', 'ln -s nowhere'])(
  'what stands there last of all stays, also if made by %s',
  async (how) => {
    const { folder, name, repos, before } = await lockWorld();
    rmSync(folder, { recursive: true });
    before(`case "$*" in *'worktree lock'*) ${how} '${folder}' ;; esac`);
    const made = await repos.worktree(wanted(name));
    expect(made.folder).toBe(second(folder));
    expect(made.text).toContain(`something at ${folder} already`);
    const stands = lstatSync(folder);
    expect([stands.isDirectory(), stands.isFile(), stands.isSymbolicLink()]).toEqual([
      how === 'mkdir',
      how === 'touch',
      how === 'ln -s nowhere',
    ]);
  },
);

const noAnswer = `case "$*" in *'.git rev-parse'*) exit 1 ;; esac`;

test('a number that git still has to forget is not given again', async () => {
  const { folder, name, repos, before } = await lockWorld();
  rmSync(folder, { recursive: true });
  before(noAnswer);
  const made = await repos.worktree(wanted(name));
  expect(made.folder).toBe(second(folder));
  // There is nothing to say, as nothing stands there.
  expect(made.text).not.toContain('already');
});

test('one that had another number than its term is forgotten for the next one too', async () => {
  const { folder, name, branch, main, repos, before, git } = await lockWorld();
  renameSync(folder, `${folder}-away`);
  await repos.forget(folder);
  renameSync(`${folder}-away`, folder);
  const two = await repos.worktree(wanted(name));
  expect([two.folder, two.branch]).toEqual([second(folder), branch]);
  rmSync(two.folder, { recursive: true });
  before(noAnswer);
  await repos.forget(two.folder);
  before('');
  const made = await repos.worktree(wanted(name));
  expect([made.folder, made.branch]).toEqual([second(folder), branch]);
  expect(git(main, 'worktree', 'list').split('\n')).toHaveLength(2);
});

test('if it cannot get its place, the person is told where to look', async () => {
  const { folder, name, main, repos, before, git } = await lockWorld();
  const top = dirname(folder);
  rmSync(folder, { recursive: true });
  before(`case "$*" in *'worktree lock'*) chmod 555 '${top}' ;; esac`);
  const failed = repos.worktree(wanted(name));
  await expect(failed).rejects.toThrow(RepoError);
  await expect(failed).rejects.toThrow(`(EACCES). See whether fluxd may write in ${top} `);
  chmodSync(top, 0o755);
  before('');
  // What could not be deleted then goes with the next one.
  expect((await repos.worktree(wanted(name))).folder).toBe(folder);
  expect(readdirSync(top).join(' ')).not.toContain('.making-');
  expect(git(main, 'worktree', 'list')).not.toContain('.making-');
});

test('if it cannot be made, a folder that is back meanwhile stays, and nothing else', async () => {
  const { folder, name, main, repos, work, before, git } = await lockWorld();
  work();
  renameSync(folder, `${folder}-away`);
  const real = join(git(main, '--exec-path'), 'git');
  before(
    `case "$*" in *'worktree add'*) mv '${folder}-away' '${folder}'; ${real} "$@"; exit 1 ;; esac`,
  );
  await expect(repos.worktree(wanted(name))).rejects.toThrow('git failed');
  expect(readdirSync(dirname(folder))).toEqual([basename(folder)]);
  expect(readFileSync(join(folder, '.env'), 'utf8')).toBe('mine');
  expect(git(main, 'worktree', 'list').split('\n')).toHaveLength(1);
});

const steps = ['--git-common-dir', 'worktree add', 'worktree lock', '.git rev-parse'];

test.each(steps.flatMap((asked) => [`before ${asked}`, `after ${asked}`]))(
  'of one that was cut short %s the next start leaves nothing half done',
  async (at) => {
    const when = at.slice(0, at.indexOf(' '));
    const asked = at.slice(when.length + 1);
    const { data, name, git, open, list } = await cutShort(asked, when);
    const next = open();
    await next.finish(() => false);
    const made = await next.worktree(wanted(name));
    expect(git(made.folder, 'status', '--porcelain')).toBe('');
    expect(readdirSync(join(data, 'worktrees')).join(' ')).not.toContain('.making-');
    expect(list()).not.toContain('.making-');
    // Each has its folder, and ours is locked.
    expect(list()).not.toContain('prunable');
    expect(list()).toContain(`worktree ${made.folder}\n`);
    expect(list().split(`locked ${ours}`)).toHaveLength((await next.standing()).length + 1);
  },
);

test('one that is half made counts for none, and is named as such in one place', async () => {
  const { data, open } = await cutShort('worktree add', 'after');
  const top = join(data, 'worktrees');
  const names = readdirSync(top);
  expect(names).toEqual([expect.stringMatching(/^\.making-/u)]);
  mkdirSync(join(top, '.making-mine'));
  expect(ownWorktrees(data).unfinished()).toEqual(names.map((name) => join(top, name)));
  expect(await open().standing()).toEqual([]);
  await open().finish(() => true);
  expect(readdirSync(top)).toEqual(['.making-mine']);
});

test('a repo that gives no answer at the start has it forgotten once the next one is made', async () => {
  const { data, name, before, open, list } = await cutShort('worktree add', 'after');
  before(`case "$*" in *'.git rev-parse'*) exit 1 ;; esac`);
  await open().finish(() => true);
  expect(readdirSync(join(data, 'worktrees'))).toEqual([]);
  expect(list()).toContain('.making-');
  before('');
  expect((await open().worktree(wanted(name))).branch).toBe('flux-01234567');
  expect(list()).not.toContain('.making-');
});

test('one that was cut short is forgotten after the data folder was moved too', async () => {
  const { data, open, list } = await cutShort('worktree add', 'after');
  renameSync(data, `${data}-moved`);
  await open({ folder: `${data}-moved` }).finish(() => true);
  expect(list()).not.toContain('.making-');
});

test('one that has its place while git does not know it yet is not taken for half made', async () => {
  const { name, main, data, before, open, git } = await cutShort('--git-common-dir', 'before');
  before(`case "$*" in *'.git rev-parse'* | *'worktree lock'*) exit 1 ;; esac`);
  const { folder } = await open().worktree(wanted(name));
  before('');
  expect(git(main, 'worktree', 'list')).toContain('.making-');
  writeFileSync(join(folder, 'new.txt'), 'new');
  git(folder, 'add', 'new.txt');
  const session = '11111111-1111-4111-8111-111111111111';
  await open().worktree(wanted(name, { session }));
  expect(git(folder, 'status', '--porcelain')).toBe('A  new.txt');
  // Also while its folder is away.
  renameSync(folder, join(data, 'away'));
  await open().worktree(wanted(name, { session, term: 2 }));
  renameSync(join(data, 'away'), folder);
  expect(git(folder, 'status', '--porcelain')).toBe('A  new.txt');
});
