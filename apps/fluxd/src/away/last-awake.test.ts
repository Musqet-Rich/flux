// @full-writes
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { lastAwake } from './last-awake.ts';

test('the last note is read by the next fluxd', async () => {
  const folder = await tempFolder();
  const note = lastAwake(folder);
  expect(note.read()).toBeUndefined();
  note.write(1000);
  note.write(1_800_000_000_000.5);
  expect(lastAwake(folder).read()).toBe(1_800_000_000_000);
  // Nothing is left beside it.
  expect(readdirSync(folder)).toEqual(['last-awake']);
});

test.each(['', '18000', '18000000000001800000000000\n', 'x\n', '-5\n', '\0\0\0\0'])(
  'a damaged note says nothing: %j',
  async (text) => {
    const folder = await tempFolder();
    writeFileSync(join(folder, 'last-awake'), text);
    expect(lastAwake(folder).read()).toBeUndefined();
  },
);

test('a write that fails throws, and leaves the note as it was', async () => {
  const folder = await tempFolder();
  const note = lastAwake(folder);
  note.write(1000);
  mkdirSync(join(folder, 'last-awake.new'));
  expect(() => {
    note.write(2000);
  }).toThrow('EISDIR');
  expect(note.read()).toBe(1000);
});

test('an update leaves a mark for the next fluxd', async () => {
  const folder = await tempFolder();
  lastAwake(folder).markUpdate('3.0.1');
  const next = lastAwake(folder);
  expect(next.isUpdate('3.0.1')).toBe(true);
  // The old one starts again, as fluxd was killed before the switch.
  expect(next.isUpdate('3.0.0')).toBe(false);
  expect(next.hasMark()).toBe(true);
  next.removeMark();
  // Twice is as good as once.
  next.removeMark();
  expect(lastAwake(folder).hasMark()).toBe(false);
});
