// @full-writes
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { filesIn, tempFolder } from '../test/temp-folder.ts';
import { addressKey } from './address-key.ts';
import { StartError } from './start-error.ts';

test('is made once, for this user only, and is another one on another box', async () => {
  const [folder, other] = [await tempFolder(), await tempFolder()];
  const key = Buffer.from(addressKey(folder));
  expect(key).toHaveLength(32);
  expect(Buffer.from(addressKey(folder))).toEqual(key);
  expect(Buffer.from(addressKey(other))).not.toEqual(key);
  expect((await stat(join(folder, 'address-key'))).mode % 0o1000).toBe(0o600);
  expect(await filesIn(folder)).toEqual(['address-key']);
});

test('one that is damaged is made anew, also after a try that was cut off', async () => {
  const folder = await tempFolder();
  await writeFile(join(folder, 'address-key'), 'short');
  await writeFile(join(folder, 'address-key.new'), 'half');
  const key = Buffer.from(addressKey(folder));
  expect(key).toHaveLength(32);
  expect(await readFile(join(folder, 'address-key'))).toEqual(key);
});

test('one that cannot be read stops the start, in plain words', async () => {
  const folder = await tempFolder();
  await mkdir(join(folder, 'address-key'));
  expect(() => addressKey(folder)).toThrow(StartError);
  expect(() => addressKey(folder)).toThrow('EISDIR');
  await rm(folder, { recursive: true });
  expect(() => addressKey(folder)).toThrow('ENOENT');
});
