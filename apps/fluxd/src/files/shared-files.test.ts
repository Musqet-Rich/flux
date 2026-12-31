// @full-writes
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import type { FolderWorld } from '../../test/folder-world.ts';
import { folderWorld, tryToLeadOut } from '../../test/folder-world.ts';
import { freeRoom } from '../../test/free-room.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import { RepoError } from '../repos/repo-error.ts';

const plenty = 2 ** 40;
const megabyte = 1_048_576;

interface World extends FolderWorld {
  // The shared folder, and a path in it.
  readonly shared: string;
  readonly at: (path: string) => string;
  readonly names: () => string[];
}

const world = async (): Promise<World> => {
  const made = await folderWorld();
  const shared = join(made.data, 'files');
  return { ...made, shared, at: (path) => join(shared, path), names: () => readdirSync(shared) };
};

const codeOf = (error: unknown): unknown => (error instanceof RepoError ? error.code : error);

test('there is a folder from the start, for the user of fluxd only, and nobody has to make it again', async () => {
  const { shared, files } = await world();
  expect(files.shared.folder).toBe(shared);
  expect(statSync(shared).mode & 0o777).toBe(0o700);
  rmSync(shared, { recursive: true });
  expect(await files.shared.list()).toEqual({ files: [], isCut: false });
});

test('agents that give the same name at once each get one of their own', async () => {
  const { files, top, at, names } = await world();
  const folders = Array.from({ length: 12 }, (_, number) => join(top, `session-${String(number)}`));
  for (const folder of folders) {
    mkdirSync(folder);
    writeFileSync(join(folder, 'report.md'), folder);
  }
  const given = await Promise.all(folders.map((folder) => files.give(folder, 'report.md')));
  const each = given.map(({ path }) => readFileSync(at(path), 'utf8'));
  expect(each).toEqual(folders);
  // Each in its place, and none of them half.
  const numbered = Array.from({ length: 11 }, (_, number) => `report ${String(number + 2)}.md`);
  expect(names().toSorted()).toEqual(['report.md', ...numbered].toSorted());
});

test('a file that is there already is pointed at, by what files.read says of it', async () => {
  const { files, folder, at, names } = await world();
  mkdirSync(at('july'));
  writeFileSync(at('july/sums.csv'), 'a,b');
  const given = await files.give(folder, at('july/sums.csv'));
  expect(given).toMatchObject({ name: 'sums.csv', path: 'july/sums.csv', size: 3 });
  const read = async (): Promise<string> =>
    (await files.shared.read({ path: given.path, from: 0 })).version;
  expect(await read()).toBe(given.version);
  // Nobody could be told of it, and it is not ours to delete.
  await given.undo();
  expect(names()).toEqual(['july']);
  appendFileSync(at('july/sums.csv'), ',c');
  expect(await read()).not.toBe(given.version);
});

test('one that was only looked at, or whose rights are others, was not changed', async () => {
  const { files, folder, write, at } = await world();
  write('a.txt', 'one');
  const { path, version } = await files.give(folder, 'a.txt');
  // The disk notes this as it does what a Mac writes on a file that somebody opens.
  chmodSync(at(path), 0o640);
  expect(await files.shared.read({ path, from: 0 })).toMatchObject({ version });
});

test('a copy has the version that files.read says, and can be taken back', async () => {
  const { files, folder, write, names } = await world();
  write('a.txt', 'one');
  const [first, second] = [await files.give(folder, 'a.txt'), await files.give(folder, 'a.txt')];
  const part = await files.shared.read({ path: first.path, from: 0 });
  expect(part).toMatchObject({ version: first.version, size: 3 });
  await second.undo();
  expect(names()).toEqual(['a.txt']);
});

test('nothing in it is larger than an app may have, and it is read from any place', async () => {
  const { files, folder, write } = await world();
  write('large.bin');
  execFileSync(
    'dd',
    [
      'if=/dev/zero',
      `of=${join(folder, 'large.bin')}`,
      'bs=1',
      'count=0',
      `seek=${String(30 * megabyte)}`,
    ],
    { stdio: 'ignore' },
  );
  appendFileSync(join(folder, 'large.bin'), 'end');
  const { path, size } = await files.give(folder, 'large.bin');
  expect(size).toBe(30 * megabyte + 3);
  const { data } = await files.shared.read({ path, from: 30 * megabyte });
  expect(Buffer.from(data, 'base64url').toString()).toBe('end');
  const own = files.read(folder, { path: 'large.bin', from: 0 });
  await expect(own).rejects.toMatchObject({ code: 'too_much' });
});

test('a copy that nobody waits for any more ends at its next piece, and nothing of it stays', async () => {
  const { files, folder, names } = await world();
  writeFileSync(join(folder, 'large.bin'), new Uint8Array(5 * megabyte));
  const answers = [true, true, false];
  const copied: number[] = [];
  const isWanted = (): boolean => {
    copied.push(...names().map((name) => statSync(join(files.shared.folder, name)).size));
    return answers.shift() === true;
  };
  await expect(files.give(folder, 'large.bin', isWanted)).rejects.toThrow('being ended');
  expect(copied).toEqual([0, megabyte, 2 * megabyte]);
  expect(names()).toEqual([]);
  // The next one does not wait for it.
  await expect(files.give(folder, 'large.bin')).resolves.toMatchObject({ size: 5 * megabyte });
});

