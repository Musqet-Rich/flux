// @full-writes
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { expect, test } from 'vitest';

import type { FirstRepo } from '../../test/git-remotes.ts';
import { type GitWorld, gitWorld, personsClone } from '../../test/git-world.ts';
import { wanted } from '../../test/wanted.ts';
import type { Leaving, Taken } from './leave-worktree.ts';
import type { Repos } from './open-repos.ts';

const { session } = wanted('');

interface World extends GitWorld {
  readonly web: FirstRepo;
  readonly main: string;
  readonly repos: Repos;
  // The worktree of the session, and its branch.
  readonly folder: string;
  readonly branch: string;
  // Writes a file there.
  readonly put: (name: string, text?: string) => void;
  readonly commit: () => string;
  readonly look: (merged?: readonly string[], at?: string) => Promise<Leaving>;
}

const world = async (): Promise<World> => {
  const given = await gitWorld();
  const web = given.filled('team/web');
  const main = personsClone(given, web);
  const repos = given.open();
  const { folder, branch } = await repos.worktree(wanted(web.name));
  return {
    ...given,
    web,
    main,
    repos,
    folder,
    branch,
    put: (name, text = 'new') => {
      mkdirSync(dirname(join(folder, name)), { recursive: true });
      writeFileSync(join(folder, name), text);
    },
    commit: () => {
      given.git(folder, 'commit', '--quiet', '--all', '--allow-empty', '-m', 'work');
      return given.git(folder, 'rev-parse', 'HEAD');
    },
    look: (merged = [], at = folder) => repos.leaving({ session, folder: at, merged }),
  };
};

const free: Leaving = { ignored: [], take: expect.any(Function) as () => Taken };
const why = (words: string): unknown => ({ why: expect.stringContaining(words) as unknown });

const take = (leaving: Leaving): Taken => {
  if ('why' in leaving) throw new Error(leaving.why);
  return leaving.take();
};

test('one with nothing of its own goes, folder and all, and its branch stays', async () => {
  const { folder, branch, data, main, git, put, look } = await world();
  put('.gitignore', '.env\nout/\n');
  git(folder, 'add', '.gitignore');
  git(folder, 'commit', '--quiet', '-m', 'work');
  const last = git(folder, 'rev-parse', 'HEAD');
  put('.env');
  put('out/a.txt');
  put('out/b.txt');
  const leaving = await look([last]);
  expect(leaving).toEqual({ ...free, ignored: ['.env', 'out/'] });
  expect(existsSync(folder)).toBe(true);
  const taken = take(leaving);
  expect(existsSync(folder)).toBe(false);
  await taken.forget();
  await taken.clear();
  expect(readdirSync(join(data, 'worktrees'))).toEqual([]);
  expect(git(main, 'worktree', 'list', '--porcelain').match(/^worktree /gmu)).toHaveLength(1);
  expect(git(main, 'rev-parse', branch)).toBe(last);
});

test('what has no commit, and a commit that is only here, keep it', async () => {
  const { folder, git, put, commit, look, repos, web, branch } = await world();
  expect(await look()).toEqual(free);
  put('new.txt');
  expect(await look()).toEqual(why('without a commit'));
  git(folder, 'add', 'new.txt');
  expect(await look()).toEqual(why('without a commit'));
  const last = commit();
  expect(await look()).toEqual(why('is not pushed'));
  // Another pull request of the session was merged, and not this work.
  expect(await look([web.first])).toEqual(why('is not pushed'));
  expect(await look([last])).toEqual(free);
  git(folder, 'push', '--quiet', 'origin', branch);
  expect(await look()).toEqual(free);
  // Without the button only what was merged goes.
  const settled = { session, folder, isMergedOnly: true };
  const other = await repos.leaving({ ...settled, merged: [web.first] });
  expect(other).toEqual(why('No merged pull request'));
  expect(await repos.leaving({ ...settled, merged: [last] })).toEqual(free);
});

