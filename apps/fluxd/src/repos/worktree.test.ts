import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import type { Remote } from '../../test/git-remotes.ts';
import type { GitWorld } from '../../test/git-world.ts';
import { gitWorld, personsClone } from '../../test/git-world.ts';
import { wanted } from '../../test/wanted.ts';

interface World extends GitWorld {
  web: Remote;
  // The main checkout of the person.
  main: string;
}

const withClone = async (): Promise<World> => {
  const world = await gitWorld();
  const web = world.filled('team/web');
  return { ...world, web, main: personsClone(world, web) };
};

const file = (folder: string): string => readFileSync(join(folder, 'file.txt'), 'utf8');

test('it starts from what the remote has now, on a new branch, in a folder of its own', async () => {
  const { web, main, data, git, open } = await withClone();
  const commit = web.commit('two');
  const made = await open().worktree(wanted(web.name));
  expect(made).toEqual({
    folder: join(data, 'worktrees', '01234567-89ab-4cde-8f01-23456789abcd-1'),
    repo: { remote: 'example.invalid/team/web', box: null, folder: null },
    branch: 'flux-01234567',
    text: 'This session has a folder of its own, on the branch "flux-01234567". It starts from "main" of example.invalid/team/web, as the remote has it now.',
  });
  expect(git(made.folder, 'rev-parse', 'HEAD')).toBe(commit);
  expect(git(made.folder, 'branch', '--show-current')).toBe('flux-01234567');
  // The local branch is as old as it was, and no way for a push into the default one is laid.
  expect(git(main, 'log', '-1', '--format=%s', 'main')).toBe('one');
  expect(git(main, 'config', '--get-regexp', '^branch\\.')).not.toContain('flux-');
});

