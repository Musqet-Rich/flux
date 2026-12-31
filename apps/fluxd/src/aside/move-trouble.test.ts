// @full-writes
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import { failingRename } from '../../test/failing-rename.ts';
import { onOtherDisk } from '../../test/other-disk.ts';
import type { PlainBox } from '../../test/plain-box.ts';
import { filesOf, plainBox } from '../../test/plain-box.ts';
import { holdFolder } from '../hold-folder.ts';
import { openDataFolder } from '../open-data-folder.ts';
import { aside } from './aside.ts';
import { takeFolder } from './take-folder.ts';

// What stops a move and stays, unlike a cut-off, and what somebody did to the folders in between. The box
// is never lost sight of: it starts, or it is said where it is and what to do.

let box: PlainBox;
beforeEach(async () => {
  box = await plainBox();
});

const one = filesOf('one', '1\n');
const two = filesOf('two', '1\n');
const twoBeside = filesOf('two', '1\n', 'data.aside-1');
const open = (isForBack = false): string =>
  openDataFolder({ FLUXD_DATA: box.folder }, join(box.around, 'home'), undefined, isForBack);
const putBack = (name?: string): unknown => aside.putBack(open(true), name);

test.each(['worktrees', 'files'])('with a link as %s it begins anew and comes back', (name) => {
  mkdirSync(join(box.around, 'elsewhere'));
  box.put(one);
  symlinkSync(join(box.around, 'elsewhere'), join(box.folder, name));
  aside.set(box.folder);
  expect(box.start()).toEqual([]);
  putBack();
  expect(box.files()).toEqual(one);
  expect(readdirSync(box.folder)).toContain(name);
});

test('what was written after it was set aside stops a start, and goes aside when the box comes back', () => {
  box.put(one);
  aside.set(box.folder);
  box.put({ 'data/notes/late.md': 'late' });
  expect(box.start).toThrow(/data\.aside-1\. `fluxd data back` puts the last box back/u);
  expect(box.start).not.toThrow('backup');
  putBack();
  const later = { ...one, 'data.aside-2/notes/late.md': 'late' };
  expect(box.files()).toEqual(later);
  // That is no box, so the last one is still another.
  aside.set(box.folder);
  putBack();
  expect(box.files()).toEqual(later);
});

test("somebody else's folder is refused for `fluxd data back` as well", () => {
  box.put({ 'data/letter.txt': 'x' });
  expect(() => open(true)).toThrow('has other files in it');
});

test.each(['EPERM', 'EBUSY', 'EXDEV'])(
  'a file that cannot go (%s): the box stays and starts',
  (code) => {
    box.put({ ...one, ...twoBeside });
    failingRename('members.db', code);
    const words = new RegExp(
      `data/members\\.db: ${code}\\. All of it is still where it was\\..*by hand`,
      'u',
    );
    expect(() => aside.set(box.folder)).toThrow(words);
    expect(() => aside.putBack(box.folder)).toThrow(words);
    expect(box.files()).toEqual({ ...one, ...twoBeside });
    expect(readdirSync(box.around).toSorted()).toEqual(['data', 'data.aside-1']);
    expect(box.start()).toEqual([]);
  },
);

test('a file that cannot come: it says which, and where all is, and goes on once it can', () => {
  box.put({ ...one, ...twoBeside });
  // Only the one that is to come has it.
  box.put({ 'data.aside-1/pinned': 'x' });
  const mend = failingRename('pinned', 'EPERM');
  const words =
    /data\.aside-1\/pinned: EPERM\. It stopped half way.* in \S*data and in \S*data\.aside-2 and in \S*data\.aside-1\./u;
  expect(() => aside.putBack(box.folder)).toThrow(words);
  expect(box.start).toThrow(/data\.aside-1\/pinned: EPERM/u);
  mend();
  box.start();
  expect(box.files()).toEqual({
    ...filesOf('one', '1\n', 'data.aside-2'),
    ...two,
    'data/pinned': 'x',
  });
});

test('a file that was written anew in between is not written over, and is named', () => {
  box.put({
    ...filesOf('one', '1\n', 'data.aside-1'),
    'data/moving': '{"out":"data.aside-1"}',
    'data/members.db': 'late',
  });
  expect(box.start).toThrow(
    /there is a `members\.db` both in \S*data and in \S*data\.aside-1: EEXIST\. It stopped half way/u,
  );
  expect(box.start).toThrow(
    'Move one of them to another place, delete neither, and start fluxd again.',
  );
  expect(box.start).toThrow(/data and in \S*data\.aside-1\./u);
  renameSync(join(box.folder, 'members.db'), join(box.around, 'late.db'));
  box.start();
  expect(box.files()).toEqual({
    ...filesOf('one', '1\n', 'data.aside-1'),
    'data/data-format': '1\n',
    'late.db': 'late',
  });
});

test('where no folder can be made beside it, the box stays, and starts', () => {
  box.put(one);
  chmodSync(box.around, 0o500);
  try {
    expect(() => aside.set(box.folder)).toThrow(
      /data\.aside-1: EACCES.*still where it was.*by hand/u,
    );
    expect(existsSync(join(box.folder, 'moving'))).toBe(false);
    expect(box.start()).toEqual([]);
  } finally {
    chmodSync(box.around, 0o700);
  }
  expect(box.files()).toEqual(one);
});

