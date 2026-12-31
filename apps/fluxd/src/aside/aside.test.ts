// @full-writes
import { mkdirSync, readdirSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import { onOtherDisk } from '../../test/other-disk.ts';
import type { PlainBox } from '../../test/plain-box.ts';
import { filesOf, plainBox } from '../../test/plain-box.ts';
import { holdFolder } from '../hold-folder.ts';
import { StartError } from '../start-error.ts';
import { aside } from './aside.ts';

let box: PlainBox;
beforeEach(async () => {
  box = await plainBox();
});

const keyOf = (at: string): string | undefined => box.files()[`${at}/key`]?.slice(7, 10);
// Why something is refused, which then has changed nothing.
const refusal = (act: () => unknown): string => {
  const before = box.files();
  let why = '';
  try {
    act();
  } catch (error) {
    expect(error).toBeInstanceOf(StartError);
    why = String(error);
  }
  expect(box.files()).toEqual(before);
  return why;
};

test('all goes but the worktrees, the shared files and what the system put there', () => {
  box.put({
    ...filesOf('one', '1\n'),
    'data/worktrees/a/file': 'x',
    'data/files/letter.txt': 'x',
    'data/.DS_Store': 'x',
    'data/what a later one adds': 'x',
  });
  expect(aside.set(box.folder)).toBe(join(box.around, 'data.aside-1'));
  expect(readdirSync(box.folder).toSorted()).toEqual([
    '.DS_Store',
    'files',
    'fluxd.lock',
    'worktrees',
  ]);
  expect(readdirSync(join(box.around, 'data.aside-1')).toSorted()).toEqual([
    'attachments',
    'data-format',
    'key',
    'members.db',
    'what a later one adds',
  ]);
  expect(statSync(join(box.around, 'data.aside-1')).mode % 0o1000).toBe(0o700);
});

test('where no box is there is nothing to set aside', () => {
  box.start();
  const before = readdirSync(box.around);
  expect(aside.set(box.folder)).toBeUndefined();
  expect(readdirSync(box.around)).toEqual(before);
});

test('the last one comes back unless one is named, and no number is given twice', () => {
  for (const name of ['one', 'two', 'six']) {
    box.put(filesOf(name, '1\n'));
    aside.set(box.folder);
  }
  const at = (number: number): string => join(box.around, `data.aside-${String(number)}`);
  expect(aside.putBack(box.folder)).toEqual({ from: at(3), aside: undefined });
  expect(keyOf('data')).toBe('six');
  expect(aside.putBack(box.folder, 'data.aside-1')).toEqual({ from: at(1), aside: at(3) });
  expect(keyOf('data')).toBe('one');
  expect(keyOf('data.aside-2')).toBe('two');
  expect(keyOf('data.aside-3')).toBe('six');
  expect(aside.putBack(box.folder)).toEqual({ from: at(3), aside: at(4) });
});

test('the last one that this fluxd can read comes back, and no other', () => {
  box.put({
    ...filesOf('one', '1\n', 'data.aside-1'),
    ...filesOf('two', '2\n', 'data.aside-2'),
    ...filesOf('six', '0\n', 'data.aside-3'),
  });
  box.start();
  expect(refusal(() => aside.putBack(box.folder, 'data.aside-2'))).toMatch(
    /written by a later candidate.*With the fluxd that wrote it, `fluxd data back data\.aside-2`/u,
  );
  expect(refusal(() => aside.putBack(box.folder, 'data.aside-3'))).toMatch(
    /written by an earlier candidate.*With the fluxd that wrote it, `fluxd data back data\.aside-3`/u,
  );
  aside.putBack(box.folder);
  expect(keyOf('data')).toBe('one');
});

test('data from before its format was written down is of the first', () => {
  const { 'data/data-format': _, ...files } = filesOf('one', '');
  box.put(files);
  expect(box.start()).toEqual([]);
  expect(box.files()).toEqual(filesOf('one', '1\n'));
});

test('a start on later data changes nothing and says how to go on', () => {
  box.put(filesOf('one', '2\n'));
  expect(refusal(box.start)).toContain('written by a later candidate');
});

test('a start on earlier data says where that is now', () => {
  box.put(filesOf('one', '0\n'));
  expect(box.start()).toEqual([expect.stringMatching(/set aside in .*data\.aside-1.*pair/u)]);
  expect(box.start()).toEqual([]);
});

test.each(['', 'one\n', '1', '-1\n'])('a format that is none (%j) stops the start', (format) => {
  box.put(filesOf('one', format));
  expect(refusal(box.start)).toContain('does not say which format');
});

test.each([undefined, 'data.aside-1', 'data.aside-2', 'data.aside-9', '../data', ''])(
  'nothing comes back from a folder that is not there, is empty or has another name (%j)',
  (name) => {
    box.put({
      ...filesOf('one', '1\n', 'data.aside-x'),
      ...filesOf('two', '1\n', 'other.aside-1'),
    });
    box.start();
    mkdirSync(join(box.around, 'data.aside-1'));
    symlinkSync(join(box.around, 'other.aside-1'), join(box.around, 'data.aside-2'));
    const why = refusal(() => aside.putBack(box.folder, name));
    expect(why).toMatch(/there is no data that was set aside|no data was set aside as/u);
  },
);

test('neither is done while a fluxd has the folder', () => {
  box.put({ ...filesOf('one', '1\n'), ...filesOf('two', '1\n', 'data.aside-1') });
  const release = holdFolder(box.folder);
  expect(refusal(() => aside.set(box.folder))).toContain('another fluxd is running');
  expect(refusal(() => aside.putBack(box.folder))).toContain('another fluxd is running');
  release();
});

test.each([
  '',
  '{"out":"data',
  '[]',
  'null',
  '{"out":"../else.aside-1"}',
  '{"in":"photos"}',
  '{"in":1}',
])('a note of a move that makes no sense (%s) moves nothing', (note) => {
  box.put({ ...filesOf('one', '1\n'), 'data/moving': note });
  expect(refusal(box.start)).toContain('moving is damaged');
  expect(refusal(() => aside.set(box.folder))).toContain('moving is damaged');
});

test('nothing is begun that would lead to another disk', () => {
  box.put({ ...filesOf('one', '1\n'), ...filesOf('two', '1\n', 'data.aside-1') });
  onOtherDisk('data/attachments');
  expect(refusal(() => aside.set(box.folder))).toContain('is not on the same disk');
  expect(refusal(() => aside.putBack(box.folder))).toContain('is not on the same disk');
});
