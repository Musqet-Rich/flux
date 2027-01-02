import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { gitRecord } from './git-record.ts';

test.each([
  ['gitdir: /repo/.git/worktrees/one\n', '/repo/.git/worktrees/one'],
  // That of a submodule, and of a clone whose git folder is elsewhere.
  ['gitdir: /repo/.git/modules/one\n', undefined],
  ['something else\n', undefined],
])('what a folder says of its repo is read from %j', async (text, own) => {
  const folder = await tempFolder();
  writeFileSync(join(folder, '.git'), text);
  expect((await gitRecord.link(folder))?.own).toBe(own);
});

test('a folder that says nothing that can be read is no worktree', async () => {
  const folder = await tempFolder();
  expect(await gitRecord.link(folder)).toBeUndefined();
  symlinkSync('/dev/zero', join(folder, '.git'));
  expect(await gitRecord.link(folder)).toBeUndefined();
  const closed = await tempFolder();
  writeFileSync(join(closed, '.git'), 'gitdir: /repo/.git/worktrees/one\n', { mode: 0 });
  expect(await gitRecord.link(closed)).toBeUndefined();
});

test('what cannot be read in the repo does not count as not there', async () => {
  const own = await tempFolder();
  expect(await gitRecord.read(own)).toBeUndefined();
  expect(await gitRecord.lockOf(own)).toBeUndefined();
  mkdirSync(join(own, 'locked'));
  await expect(gitRecord.lockOf(own)).rejects.toThrow('EISDIR');
});

test('the drive has the new place before git is asked, as well as its name', async () => {
  const own = await tempFolder();
  const some = await open(own);
  const handles = Object.getPrototypeOf(some) as typeof some;
  await some.close();
  const read = (): string => {
    try {
      return readFileSync(join(own, 'gitdir'), 'utf8');
    } catch {
      return 'not named yet';
    }
  };
  const flushed: string[] = [];
  const spy = vi.spyOn(handles, 'sync').mockImplementation(() => {
    flushed.push(read());
    return Promise.resolve();
  });
  onTestFinished(() => {
    spy.mockRestore();
  });
  await gitRecord.lead(own, '/some/place');
  expect(flushed).toEqual(['not named yet', '/some/place/.git\n']);
});
