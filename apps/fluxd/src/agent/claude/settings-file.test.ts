// @full-writes
import { readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../../test/temp-folder.ts';
import { privateFolder } from './private-folder.ts';
import { settingsFile } from './settings-file.ts';

const mode = async (path: string): Promise<number> => (await stat(path)).mode % 0o1000;

test('a file for one start is for this user only, and is taken away whole', async () => {
  const folder = await privateFolder(await tempFolder());
  const { path, remove } = await settingsFile({ env: {} }, folder);
  expect(await mode(path)).toBe(0o600);
  expect(await mode(folder)).toBe(0o700);
  await remove();
  expect(await readdir(folder)).toEqual([]);
});

test('nothing is left of one that could not be written', async () => {
  const folder = await privateFolder(await tempFolder());
  const settings: Record<string, unknown> = {};
  settings['itself'] = settings;
  await expect(settingsFile(settings, folder)).rejects.toThrow(TypeError);
  expect(await readdir(folder)).toEqual([]);
});

test('what a killed fluxd left behind is gone at the next start', async () => {
  const data = await tempFolder();
  await settingsFile({ env: { HTTPS_PROXY: 'made up' } }, await privateFolder(data));
  await writeFile(join(data, 'log'), 'kept');
  const folder = await privateFolder(data);
  expect(await readdir(folder)).toEqual([]);
  expect(await mode(folder)).toBe(0o700);
  expect(await readdir(data)).toEqual(['log', 'starting']);
});
