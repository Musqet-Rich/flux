import { afterEach, expect, test, vi } from 'vitest';

import { HandStorage } from '../../test/hand-storage.ts';
import type { HeldFile } from './held-file.ts';
import { holdFile } from './hold-file.ts';
import { privateFiles } from './private-files.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

const large = 251 * 1_048_576;
const start = (): HandStorage => {
  const storage = new HandStorage();
  storage.put();
  return storage;
};
const filled = async (file: HeldFile | undefined): Promise<string | undefined> => {
  await file?.add(Uint8Array.from([79]));
  await file?.add(Uint8Array.from([75]));
  return (await file?.whole())?.text();
};

test('a file is on the disk while it is needed, and not longer', async () => {
  const storage = start();
  const file = await holdFile(2);
  expect(await filled(file)).toBe('OK');
  expect(storage.files.size).toBe(1);
  await file?.drop();
  await file?.drop();
  expect(storage.files.size).toBe(0);
});

test('what an earlier page left is deleted, and not what a page still uses', async () => {
  const storage = start();
  storage.files.set('left', new Blob(['old']));
  const file = await holdFile(2);
  await privateFiles.clear();
  expect(storage.files.size).toBe(1);
  expect(storage.files.has('left')).toBe(false);
  expect(await filled(file)).toBe('OK');
});

test('without room there, or without a way to write, a small one is held in memory', async () => {
  const storage = start();
  storage.usage = 999;
  expect(await filled(await holdFile(2))).toBe('OK');
  storage.usage = 0;
  storage.canWrite = false;
  expect(await filled(await holdFile(2))).toBe('OK');
  expect(storage.files.size).toBe(0);
  await expect(holdFile(large)).resolves.toBeUndefined();
});

test('a browser without any of it holds a small one, and has no place for a large one', async () => {
  vi.stubGlobal('navigator', {});
  await privateFiles.clear();
  const file = await holdFile(2);
  expect(await filled(file)).toBe('OK');
  await file?.drop();
  await expect(holdFile(large)).resolves.toBeUndefined();
});