test('nothing leads out of it, and what git or Flux keeps for itself is not in it', async () => {
  const made = await world();
  const { outside, shared, files, git, folder } = made;
  const write = (path: string, text = ''): void => {
    mkdirSync(join(shared, path, '..'), { recursive: true });
    writeFileSync(join(shared, path), text);
  };
  tryToLeadOut({ ...made, folder: shared, write, git });
  write('.hidden', 'hunter2');
  write('node_modules/a.js');
  const { files: rows } = await files.shared.list();
  expect(rows.map(({ name }) => name).filter((name) => !name.startsWith('to-'))).toEqual([
    'deep',
    'pipe',
  ]);
  const ways =
    `.. ../log.db ../../outside/secret deep/../../secret ./deep deep// . / ${outside}/secret a\0b
    ${'x'.repeat(5000)} to-file to-folder to-folder/secret to-device to-itself to-deep/.git/config .git
    .git/config .GIT/config deep/.git/config to-git/config pipe nowhere .hidden node_modules
    node_modules/a.js`.split(/\s+/u);
  const each = ways.flatMap((path) => [
    files.shared.list(path).catch(codeOf),
    files.shared.read({ path, from: 0 }).catch(codeOf),
  ]);
  expect(new Set(await Promise.all(each))).toEqual(new Set(['not_found']));
  const pointed = ['to-file', 'pipe', '.hidden', 'deep', 'nowhere'].map((path) =>
    files.give(folder, join(shared, path)),
  );
  // The first is a link to one among the temporary files, so that is copied, and its name is taken.
  const said = await Promise.all(pointed.map((one) => one.then(({ path }) => path).catch(codeOf)));
  expect(said).toEqual(['to-file 2', 'failed', 'failed', 'failed', 'not_found']);
});

test('what a repo in it ignores is neither shown nor given', async () => {
  const { shared, at, files, git, folder } = await world();
  git(shared, 'init', '--quiet', 'web');
  writeFileSync(at('web/.gitignore'), '*.log\n');
  for (const name of ['a.log', 'a.txt']) writeFileSync(at(`web/${name}`), name);
  const { files: rows } = await files.shared.list('web');
  expect(rows.map(({ name }) => name)).toEqual(['.gitignore', 'a.txt']);
  const ignored = files.shared.read({ path: 'web/a.log', from: 0 });
  await expect(ignored).rejects.toMatchObject({ code: 'not_found' });
  await expect(files.give(folder, at('web/a.log'))).rejects.toThrow(RepoError);
  expect(await files.give(folder, at('web/a.txt'))).toMatchObject({ path: 'web/a.txt' });
});

test.each([
  ['a link', symlinkSync],
  [
    'a file',
    (_: string, path: string) => {
      writeFileSync(path, '');
    },
  ],
])('%s in place of the folder is not used', async (_, put) => {
  const { shared, outside, files, folder, write, open, data } = await world();
  write('a.txt', 'a');
  rmSync(shared, { recursive: true });
  put(outside, shared);
  // Also by a fluxd that starts then: it goes on without it.
  const asked = [files, open({ folder: data }).files].flatMap(({ shared: one, give }) => [
    one.list(),
    one.read({ path: 'secret', from: 0 }),
    give(folder, 'a.txt'),
  ]);
  const why = asked.map((one) => one.then(() => 'done').catch(String));
  expect(new Set(await Promise.all(why))).toEqual(
    new Set([expect.stringContaining('is a link or no folder') as unknown]),
  );
  expect(readdirSync(outside)).toEqual(['secret']);
});

test('a folder that becomes a link later leads nowhere', async () => {
  const { at, files, outside } = await world();
  mkdirSync(at('sub'));
  writeFileSync(at('sub/secret'), 'mine');
  expect(await files.shared.read({ path: 'sub/secret', from: 0 })).toMatchObject({ size: 4 });
  renameSync(at('sub'), at('old'));
  symlinkSync(outside, at('sub'));
  const read = files.shared.read({ path: 'sub/secret', from: 0 });
  await expect(read).rejects.toMatchObject({ code: 'not_found' });
});

test('a file that is written to while it is copied is refused, and nothing of it stays', async () => {
  const { files, folder, write, names } = await world();
  write('growing.log', 'x'.repeat(3 * megabyte));
  // Whenever the room is looked at: once before the copy, and once for each piece.
  freeRoom(() => {
    appendFileSync(join(folder, 'growing.log'), 'more');
    return plenty;
  });
  await expect(files.give(folder, 'growing.log')).rejects.toThrow('was changed while Flux read it');
  expect(names()).toEqual([]);
});

test('a disk that gets full while a file is copied refuses it, and nothing of it stays', async () => {
  const { files, folder, write, names, at } = await world();
  write('a.bin', 'x'.repeat(5 * megabyte));
  const sizes: number[] = [];
  // Others write to it too.
  let left = (256 + 10) * megabyte;
  freeRoom(() => {
    sizes.push(...names().map((name) => statSync(at(name)).size));
    left -= 2 * megabyte;
    return left;
  });
  await expect(files.give(folder, 'a.bin')).rejects.toThrow(DiskFullError);
  expect(sizes).toEqual([0, 0, 1, 2].map((many) => many * megabyte));
  expect(names()).toEqual([]);
});

test('a half copy is not shown, and only that is cleared at the next start', async () => {
  const { at, files, folder, names, open, data } = await world();
  const part = `.flux-${crypto.randomUUID()}.part`;
  const others = ['.flux-notes.part', `${part}.txt`, 'mine.part'];
  for (const name of [part, ...others]) writeFileSync(at(name), 'half');
  const inside = `.flux-${crypto.randomUUID()}.part`;
  mkdirSync(at(inside));
  expect((await files.shared.list()).files.map(({ name }) => name)).toEqual(['mine.part']);
  await expect(files.give(folder, at(part))).rejects.toThrow('begins with a dot');
  open({ folder: data });
  expect(names().toSorted()).toEqual([...others, inside].toSorted());
});