test('git is asked for what it was told to overlook, and is not in the middle of anything', async () => {
  const { folder, git, put, look } = await world();
  git(folder, 'update-index', '--assume-unchanged', 'file.txt');
  put('file.txt', 'changed');
  expect(await look()).toEqual(why('overlook'));
  git(folder, 'update-index', '--no-assume-unchanged', 'file.txt');
  git(folder, 'checkout', '--quiet', 'file.txt');
  const own = git(folder, 'rev-parse', '--absolute-git-dir');
  writeFileSync(join(own, 'MERGE_HEAD'), '');
  expect(await look()).toEqual(why('in the middle'));
  renameSync(join(own, 'MERGE_HEAD'), join(own, 'locked'));
  expect(await look()).toEqual(why('locked it'));
  // A lock that goes while it is looked at is none.
  rmSync(join(own, 'locked'));
  symlinkSync('nothing', join(own, 'locked'));
  expect(await look()).toEqual(free);
});

test('a repo inside it, also where git does not look, keeps it by its own work', async () => {
  const { folder, git, put, web, look } = await world();
  put('.gitignore', 'deep/\n');
  git(folder, 'add', '.gitignore');
  git(folder, 'commit', '--quiet', '-m', 'work');
  const last = git(folder, 'rev-parse', 'HEAD');
  const inner = join(folder, 'deep/inner');
  mkdirSync(dirname(inner), { recursive: true });
  web.cloneInto(inner);
  expect(await look([last])).toEqual({ ...free, ignored: ['deep/'] });
  git(inner, 'commit', '--quiet', '--allow-empty', '-m', 'only here');
  expect(await look([last])).toEqual(why('deep/inner'));
});

test('a repo without a remote needs the work in the branch it is on itself', async () => {
  const { top, git, open, data } = await gitWorld();
  const notes = join(top, 'notes');
  git(top, 'init', '--quiet', notes);
  git(notes, 'commit', '--quiet', '--allow-empty', '-m', 'one');
  const repos = open();
  const repo = { box: 'x', folder: notes, remote: null };
  const { folder, branch } = await repos.worktree({ ...wanted(''), repo });
  expect(dirname(folder)).toBe(join(data, 'worktrees'));
  git(folder, 'commit', '--quiet', '--allow-empty', '-m', 'two');
  const look = () => repos.leaving({ session, folder, merged: [] });
  expect(await look()).toEqual(why('has no remote'));
  git(notes, 'merge', '--quiet', branch);
  expect(await look()).toEqual(free);
});

test('only a worktree that Flux made for this session goes, and never through a link', async () => {
  const { folder, main, data, git, look, repos } = await world();
  const other = { session: '11111111-1111-4111-8111-111111111111', merged: [] };
  expect(await repos.leaving({ ...other, folder })).toEqual(why('no worktree that Flux'));
  expect(await look([], main)).toEqual(why('no worktree that Flux'));
  // The person's own worktree, and a whole repo, under names as Flux gives them.
  const named = (term: number): string => join(data, 'worktrees', `${session}-${String(term)}`);
  const elsewhere = join(data, 'elsewhere', `${session}-1`);
  git(main, 'worktree', 'add', '--quiet', '-b', 'mine', elsewhere);
  expect(await look([], elsewhere)).toEqual(why('no worktree that Flux'));
  symlinkSync(elsewhere, named(2));
  expect(await look([], named(2))).toEqual(why('no worktree that Flux'));
  symlinkSync(join(data, 'worktrees'), join(data, 'link'));
  renameSync(main, named(3));
  expect(await look([], named(3))).toEqual(why('no worktree that Flux'));
  // A folder that is not there counts as gone already.
  expect(await look([], named(4))).toEqual(free);
});

test('without a clear word from git it is not said that it may go', async () => {
  const { before, look } = await world();
  before('case "$*" in *status*) exit 1 ;; esac');
  await expect(look()).rejects.toThrow('git could not say what is in it');
});

test('one that was put aside comes back, by itself or by the next fluxd if the log names it', async () => {
  const { folder, open, look, git } = await world();
  take(await look()).back();
  expect(await look()).toEqual(free);
  take(await look());
  expect(existsSync(folder)).toBe(false);
  const finished = open().finish((one) => one === folder);
  expect(readFileSync(join(folder, 'file.txt'), 'utf8')).toBe('one');
  await finished;
  expect(git(folder, 'status', '--porcelain')).toBe('');
});

