import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, test } from 'vitest';

import type { FolderWorld } from '../../test/folder-world.ts';
import { folderWorld } from '../../test/folder-world.ts';
import { RepoError } from '../repos/repo-error.ts';
import { shownNames } from './shown-names.ts';

interface HomeWorld extends FolderWorld {
  readonly put: (...paths: string[]) => void;
  readonly names: (folder: string, path?: string) => Promise<string[]>;
  // Whether nothing of these is listed or read in this folder.
  readonly areShut: (folder: string, ...paths: string[]) => Promise<boolean>;
}

const codeOf = (error: unknown): unknown => (error instanceof RepoError ? error.code : error);

const isShut = async (step: Promise<unknown>): Promise<boolean> =>
  (await step.catch(codeOf)) === 'not_found';

// A session without a repo is in the home folder.
const homeWorld = async (): Promise<HomeWorld> => {
  const world = await folderWorld();
  const { home, files } = world;
  return {
    ...world,
    put: (...paths) => {
      for (const path of paths) {
        mkdirSync(dirname(join(home, path)), { recursive: true });
        writeFileSync(join(home, path), 'hunter2');
      }
    },
    names: async (folder, path) => (await files.list(folder, path)).files.map(({ name }) => name),
    areShut: async (folder, ...paths) => {
      const all = paths.flatMap((path) => [
        isShut(files.list(folder, path)),
        isShut(files.read(folder, { path, from: 0 })),
      ]);
      return (await Promise.all(all)).every(Boolean);
    },
  };
};

test('no key or sign-in is shown from the home folder, and a repo in it is', async () => {
  const { home, git, put, names, areShut } = await homeWorld();
  put('.ssh/id', '.claude/.credentials.json', 'notes/.env', 'notes/a.txt');
  git(home, 'init', '--quiet', 'code/web');
  put('code/web/.env', 'code/web/.env.example', 'code/web/.github/a.yml');
  put('code/web/.gitignore');
  writeFileSync(join(home, 'code/web/.gitignore'), '.env\n');
  symlinkSync('.ssh', join(home, 'to-ssh'));
  symlinkSync('notes', join(home, '.to-notes'));
  expect(await names(home)).toEqual(['code', 'notes', 'to-ssh']);
  expect(await names(home, 'notes')).toEqual(['a.txt']);
  expect(await names(home, 'code/web')).toEqual(['.github', '.env.example', '.gitignore']);
  expect(await names(home, 'code/web/.github')).toEqual(['a.yml']);
  const ways = [
    '.ssh',
    '.ssh/id',
    '.SSH/id',
    '.claude/.credentials.json',
    '.to-notes',
    'to-ssh/id',
  ];
  expect(await areShut(home, ...ways, 'notes/.env', 'code/web/.env')).toBe(true);
});

test('a home folder that is in git itself shows no more', async () => {
  const { home, git, put, names, areShut } = await homeWorld();
  git(home, 'init', '--quiet');
  put('.ssh/id', 'notes/.env', 'notes/a.txt');
  expect(await names(home)).toEqual(['code', 'notes']);
  expect(await areShut(home, '.ssh', '.ssh/id', 'notes/.env')).toBe(true);
});

test('a session in a folder that is passed over has no files, unless that is a repo', async () => {
  const { home, git, put, names, files } = await homeWorld();
  put('.claude/skills/a.txt', '.dotfiles/.zshrc', '.dotfiles/a.txt');
  const notFound = { code: 'not_found' };
  await expect(files.list(join(home, '.claude'))).rejects.toMatchObject(notFound);
  await expect(files.list(join(home, '.claude/skills'))).rejects.toMatchObject(notFound);
  await expect(files.list(join(home, '.dotfiles'))).rejects.toMatchObject(notFound);
  git(home, 'init', '--quiet', '.dotfiles');
  expect(await names(join(home, '.dotfiles'))).toEqual(['.zshrc', 'a.txt']);
});

test.runIf(process.platform === 'darwin')(
  'right below the home of a Mac also the folders are shut that hold no code',
  async () => {
    const { home, put, names, areShut } = await homeWorld();
    put('Library/Keychains/a', 'Documents/a.txt', 'notes/Library/a.txt');
    expect(await names(home)).toEqual(['code', 'notes']);
    expect(await names(home, 'notes/Library')).toEqual(['a.txt']);
    const ways = ['Library', 'library/Keychains/a', 'Documents/a.txt', 'DOCUMENTS/a.txt'];
    // This disk takes the first letter of it for an S as well.
    expect(await areShut(home, ...ways, 'Mu\u017Fic')).toBe(true);
  },
);

test('where the home folder itself is does not count', () => {
  expect(shownNames.isInShown('/srv/.homes/one', '/srv/.homes/one')).toBe(true);
  expect(shownNames.isInShown('/srv/.homes/one/code', '/srv/.homes/one')).toBe(true);
  expect(shownNames.isInShown('/srv/.homes/one/.ssh', '/srv/.homes/one')).toBe(false);
  expect(shownNames.isInShown('/srv/.homes/two', '/srv/.homes/one')).toBe(false);
});
