import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import type { FolderWorld } from '../../test/folder-world.ts';
import { folderWorld, tryToLeadOut } from '../../test/folder-world.ts';
import type { TakenFile } from '../../test/taken.ts';
import { taken } from '../../test/taken.ts';
import { RepoError } from '../repos/repo-error.ts';

interface World extends FolderWorld {
  // Where temporary files are.
  readonly temp: string;
  readonly take: (path: string) => Promise<TakenFile>;
  // By the agent of a session in this folder.
  readonly from: (folder: string, path: string, isOwn?: boolean) => Promise<TakenFile>;
  // What the agent hears.
  readonly why: (path: string) => Promise<string>;
  // In a session with this folder.
  readonly whyFrom: (folder: string, path: string) => Promise<string>;
}

const put = (path: string): void => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, 'hunter2');
};

const whyNot = (step: Promise<TakenFile>): Promise<string> =>
  step
    .then(() => 'it was sent')
    .catch((error: unknown) => (error instanceof RepoError ? error.message : 'a fault'));

const world = async (): Promise<World> => {
  const made = await folderWorld();
  const { folder, top } = made;
  const temp = join(top, 'temp');
  mkdirSync(temp);
  const from: World['from'] = (own, path, isOwn = false) =>
    taken(made, { folder: own, isOwn, temps: [temp, join(top, 'none')] }, path);
  return {
    ...made,
    temp,
    from,
    take: (path) => from(folder, path),
    why: (path) => whyNot(from(folder, path)),
    whyFrom: (own, path) => whyNot(from(own, path)),
  };
};

test('a file is taken by its full path or from the folder, also through a link in there', async () => {
  const { folder, temp, take, write } = await world();
  write('out/é 1.md', '# One');
  writeFileSync(join(temp, 'two.txt'), 'two');
  symlinkSync('out', join(folder, 'latest'));
  const bytes = Buffer.from('# One');
  expect(await take('out/é 1.md')).toEqual({ name: 'é 1.md', bytes });
  expect(await take(join(folder, 'out', 'é 1.md'))).toEqual({ name: 'é 1 2.md', bytes });
  expect(await take('latest/é 1.md')).toEqual({ name: 'é 1 3.md', bytes });
  expect(await take(join(temp, 'two.txt'))).toMatchObject({ name: 'two.txt' });
  write('empty');
  expect((await take('empty')).bytes).toHaveLength(0);
});

test('nothing leads out of the folder', async () => {
  const made = await world();
  const { outside, folder, why } = made;
  tryToLeadOut(made);
  const out = [`${outside}/secret`, '../outside/secret', 'to-file', 'to-folder/secret'];
  const said = await Promise.all([...out, '/dev/zero', 'to-device'].map((one) => why(one)));
  expect(said.filter((text) => !text.startsWith('This file is outside'))).toEqual([]);
  // An agent that is told to make a copy would do so.
  const git = ['.git/config', 'deep/.git/config', 'to-git/config', 'to-deep/.git/config'];
  const kept = await Promise.all(git.map((one) => why(one)));
  expect(new Set(kept).size).toBe(1);
  expect(kept[0]).toContain('keeps for itself');
  expect(kept[0]).not.toMatch(/copy/iu);
  const gone = await Promise.all(
    ['nowhere', 'a\0b', 'to-itself', 'x'.repeat(5000)].map((one) => why(one)),
  );
  expect(gone.filter((text) => !text.startsWith('There is no file'))).toEqual([]);
  expect(await why('deep')).toContain('This is a folder');
  expect(await why(folder)).toContain('outside');
  expect(await why('pipe')).toContain('a pipe, a socket or a device');
});

test('what fluxd keeps is never given, but for the worktree of the session itself', async () => {
  const { data, top, take, git, from } = await world();
  const own = join(data, 'worktrees', 'one-1');
  git(top, 'init', '--quiet', own);
  writeFileSync(join(own, 'a.txt'), 'a');
  writeFileSync(join(data, 'log.db'), 'hunter2');
  expect(await from(own, 'a.txt', true)).toMatchObject({ name: 'a.txt' });
  const kept = {
    code: 'not_found',
    message: expect.stringContaining('keeps for itself') as string,
  };
  await expect(from(own, '../../log.db', true)).rejects.toMatchObject(kept);
  // A session around it, and one that somebody opened in it.
  await expect(from(top, join(data, 'log.db'), false)).rejects.toMatchObject(kept);
  await expect(from(data, 'log.db', false)).rejects.toMatchObject(kept);
  await expect(take(join(data, 'log.db'))).rejects.toMatchObject(kept);
});

test('a file whose name says that it holds secrets stays where it is', async () => {
  const { folder, write, why, git } = await world();
  git(folder, 'init', '--quiet');
  const secret =
    `.env .ENV .env.local .env_local .envrc prod.env key.pem tls.KEY a.p12 a.pfx id_rsa id_ed25519 .netrc
    .npmrc credentials .credentials.json .ssh/config .aws/a.txt sub/.gnupg/a`.split(/\s+/u);
  for (const one of secret) write(one, 'hunter2');
  symlinkSync('.env', join(folder, 'plain.txt'));
  const said = await Promise.all([...secret, 'plain.txt'].map((one) => why(one)));
  expect(said.filter((text) => !text.includes('holds passwords or keys'))).toEqual([]);
  const open = '.env.example .env.sample id_rsa.pub keys.ts environment.md credentials.md'.split(
    ' ',
  );
  for (const one of open) write(one);
  expect(new Set(await Promise.all(open.map((one) => why(one))))).toEqual(new Set(['it was sent']));
});

test('what an app is not shown outside a repo is not sent from there either', async () => {
  const { home, temp, git, whyFrom } = await world();
  const inHome = ['.zsh_history', '.config/app/a.txt', 'notes/.hidden', 'notes/a.txt'];
  for (const path of [...inHome, 'code/web/.github/a.yml']) put(join(home, path));
  for (const path of ['.hidden/a.txt', 'a.txt']) put(join(temp, path));
  symlinkSync('.zsh_history', join(home, 'plain.txt'));
  git(home, 'init', '--quiet', 'code/web');
  const hidden = [...inHome.slice(0, 3), 'plain.txt', join(temp, '.hidden/a.txt')];
  const said = await Promise.all(hidden.map((path) => whyFrom(home, path)));
  expect(said.filter((text) => !text.startsWith('Outside a repo'))).toEqual([]);
  const shown = ['notes/a.txt', 'code/web/.github/a.yml', join(temp, 'a.txt')];
  const sent = await Promise.all(shown.map((path) => whyFrom(home, path)));
  expect(new Set(sent)).toEqual(new Set(['it was sent']));
  // A session that somebody opened in such a folder.
  expect(await whyFrom(join(home, '.config'), 'app/a.txt')).toContain('Outside a repo');
});

test('one that is shut is not taken, and the agent hears why', async () => {
  const { folder, write, why } = await world();
  write('shut', 'a');
  chmodSync(join(folder, 'shut'), 0);
  expect(await why('shut')).toContain('it is shut for it');
  execFileSync('chmod', ['600', join(folder, 'shut')]);
  expect(await why('shut')).toBe('it was sent');
});
