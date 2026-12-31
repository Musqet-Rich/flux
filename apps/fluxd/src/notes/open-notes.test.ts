import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { type Notes, openNotes } from './open-notes.ts';

interface World extends Notes {
  readonly data: string;
  readonly said: string[];
}

const world = async (): Promise<World> => {
  const data = await tempFolder();
  const said: string[] = [];
  const notes = openNotes(data, (one) => {
    said.push(one);
  });
  return { ...notes, data, said };
};

test('the file is made empty, and nobody else of this computer reads it', async () => {
  const { data, path, begin, read, said } = await world();
  expect(path('one')).toBe(join(data, 'notes', 'one.md'));
  // An agent that has not begun has none, and that is nothing odd.
  expect(read('one')).toBeUndefined();
  begin('one');
  expect(read('one')).toBe('');
  expect(statSync(path('one')).mode & 0o777).toBe(0o600);
  expect(statSync(join(data, 'notes')).mode & 0o777).toBe(0o700);
  expect(said).toEqual([]);
});

test('what an agent wrote stays, also with another fluxd in the same folder', async () => {
  const { data, path, begin } = await world();
  begin('one');
  writeFileSync(path('one'), 'Two open.');
  begin('one');
  const again = openNotes(data, () => {});
  again.begin('one');
  expect(again.read('one')).toBe('Two open.');
});

test('only the notes of the session that is erased go', async () => {
  const { path, begin, forget } = await world();
  begin('one');
  begin('two');
  await forget('one');
  await forget('never-had-any');
  expect([existsSync(path('one')), existsSync(path('two'))]).toEqual([false, true]);
  mkdirSync(path('one'));
  await forget('one');
  expect(existsSync(path('one'))).toBe(false);
});

test('without the folder fluxd starts all the same, and says it once', async () => {
  const data = await tempFolder();
  writeFileSync(join(data, 'notes'), 'in the way');
  const said: string[] = [];
  const { path, begin, read } = openNotes(data, (one) => {
    said.push(one);
  });
  expect(path('one')).toBe(join(data, 'notes', 'one.md'));
  begin('one');
  expect([read('one'), read('one')]).toEqual([undefined, undefined]);
  expect(said).toHaveLength(1);
});

test('a link in its place is not followed, neither to read nor to make a file', async () => {
  const { data, path, begin, read, said } = await world();
  const [key, none] = [join(data, 'key'), join(data, 'none')];
  writeFileSync(key, 'a secret');
  symlinkSync(key, path('one'));
  symlinkSync(none, path('two'));
  begin('one');
  begin('two');
  expect([read('one'), read('one'), read('two')]).toEqual([undefined, undefined, undefined]);
  expect(readFileSync(key, 'utf8')).toBe('a secret');
  expect(existsSync(none)).toBe(false);
  // Once for each.
  expect(said).toHaveLength(2);
  expect(said[0]).toContain(path('one'));
  expect(said.join(' ')).not.toContain('secret');
});

test('a second name of another file is not read either', async () => {
  const { data, path, read, said } = await world();
  const key = join(data, 'key');
  writeFileSync(key, 'a secret');
  linkSync(key, path('one'));
  expect(read('one')).toBeUndefined();
  expect(said).toHaveLength(1);
});

test('a pipe in its place holds nothing up', async () => {
  const { path } = await world();
  execFileSync('mkfifo', [path('one')]);
  // In another process, as one that waits for a pipe cannot be ended from within.
  const reader = new URL('./read-notes.ts', import.meta.url).href;
  const code = `import(${JSON.stringify(reader)}).then((one) => console.log(one.readNotes(process.argv[1])))`;
  const { stdout } = spawnSync(process.execPath, ['-e', code, path('one')], {
    encoding: 'utf8',
    timeout: 4000,
  });
  expect(stdout.trim()).toBe('odd');
});

test('a folder in its place is not read, and is said again only if it was right meanwhile', async () => {
  const { path, read, said } = await world();
  mkdirSync(path('one'));
  read('one');
  read('one');
  expect(said).toHaveLength(1);
  rmSync(path('one'), { recursive: true });
  writeFileSync(path('one'), 'x');
  expect(read('one')).toBe('x');
  rmSync(path('one'));
  mkdirSync(path('one'));
  read('one');
  expect(said).toHaveLength(2);
});

test('nothing is read once the folder of all notes is a link', async () => {
  const { data, path, begin, read, said } = await world();
  begin('one');
  writeFileSync(path('one'), 'x');
  renameSync(join(data, 'notes'), join(data, 'elsewhere'));
  symlinkSync(join(data, 'elsewhere'), join(data, 'notes'));
  expect(read('one')).toBeUndefined();
  expect(said).toHaveLength(1);
});