test('neither the main checkout nor another worktree changes', async () => {
  const { web, main, data, git, open } = await withClone();
  const other = join(data, 'other');
  git(main, 'worktree', 'add', '--quiet', '-b', 'other', other);
  for (const folder of [main, other]) {
    writeFileSync(join(folder, 'file.txt'), 'changed');
    writeFileSync(join(folder, 'new.txt'), 'new');
  }
  git(main, 'add', 'new.txt');
  const look = (): string[] =>
    [main, other].map((folder) => git(folder, 'status', '--porcelain=v2', '--branch', '-uall'));
  // How far the remote is ahead is news, and no change.
  const before = look().map((text) => text.replaceAll(/^# branch\.ab.*$/gmu, ''));
  web.commit('two');
  await open().worktree(wanted(web.name));
  expect(look().map((text) => text.replaceAll(/^# branch\.ab.*$/gmu, ''))).toEqual(before);
  expect([file(main), file(other)]).toEqual(['changed', 'changed']);
});

test('what the person fetched last stays, and nobody else on the box can look into a worktree', async () => {
  const { web, main, data, git, open } = await withClone();
  git(main, 'fetch', '--quiet', 'origin', 'main');
  const fetched = readFileSync(join(main, '.git', 'FETCH_HEAD'), 'utf8');
  web.commit('two');
  await open().worktree(wanted(web.name));
  expect(readFileSync(join(main, '.git', 'FETCH_HEAD'), 'utf8')).toBe(fetched);
  expect(statSync(join(data, 'worktrees')).mode & 0o777).toBe(0o700);
});

test('the default branch is the one that the remote has by now', async () => {
  const { web, git, open } = await withClone();
  web.commit('new', 'trunk');
  git(web.folder, 'symbolic-ref', 'HEAD', 'refs/heads/trunk');
  const { folder, text } = await open().worktree(wanted(web.name));
  expect(file(folder)).toBe('new');
  expect(text).toContain('"trunk"');
});

test('a branch that is named is the one of the remote, and a push goes back there', async () => {
  const { web, main, git, open } = await withClone();
  web.commit('old', 'topic');
  web.fetchedBy(main, 'topic');
  git(main, 'branch', '--quiet', 'topic', 'origin/topic');
  web.commit('new', 'topic');
  const { folder, branch } = await open().worktree(wanted(web.name, { branch: 'topic' }));
  expect([branch, file(folder)]).toEqual(['topic', 'new']);
  expect(git(folder, 'rev-parse', '--abbrev-ref', 'topic@{upstream}')).toBe('origin/topic');
});

test('a push of a named branch that this box never had goes to the remote too', async () => {
  const { web, git, open } = await withClone();
  web.commit('new', 'topic');
  const { folder } = await open().worktree(wanted(web.name, { branch: 'topic' }));
  expect(git(folder, 'rev-parse', '--abbrev-ref', 'topic@{upstream}')).toBe('origin/topic');
});

test('a named branch that is checked out, or has commits of its own, is left as it is', async () => {
  const { web, main, git, open } = await withClone();
  const inUse = await open().worktree(wanted(web.name, { branch: 'main' }));
  expect(inUse.branch).toBe('main-01234567');
  expect(inUse.text).toContain('"main" itself is in use on this box');
  expect(git(main, 'branch', '--show-current')).toBe('main');

  web.commit('theirs', 'topic');
  git(main, 'branch', '--quiet', '--no-track', 'topic', 'main');
  git(main, 'checkout', '--quiet', 'topic');
  git(main, 'commit', '--quiet', '--allow-empty', '-m', 'mine');
  git(main, 'checkout', '--quiet', 'main');
  const ahead = await open().worktree(wanted(web.name, { branch: 'topic', term: 2 }));
  expect([ahead.branch, file(ahead.folder)]).toEqual(['topic-01234567', 'theirs']);
  expect(git(main, 'log', '-1', '--format=%s', 'topic')).toBe('mine');
});

test('a branch of the person that has another name only in capitals does not move', async () => {
  const { web, main, git, open } = await withClone();
  git(main, 'checkout', '--quiet', '-b', 'fix');
  web.commit('two', 'Fix');
  const made = await open().worktree(wanted(web.name, { branch: 'Fix' }));
  expect([made.branch, file(made.folder)]).toEqual(['Fix-01234567', 'two']);
  expect(git(main, 'log', '-1', '--format=%s')).toBe('one');
  expect(git(main, 'status', '--porcelain')).toBe('');
});

test('a checkout without a commit gets none, though its branch is the one that is named', async () => {
  const world = await gitWorld();
  const { git, top } = world;
  const web = world.filled('team/web');
  const main = join(top, 'web');
  git(top, 'init', '--quiet', main);
  git(main, 'remote', 'add', 'origin', `https://${web.name}`);
  const made = await world.open().worktree(wanted(web.name, { branch: 'main' }));
  expect(made.branch).toBe('main-01234567');
  expect(git(main, 'branch', '--list', 'main')).toBe('');
});

test('a named branch that follows another remote keeps that, and stays where it is', async () => {
  const world = await withClone();
  const { web, main, git, open } = world;
  const fork = world.filled('me/web');
  git(main, 'remote', 'add', 'fork', `https://${fork.name}`);
  fork.fetchedBy(main, 'main', 'fork');
  git(main, 'branch', '--quiet', '--track', 'topic', 'fork/main');
  web.commit('two', 'topic');
  const { branch } = await open().worktree(wanted(web.name, { branch: 'topic' }));
  expect(branch).toBe('topic-01234567');
  expect(git(main, 'rev-parse', '--abbrev-ref', 'topic@{upstream}')).toBe('fork/main');
  expect(git(main, 'log', '-1', '--format=%s', 'topic')).toBe('one');
});

test.each([
  ['topic', 'topic/mine', 'topic-01234567'],
  ['topic/theirs', 'topic', 'flux-01234567'],
])('%s where the box has %s gets another name', async (branch, here, own) => {
  const { web, main, git, open } = await withClone();
  web.commit('two', branch);
  git(main, 'branch', '--quiet', here);
  const made = await open().worktree(wanted(web.name, { branch }));
  expect([made.branch, file(made.folder)]).toEqual([own, 'two']);
});

test('a named branch in the middle of a rebase is left alone', async () => {
  const { web, main, git, open } = await withClone();
  web.commit('two', 'topic');
  web.fetchedBy(main, 'topic');
  git(main, 'checkout', '--quiet', 'topic');
  // It stops there, and the branch is checked out nowhere by its name.
  const todo = 'sequence.editor=echo break >';
  git(main, '-c', todo, 'rebase', '--quiet', '--interactive', 'HEAD~1');
  const made = await open().worktree(wanted(web.name, { branch: 'topic' }));
  expect(made.branch).toBe('topic-01234567');
});

test('a branch that only this box has is not taken in its place', async () => {
  const { web, main, git, open } = await withClone();
  git(main, 'branch', '--quiet', 'local');
  const asking = open().worktree(wanted(web.name, { branch: 'local' }));
  await expect(asking).rejects.toThrow('The remote has no branch "local".');
});

test.each(['--upload-pack=touch x', '-b', 'a..b', 'a b', 'x:y', '@{-1}', '$(touch x)', 'a\0b'])(
  'a branch called %j is refused and does nothing',
  async (branch) => {
    const { web, data, open } = await withClone();
    const asking = open().worktree(wanted(web.name, { branch }));
    await expect(asking).rejects.toThrow('of a branch');
    expect(existsSync(join(data, 'worktrees', '01234567-89ab-4cde-8f01-23456789abcd-1'))).toBe(
      false,
    );
  },
);

test('a name that would be a command is only a name', async () => {
  const { web, data, open } = await withClone();
  web.commit('odd', '$(touch${IFS}x);`y`&');
  const made = await open().worktree(wanted(web.name, { branch: '$(touch${IFS}x);`y`&' }));
  expect(file(made.folder)).toBe('odd');
  expect(existsSync(join(data, 'x'))).toBe(false);
});

test('a remote that cannot be reached gives no old code', async () => {
  const { web, main, git, data, open } = await withClone();
  git(main, 'config', `url.${data}/none.insteadOf`, web.https.replace('.git', ''));
  await expect(open().worktree(wanted(web.name))).rejects.toThrow(/^The server says/u);
  expect(existsSync(join(data, 'worktrees', '01234567-89ab-4cde-8f01-23456789abcd-1'))).toBe(false);
  expect(git(main, 'branch', '--list', 'flux-*')).toBe('');
});

test.each([
  ['ls-remote', 500],
  // It answers what comes before that, which takes a moment.
  ['fetch', 1000],
])('one that never answers a %s is given up', async (step, fetchWithin) => {
  const { web, home, before, open } = await withClone();
  web.commit('two');
  const reached = join(home, 'reached');
  before(`case "$*" in *" ${step} "*) touch "${reached}"; exec sleep 1000;; esac`);
  const asking = open({ fetchWithin }).worktree(wanted(web.name));
  await expect(asking).rejects.toThrow('The server did not answer within 1 seconds.');
  // The words are the same if an earlier step took all the time.
  expect(existsSync(reached)).toBe(true);
});

test('a fetch that was turned away does no harm if its commit is there', async () => {
  const { web, before, open } = await withClone();
  before('case "$*" in *" fetch "*) exit 1;; esac');
  expect(file((await open().worktree(wanted(web.name))).folder)).toBe('one');
});

test('without a remote it starts from the branch of the repo itself', async () => {
  const world = await gitWorld();
  const { git, top, open } = world;
  const folder = join(top, 'own');
  git(top, 'init', '--quiet', folder);
  const empty = open().worktree(wanted({ box: BOX, folder }));
  await expect(empty).rejects.toThrow('The repo has no commit yet');
  writeFileSync(join(folder, 'file.txt'), 'own');
  git(folder, 'add', '.');
  git(folder, 'commit', '--quiet', '-m', 'one');
  const made = await open().worktree(wanted({ box: BOX, folder }));
  expect(made.repo).toEqual({ box: BOX, folder, remote: null });
  expect(made.text).toContain('because the repo has no remote that another computer could reach.');
  expect(file(made.folder)).toBe('own');
  const none = open().worktree(wanted({ box: BOX, folder }, { branch: 'no' }));
  await expect(none).rejects.toThrow('The repo on this box has no branch "no".');
  const noRepo = open().worktree(wanted({ box: BOX, folder: top }));
  await expect(noRepo).rejects.toThrow('There is no git repo in');
});

test('a remote without a commit says so', async () => {
  const world = await gitWorld();
  const web = world.remote('team/web');
  personsClone(world, web);
  const asking = world.open().worktree(wanted(web.name));
  await expect(asking).rejects.toThrow('The remote has no default branch. It may be empty.');
});

test('what a try has left that was cut short is put right by the next one', async () => {
  const { web, main, data, git, open } = await withClone();
  const first = await open().worktree(wanted(web.name));
  // The log knows nothing of it yet, and the next fluxd begins again.
  writeFileSync(join(first.folder, 'file.txt'), 'half');
  // As git locks it while it makes one.
  git(main, 'worktree', 'unlock', first.folder);
  git(main, 'worktree', 'lock', '--reason', 'initializing', first.folder);
  const other = join(data, 'other');
  git(main, 'worktree', 'add', '--quiet', '-b', 'other', other);
  const commit = web.commit('two');
  const again = await open().worktree(wanted(web.name));
  expect([again.folder, again.branch]).toEqual([first.folder, first.branch]);
  expect(git(again.folder, 'rev-parse', 'HEAD')).toBe(commit);
  expect(git(again.folder, 'status', '--porcelain')).toBe('');
  expect(git(main, 'worktree', 'list')).toContain(other);
});

test('if the files cannot be written, nothing is left of it', async () => {
  const { web, main, data, git, before, open } = await withClone();
  // Like a git that is killed halfway, and so could not clean up itself.
  const half = 'while [ "$1" != -- ]; do shift; done; mkdir -p "$2"; echo half > "$2/file.txt"';
  before(
    `case "$*" in *"worktree add"*) ${half}; echo "fatal: No space left on device" >&2; exit 128;; esac`,
  );
  await expect(open().worktree(wanted(web.name))).rejects.toThrow('The disk of this box is full.');
  expect(existsSync(join(data, 'worktrees', '01234567-89ab-4cde-8f01-23456789abcd-1'))).toBe(false);
  expect(git(main, 'worktree', 'list').split('\n')).toHaveLength(1);
});

test('many sessions of one repo get theirs at once', async () => {
  const { web, open } = await withClone();
  const repos = open();
  const ids = ['a', 'b', 'c', 'd', 'e'].map((one) => one.repeat(8));
  const all = await Promise.all(ids.map((id) => repos.worktree(wanted(web.name, { session: id }))));
  expect(all.map(({ branch }) => branch)).toEqual(ids.map((id) => `flux-${id}`));
});

test('many that want one branch of one repo at once all get a worktree, and one of them the branch', async () => {
  const { web, open } = await withClone();
  web.commit('new', 'topic');
  const repos = open();
  const made = await Promise.all(
    ['a', 'b', 'c', 'd', 'e'].map((one) =>
      repos.worktree(wanted(web.name, { branch: 'topic', session: `${one}1234567` })),
    ),
  );
  expect(new Set(made.map(({ branch }) => branch)).size).toBe(5);
  expect(made.filter(({ branch }) => branch === 'topic')).toHaveLength(1);
});
