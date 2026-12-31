// @full-writes
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync, statSync, truncateSync, writeFileSync } from 'node:fs';
import { type FileHandle, open } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';

import { flushedIn } from '../../test/flushed-in.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { copyIn } from './copy-in.ts';
import { sharedFolder } from './shared-folder.ts';

const program = join(import.meta.dirname, '../../test/copy-until-killed.ts');

test('killed in the middle of a copy, the next fluxd clears what there is of it', async () => {
  const folder = await tempFolder();
  const file = join(folder, 'large.bin');
  writeFileSync(file, '');
  truncateSync(file, 64 * 1_048_576);
  const child = spawn(process.execPath, [program, folder, file], { stdio: 'ignore' });
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  const names = (): string[] => readdirSync(join(folder, 'files'));
  await vi.waitFor(
    () => {
      expect(names()).toEqual([expect.stringMatching(/^\.flux-.*\.part$/u)]);
    },
    { timeout: 20_000, interval: 1 },
  );
  child.kill('SIGKILL');
  await once(child, 'exit');
  sharedFolder(folder);
  // Unless it was killed right after it had put one in its place, which is whole then.
  expect(names().filter((name) => name !== 'large.bin')).toEqual([]);
});

test('the copy is on the drive, and then its name', async () => {
  const folder = await tempFolder();
  writeFileSync(join(folder, 'letter.txt'), 'a letter');
  const from = await open(join(folder, 'letter.txt'));
  const handles = Object.getPrototypeOf(from) as FileHandle;
  // What there is in the folder by the time that the copy is flushed, and how much of it.
  const files = join(folder, 'files');
  const flushed: unknown[] = [];
  vi.spyOn(handles, 'sync').mockImplementation(() => {
    flushed.push(...readdirSync(files).map((name) => [name, statSync(join(files, name)).size]));
    return Promise.resolve();
  });
  const steps = await flushedIn(folder, async () => {
    await copyIn(sharedFolder(folder), from, 'letter.txt');
  });
  await from.close();
  expect(flushed).toEqual([[expect.stringMatching(/^\.flux-.*\.part$/u), 8]]);
  expect(steps).toEqual(['name letter.txt', 'flush files']);
});
