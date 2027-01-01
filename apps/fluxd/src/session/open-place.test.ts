import type { BoxRepo } from '@flux/protocol';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { openWorld, type OpenWorld } from '../../test/open-world.ts';
import { NoBranchError } from '../repos/no-branch-error.ts';
import { RepoError } from '../repos/repo-error.ts';

const named = (remote: string): { remote: string; box: null; folder: null } => ({
  remote,
  box: null,
  folder: null,
});
const here = (remote: string, folder: string): BoxRepo => ({
  repo: named(remote),
  folder,
  branch: 'main',
});
const web = here('example.com/team/web', '/code/web');
// One without a remote, whose folder is really there.
const notesIn = async (box: string): Promise<BoxRepo> => {
  const folder = join(box, 'repos', 'notes');
  await mkdir(folder, { recursive: true });
  return { repo: { box: BOX, folder, remote: null }, folder, branch: 'main' };
};

const knowing = async (
  ...more: readonly BoxRepo[]
): Promise<OpenWorld & { readonly notes: BoxRepo }> => {
  const world = await openWorld();
  const notes = await notesIn(world.box.folder);
  world.known.push(web, notes, here('example.com/team/website', '/code/website'), ...more);
  return { ...world, notes };
};

test.each([
  ['its last part', 'web', web.repo],
  ['two parts, in other letters', 'Team/WEB', web.repo],
  ['its whole name', 'example.com/team/web', web.repo],
  ['an address with a password', 'https://me:hunter2@example.com/team/web.git', web.repo],
  ['the folder of its clone', '/code/web', web.repo],
  ['one that is not here', 'git@example.com:team/new.git', named('example.com/team/new')],
])('a repo by %s', async (_, repo, wanted) => {
  const { ask, orders, checked, box } = await knowing();
  expect(await ask({ message: 'Do this.', repo, branch: 'topic' })).toMatchObject({
    failed: false,
  });
  expect(checked).toEqual([{ repo: wanted, branch: 'topic' }]);
  expect(orders()[0]).toMatchObject({ repo: wanted, branch: 'topic' });
  expect(box.bodies('command').at(-1)?.needs).toEqual(['worktree']);
  expect(JSON.stringify(box.bodies('command'))).not.toContain('hunter2');
});

test('one without a remote gets a worktree too, as that has to be said', async () => {
  const { ask, orders, notes } = await knowing();
  const { text } = await ask({ message: 'Do this.', repo: 'notes' });
  expect(orders()[0]).toMatchObject({ repo: notes.repo, worktree: true });
  expect(text).toContain(`It gets a worktree of "${notes.folder}" from the default branch`);
  expect(text).not.toContain('cloned');
});

test('without a worktree it works in the folder itself', async () => {
  const world = await openWorld();
  const folder = world.box.folder;
  world.known.push(here('example.com/team/web', folder));
  const answers = await Promise.all(
    ['web', folder].map((repo) => world.ask({ message: 'Do this.', repo, worktree: false })),
  );
  const text = expect.stringContaining('itself, where others may work too.') as unknown;
  expect(answers).toMatchObject([{ text }, { text }]);
  const repo = { box: BOX, folder, remote: null };
  expect(world.orders()).toMatchObject([{ repo }, { repo }]);
  expect(world.checked).toEqual([]);
});

test.each([
  ['no name', { repo: '' }, 'The repo could not be read.'],
  ['no text', { repo: 7 }, 'The repo could not be read.'],
  ['only a slash and an ending', { repo: '.git/' }, 'This box knows no repo of that name. Give'],
  ['a branch that reads as an option', { repo: 'web', branch: '--x' }, 'The branch could not be'],
  ['a branch without a repo', { branch: 'topic' }, 'Name the repo as well.'],
  ['a worktree without a repo', { worktree: true }, 'Name the repo as well.'],
  ['a worktree that is no yes or no', { repo: 'web', worktree: 'no' }, 'Give true or false'],
  ['a branch in the folder itself', { repo: 'web', branch: 'x', worktree: false }, 'as it is'],
  [
    'two parts that no repo ends in',
    { repo: 'tean/web' },
    'knows no repo of that name. Names like',
  ],
  ['part of a name', { repo: 'we' }, 'Names like it: "example.com/team/web", "example.com/team/w'],
  ['a slip', { repo: 'nites' }, 'knows no repo of that name. Names like it: "/'],
  ['nothing like it', { repo: 'hunter2' }, 'This box knows no repo of that name. Give one of'],
  [
    'the folder of one that is not here',
    { repo: 'example.com/team/wep', worktree: false },
    'This box does not have that repo yet. Names like it: "example.com/team/web". Leave out',
  ],
  [
    'a folder that is not there',
    { repo: '/not/there', worktree: false },
    'the folder is not there',
  ],
])('%s is refused in words', async (_, input, words) => {
  const { ask, opened, checked } = await knowing();
  const answer = await ask({ message: 'Do this.', ...input });
  expect(answer.failed).toBe(true);
  expect(answer.text).toContain(words);
  expect(answer.text).not.toContain('hunter2');
  expect(opened()).toEqual([]);
  expect(checked).toEqual([]);
});

test('a name that more than one ends in is not guessed', async () => {
  const { ask, orders } = await knowing(here('example.com/other/web', '/code/other'));
  const { text } = await ask({ message: 'Do this.', repo: 'web' });
  expect(text).toContain('that name: "example.com/team/web", "example.com/other/web". Give the');
  expect(orders()).toEqual([]);
});

test.each<[string, string, Error, string]>([
  [
    'a repo that its remote does not have',
    'example.com/team/wep',
    new RepoError('The remote has no such repo.'),
    'The remote has no such repo. Check the repo that you named. Names like it: "example.com/team/web".',
  ],
  [
    'a repo that is here and does not answer',
    'web',
    new RepoError('The remote did not answer.'),
    'The remote did not answer. Check the repo that you named.',
  ],
  [
    'a start point that is not there',
    'web',
    new NoBranchError('topic', 'The remote'),
    'The remote has no branch "topic". Name a branch that is there, or leave it out',
  ],
])('%s is refused before anything is opened', async (_, repo, error, words) => {
  const { ask, orders, answerCheck } = await knowing();
  answerCheck(() => Promise.reject(error));
  const answer = await ask({ message: 'Do this.', repo });
  expect(answer.failed).toBe(true);
  expect(answer.text).toContain(words);
  expect(orders()).toEqual([]);
});

const mayLack =
  'Flux did not get through all folders where it looks for repos, so it may be there all the same.';

test.each([
  ['a name', { repo: 'nites' }, `No repo of that name was found. ${mayLack} Names like it: "/`],
  [
    'a name, with what to give',
    { repo: 'nites' },
    'Give one of its own names, its full folder, or the address of the remote',
  ],
  [
    'an address, for its folder',
    { repo: 'https://example.com/team/new', worktree: false },
    `That repo was not found. ${mayLack} Give its full folder. Or leave out "worktree": then Flux looks for it to the end, and clones it if it is not there. If a folder gives no answer, it waits for that.`,
  ],
  [
    'an address, for a worktree',
    { repo: 'https://example.com/team/new' },
    `The repo was not found. ${mayLack} It is looked for to the end, and cloned if it is not there, which can take a while. If a folder gives no answer, it waits for that.`,
  ],
])('where the list of repos was cut, the answer to %s says so', async (_, input, text) => {
  const { ask, cutShort } = await knowing();
  cutShort();
  expect((await ask({ message: 'Do this.', ...input })).text).toContain(text);
});
