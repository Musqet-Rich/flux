// @full-writes
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { tempFolder } from '../test/temp-folder.ts';
import { holdFolder } from './hold-folder.ts';
import { StartError } from './start-error.ts';

test('one at a time, and the next after it let go', async () => {
  const folder = await tempFolder();
  const release = holdFolder(folder);
  // Twice: a try that fails must not end the lock of the first.
  expect(() => holdFolder(folder)).toThrow('another fluxd is running');
  expect(() => holdFolder(folder)).toThrow('another fluxd is running');
  release();
  const next = holdFolder(folder);
  // Letting go twice does not touch the next one's.
  release();
  expect(() => holdFolder(folder)).toThrow('another fluxd is running');
  next();
});

const holder = `
  const { holdFolder } = await import(${JSON.stringify(fileURLToPath(new URL('hold-folder.ts', import.meta.url)))});
  try { holdFolder(process.argv[1]); console.log('held'); } catch (error) { console.log(error.name); }
  if (process.argv[2] === 'stay') process.stdin.resume();`;
const args = (folder: string, stay: string): string[] => [
  '--input-type=module',
  '-e',
  holder,
  folder,
  stay,
];

test('another process is kept out, and one that was killed keeps nobody out', async () => {
  const folder = await tempFolder();
  const child = spawn(process.execPath, args(folder, 'stay'), {
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  await once(child.stdout, 'data');
  expect(() => holdFolder(folder)).toThrow('another fluxd is running');
  child.kill('SIGKILL');
  await once(child, 'exit');
  const release = holdFolder(folder);
  // Nor does a second try in this process let others in.
  expect(() => holdFolder(folder)).toThrow('another fluxd is running');
  expect(execFileSync(process.execPath, args(folder, ''), { encoding: 'utf8' })).toBe(
    'StartError\n',
  );
  release();
});

test('the lock stays with whoever does not keep the function', async () => {
  const folder = await tempFolder();
  const held = execFileSync(
    process.execPath,
    [
      '--expose-gc',
      '--input-type=module',
      '-e',
      `${holder}
      for (let at = 0; at < 5; at += 1) { gc(); await new Promise(setImmediate); }
      try { holdFolder(process.argv[1]); console.log('lost'); } catch { console.log('kept'); }`,
      folder,
    ],
    { encoding: 'utf8' },
  );
  expect(held).toBe('held\nkept\n');
});

test('its file is empty and for the operator only', async () => {
  const folder = await tempFolder();
  holdFolder(folder)();
  const path = join(folder, 'fluxd.lock');
  expect(readFileSync(path)).toHaveLength(0);
  expect(statSync(path).mode % 0o1000).toBe(0o600);
});

test('says why it cannot be locked, with the number of SQLite', async () => {
  const folder = await tempFolder();
  writeFileSync(join(folder, 'fluxd.lock'), 'no database '.repeat(100));
  expect(() => holdFolder(folder)).toThrow('cannot be locked: SQLite error 26');
  expect(() => holdFolder(folder)).toThrow(StartError);
});