test('a disk of its own is said with what to do by hand, for each way', () => {
  box.put({ ...one, ...twoBeside });
  onOtherDisk('data');
  expect(() => aside.set(box.folder)).toThrow(
    /not on the same disk.*Nothing was moved.*but for `worktrees` and `files`.*by hand.*is a link, move the link away/u,
  );
  onOtherDisk('data.aside-1/attachments');
  expect(() => aside.putBack(box.folder)).toThrow(
    /move all that is in \S*data\.aside-1 into .* by hand/u,
  );
});

test('a file of somebody else called like the format is not deleted', () => {
  box.put({ ...twoBeside, 'data/data-format': 'my own words' });
  expect(() => putBack()).toThrow(
    /data\/data-format is not a file that fluxd wrote.*another place/u,
  );
  expect(box.files()).toEqual({ ...twoBeside, 'data/data-format': 'my own words' });
});

const half = { 'data/moving': '{"in":"data.aside-1"}' };

test.each([
  ['nothing of it had come', half],
  ['half had come', { ...half, 'data/members.db': 'members of two' }],
])('the box that is to come is gone, and %s: it is waited for', (_, files) => {
  box.put(files);
  expect(box.start).toThrow(
    /its key is in neither.*Put \S*data\.aside-1 back.*delete \S*data\/moving and move what is in \S*data, but for `worktrees` and `files`, to another place/u,
  );
  expect(box.files()).toEqual(files);
  const { 'data.aside-1/members.db': list = '', ...rest } = twoBeside;
  box.put({ ...rest, 'data/members.db': list });
  expect(box.start()).toEqual([expect.stringContaining('is back in')]);
  expect(box.files()).toEqual(two);
});

test('the key comes last, so all is there where it is', () => {
  box.put({ ...twoBeside, 'data.aside-1/a': 'x', 'data.aside-1/z': 'x', 'data/files/x': 'x' });
  failingRename('key', 'EPERM');
  expect(() => aside.putBack(box.folder)).toThrow('key: EPERM');
  expect(
    readdirSync(join(box.around, 'data.aside-1')).filter((name) => name !== 'fluxd.lock'),
  ).toEqual(['key']);
});

test('a box that a fluxd runs on where it was set aside is not taken away', () => {
  box.put({ ...one, ...twoBeside });
  const release = holdFolder(join(box.around, 'data.aside-1'));
  expect(() => aside.putBack(box.folder)).toThrow(
    /another fluxd is running on \S*data\.aside-1\./u,
  );
  expect(box.files()).toEqual({ ...one, ...twoBeside });
  box.put(half);
  expect(box.start).toThrow(/another fluxd is running on \S*data\.aside-1\./u);
  release();
  rmSync(join(box.folder, 'moving'));
  aside.putBack(box.folder);
  // Nor does the lock leave its folder there.
  expect(readdirSync(box.around).toSorted()).toEqual(['data', 'data.aside-2']);
});

const pair = /pair your devices again/u;

test('a start that was cut off in setting aside says all that it would have said', () => {
  box.put({ ...one, 'data/moving': '{"out":"data.aside-1"}' });
  const [said = '', ...more] = box.start();
  expect(more).toEqual([]);
  expect(said).toMatch(/is set aside in \S*data\.aside-1\. This is a new box/u);
  expect(said).toMatch(pair);
});

test.each([
  '{"out":"data.aside-2","in":"data.aside-1"}',
  '{"in":"data.aside-1","gone":"data.aside-2"}',
])('and one in putting back says where both are (%s)', (note) => {
  box.put({ ...twoBeside, 'data/moving': note });
  const [said = ''] = box.start();
  expect(said).toMatch(
    /is set aside in \S*data\.aside-2\. The box that was in \S*data\.aside-1 is back/u,
  );
  expect(said).not.toMatch(pair);
});

test('a move that is cut off after the folder was looked at is finished before the box is opened', () => {
  box.put(one);
  const folder = open();
  box.put({ 'data/moving': '{"out":"data.aside-1"}' });
  const said: string[] = [];
  takeFolder(folder, (sentence) => {
    said.push(sentence);
  })();
  expect(said).toEqual([expect.stringMatching(pair)]);
  expect(readFileSync(join(box.around, 'data.aside-1/key'), 'utf8')).toContain('one');
  expect(existsSync(join(folder, 'key'))).toBe(false);
});

test('one with a damaged format is in the way only of itself', () => {
  box.put({
    ...one,
    ...twoBeside,
    ...filesOf('six', 'what', 'data.aside-2'),
  });
  expect(() => aside.putBack(box.folder)).toThrow(/data\.aside-2\/data-format does not say/u);
  expect(() => aside.putBack(box.folder, 'data.aside-2')).toThrow('does not say which format');
  aside.putBack(box.folder, 'data.aside-1');
  expect(box.files()['data/key']).toContain('two');
});

test('one without its key does not come back, and it is said what is missing', () => {
  const { 'data.aside-1/key': _, ...files } = twoBeside;
  box.put({ ...one, ...files });
  expect(() => aside.putBack(box.folder)).toThrow('there is no data that was set aside');
  expect(() => aside.putBack(box.folder, 'data.aside-1')).toThrow('has no key of a box in it');
});
