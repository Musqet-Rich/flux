import { mkdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import type { Git } from './open-git.ts';
import type { Ran } from './run-program.ts';
import { whatWouldGo } from './what-would-go.ts';

// What git says to a command that begins with this, in the worktree (`: status`) or in a repo in it
// (`inner: status`). Of several answers each is given once, and the last from then on.
type Says = Readonly<Record<string, readonly Partial<Ran>[]>>;

const done = (output: string, more: Partial<Ran> = {}): Partial<Ran> => ({ output, ...more });
const none: Partial<Ran> = { how: 'failed', code: 1 };

// With nothing in the way: all is committed, and pushed.
const fine: Says = {
  ': rev-parse': [done('last\n')],
  ': remote': [done('origin\n')],
  'inner: rev-parse --verify': [none],
};

interface World {
  readonly folder: string;
  readonly own: string;
  readonly asked: string[];
  readonly look: () => ReturnType<typeof whatWouldGo>;
}

const world = async (says: Says = {}): Promise<World> => {
  const top = await tempFolder();
  const [folder, own] = [join(top, 'worktree'), join(top, 'own')];
  mkdirSync(folder);
  mkdirSync(own);
  const asked: string[] = [];
  const left = new Map(Object.entries({ ...fine, ...says }).map(([key, all]) => [key, [...all]]));
  const git: Git = {
    run: (at, args) => {
      const all = args.filter((one) => one !== '--no-optional-locks').join(' ');
      const line = `${relative(folder, at)}: ${all}`;
      asked.push(line);
      const [, answers = []] = [...left].find(([key]) => line.startsWith(key)) ?? [];
      const answer = answers.length > 1 ? answers.shift() : answers[0];
      return Promise.resolve({ how: 'done', code: 0, output: '', said: '', ...answer });
    },
    hostOf: (alias) => Promise.resolve(alias),
    close: () => {},
  };
  return { folder, own, asked, look: () => whatWouldGo(git, { folder, own, merged: [] }) };
};

const inner = async (says: Says = {}): Promise<World> => {
  const all = await world(says);
  mkdirSync(join(all.folder, 'inner/.git'), { recursive: true });
  return all;
};

const why = (words: string): unknown => ({ why: expect.stringContaining(words) as unknown });

test('an answer that was cut off is none', async () => {
  const { look } = await world({ ': status': [done('!! a\0', { isCut: true })] });
  await expect(look()).rejects.toThrow('git could not say');
});

test('git is asked for changes in submodules too, and after a change for nothing more', async () => {
  const { look, asked } = await world({ ': status': [done('?? a\0')] });
  expect(await look()).toEqual(why('without a commit'));
  expect(asked).toEqual([expect.stringContaining('--ignore-submodules=none')]);
});

test('files that git was told to overlook count if they are there', async () => {
  const { folder, look } = await world({ ': ls-files': [done('H a.txt\0S b.txt\0')] });
  expect(await look()).toEqual({ ignored: [] });
  writeFileSync(join(folder, 'b.txt'), '');
  expect(await look()).toEqual(why('overlook'));
});

test('while git looks for a bad commit there it stays', async () => {
  const { own, look } = await world();
  writeFileSync(join(own, 'BISECT_LOG'), '');
  expect(await look()).toEqual(why('in the middle'));
});

test('a commit that was made while its folders were looked through keeps it', async () => {
  const { look } = await world({ ': rev-list': [done(''), done('newer\n')] });
  expect(await look()).toEqual(why('is not pushed'));
});

test('a store of commits without files keeps it', async () => {
  const { folder, look } = await world();
  for (const one of ['objects', 'refs'])
    mkdirSync(join(folder, 'copy.git', one), { recursive: true });
  expect(await look()).toEqual({ ignored: [] });
  writeFileSync(join(folder, 'copy.git/HEAD'), '');
  expect(await look()).toEqual(why('without its files'));
});

test('what a repo in it ignores is named from the worktree on', async () => {
  const { look } = await inner({
    ': status': [done('!! .env\0')],
    'inner: status': [done('!! out/\0')],
  });
  expect(await look()).toEqual({ ignored: ['.env', 'inner/out/'] });
});

test.each<[string, Says]>([
  ['a change', { 'inner: status': [done(' M a.txt\0')] }],
  ['something put away', { 'inner: rev-parse --verify': [done('abc\n')] }],
  ['no clear word about that', { 'inner: rev-parse --verify': [{ how: 'late', code: null }] }],
  ['a change that git overlooks', { 'inner: ls-files': [done('h .git\0')] }],
  ['a commit of its own', { 'inner: rev-list': [done('abc\n')] }],
])('a repo in it with %s keeps it', async (_, says) => {
  const { look } = await inner(says);
  expect(await look()).toEqual(why('another repo with work of its own: inner'));
});

test('a repo in it is asked for all its branches', async () => {
  const { look, asked } = await inner();
  expect(await look()).toEqual({ ignored: [] });
  expect(asked).toContain('inner: rev-list --max-count=1 HEAD --branches --not --remotes');
});