test('one that the log names no more is deleted by the next fluxd, and one made anew stays', async () => {
  const { folder, open, look, repos, web, data, main, git } = await world();
  take(await look());
  await open().finish(() => false);
  expect(readdirSync(join(data, 'worktrees'))).toEqual([]);
  expect(git(main, 'worktree', 'list', '--porcelain')).not.toContain(basename(folder));
  await repos.worktree(wanted(web.name));
  take(await look());
  await repos.worktree(wanted(web.name));
  await open().finish(() => true);
  const name = basename(folder);
  expect(readdirSync(join(data, 'worktrees')).toSorted()).toEqual([`.repo-${name}`, name]);
  expect(git(folder, 'status', '--porcelain')).toBe('');
});

test('one that moved with the data folder is not taken for gone', async () => {
  const { folder, data, put, open } = await world();
  put('new.txt');
  const moved = `${data}-moved`;
  renameSync(data, moved);
  const repos = open({ folder: moved });
  expect(repos.isGone(folder)).toBe(false);
  expect(await repos.leaving({ session, folder, merged: [] })).toEqual(
    why('no worktree that Flux'),
  );
  expect(repos.isGone(join(moved, 'worktrees', `${session}-2`))).toBe(true);
});

test('what is saved or committed while its folders are looked through keeps it', async () => {
  const { folder, git, before, look } = await world();
  // The remotes are asked for once all else is known, and before the folders.
  before(`case "$*" in *' remote' | remote) echo late > late.txt ;; esac`);
  expect(await look()).toEqual(why('without a commit'));
  git(folder, 'add', 'late.txt');
  git(folder, 'commit', '--quiet', '-m', 'work');
  git(folder, 'push', '--quiet', 'origin', 'HEAD');
  before(`case "$*" in *rev-list*)
    [ -e ../once ] || { touch ../once; echo late > late.txt; git add .; git commit -qm late; } ;;
  esac`);
  expect(await look()).toEqual(why('is not pushed'));
});

// Two of them, in a commit of the worktree. Gives that one.
const withSubmodules = ({ folder, git, filled }: World): string => {
  for (const name of ['a', 'b']) {
    const { folder: from } = filled(`team/${name}`);
    git(folder, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', from, name);
  }
  git(folder, 'commit', '--quiet', '-m', 'work');
  return git(folder, 'rev-parse', 'HEAD');
};

test('submodules with nothing of their own do not keep it', async () => {
  const given = await world();
  expect(await given.look([withSubmodules(given)])).toEqual(free);
});

test('the commits of a submodule keep it, also after its files were taken away', async () => {
  const given = await world();
  const { folder, git, look } = given;
  const last = withSubmodules(given);
  git(join(folder, 'b'), 'commit', '--quiet', '--allow-empty', '-m', 'only here');
  git(folder, 'submodule', '--quiet', 'deinit', '--force', 'b');
  expect(await look([last])).toEqual(why('without its files'));
});

test('the worktrees that stand are told, and nothing else that lies beside them', async () => {
  const { repos, folder, put } = await world();
  put('file');
  const beside = dirname(folder);
  mkdirSync(join(beside, 'my-notes'));
  writeFileSync(join(beside, `${session}-7`), 'a file');
  symlinkSync(folder, join(beside, `${session}-8`));
  const all = await repos.standing();
  expect(all).toEqual([{ folder, session, changed: expect.any(Number) as number }]);
});

test('a worktree is clean until something in it has no commit, and what git ignores counts for nothing', async () => {
  const { repos, folder, put, commit, git } = await world();
  const isClean = (): Promise<boolean> => repos.isClean(folder);
  expect(await isClean()).toBe(true);
  put('.gitignore', '.env\n');
  expect(await isClean()).toBe(false);
  git(folder, 'add', '.gitignore');
  expect(await isClean()).toBe(false);
  // It is not pushed, and nothing is lost by that.
  commit();
  put('.env', 'secret');
  expect(await isClean()).toBe(true);
  put('.gitignore', '');
  expect(await isClean()).toBe(false);
});

test('one that is gone has nothing without a commit, and of what is no repo nobody can say', async () => {
  const { repos, data, top } = await world();
  expect(await repos.isClean(join(data, 'worktrees', 'not-there'))).toBe(true);
  await expect(repos.isClean(dirname(top))).rejects.toThrow('git could not say');
});
