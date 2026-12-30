// @full-writes
import { attachmentLimits } from '@flux/protocol';
import { chmodSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { aFile, partOf, pathOf, putFile, textOf } from '../../test/a-file.ts';
import { filesIn } from '../../test/files-in.ts';
import { freeRoom } from '../../test/free-room.ts';
import { fullAfter } from '../../test/full-after.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { DiskFullError } from '../log/disk-full-error.ts';

const { part, file: largest } = attachmentLimits;
const day = 24 * 60 * 60 * 1000;
const [ONE, TWO] = ['boxA-boxA_boxA-boxA_01-one', 'boxA-boxA_boxA-boxA_01-two'];
const refused = (code: string): object => ({ error: { code, text: expect.any(String) as string } });

test('a file comes in parts, and is there once the last of it is', async () => {
  const files = filesIn(await tempFolder());
  const file = aFile(Buffer.alloc(part * 2 + 5, 'abc'));
  expect(files.put('app', partOf(file))).toEqual({ has: part });
  expect(files.put('app', partOf(file, part))).toEqual({ has: part * 2 });
  expect(files.path(file.named)).toBeUndefined();
  expect(files.piece(file.named.id, 0)).toBeUndefined();
  expect(files.put('app', partOf(file, part * 2))).toEqual({ has: part * 2 + 5 });
  expect(readFileSync(pathOf(files, file)).equals(file.bytes)).toBe(true);
});

test('a part that comes twice, overlaps or leaves a gap does no harm', async () => {
  const files = filesIn(await tempFolder());
  const file = aFile('0123456789');
  expect(files.put('app', partOf(file, 0, 4))).toEqual({ has: 4 });
  expect(files.put('app', partOf(file, 0, 4))).toEqual({ has: 4 });
  expect(files.put('app', partOf(file, 6, 8))).toEqual({ has: 4 });
  expect(files.put('app', partOf(file, 2, 6))).toEqual({ has: 6 });
  // It only asks.
  expect(files.put('app', partOf(file, 0, 0))).toEqual({ has: 6 });
  expect(files.put('app', partOf(file, 6))).toEqual({ has: 10 });
  expect(files.put('app', partOf(file, 0))).toEqual({ has: 10 });
  expect(textOf(files, file)).toBe('0123456789');
});

test('an app that asks for one that never came is told that nothing is here', async () => {
  const files = filesIn(await tempFolder());
  expect(files.put('app', partOf(aFile('abc'), 0, 0))).toEqual({ has: 0 });
});

test('an empty file is whole at once', async () => {
  const files = filesIn(await tempFolder());
  const file = aFile('');
  expect(files.put('app', partOf(file))).toEqual({ has: 0 });
  expect(readFileSync(pathOf(files, file))).toHaveLength(0);
});

test('with another size it starts again, but not once it is whole', async () => {
  const files = filesIn(await tempFolder());
  const old = aFile('0123456789');
  files.put('app', partOf(old, 0, 4));
  const fresh = { named: { ...old.named, size: 6 }, bytes: Buffer.from('abcdef') };
  // Nothing of the old one counts.
  expect(files.put('app', partOf(fresh, 4))).toEqual({ has: 0 });
  putFile(files, fresh);
  expect(textOf(files, fresh)).toBe('abcdef');
  expect(files.path(old.named)).toBeUndefined();
  expect(files.put('app', partOf(old))).toEqual(refused('bad_request'));
  expect(textOf(files, fresh)).toBe('abcdef');
});

test('what is larger than allowed is refused, and nothing of it is kept', async () => {
  const files = filesIn(await tempFolder());
  const file = aFile('abc');
  const long = {
    ...partOf(file),
    data: Buffer.alloc(part + 1).toString('base64url'),
    size: part * 2,
  };
  expect(files.put('app', long)).toEqual(refused('bad_request'));
  expect(files.put('app', { ...partOf(file), size: 2 })).toEqual(refused('bad_request'));
  expect(files.put('app', { ...partOf(file), size: largest + 1 })).toEqual(refused('bad_request'));
  expect(files.put('app', partOf(file, 0, 0))).toEqual({ has: 0 });
});

test('an app can have so much here that no agent was given, and another one its own', async () => {
  const files = filesIn(await tempFolder());
  const many = Array.from({ length: attachmentLimits.waiting / largest }, () => aFile('abc'));
  const begin = (by: string, { named: { id } }: ReturnType<typeof aFile>): object =>
    files.put(by, { id, from: 0, data: 'YWJj', size: largest });
  for (const file of many) expect(begin('app', file)).toEqual({ has: 3 });
  expect(begin('app', aFile('abc'))).toEqual(refused('too_much'));
  expect(begin('another', aFile('abc'))).toEqual({ has: 3 });
  // One that is given to an agent does not count any more.
  const small = many.slice(0, 1).map(({ named: { id } }) => {
    const file = aFile('abc');
    return { bytes: file.bytes, named: { id, name: 'a', size: 3 } };
  });
  for (const file of small) putFile(files, file);
  files.take(
    'a-session',
    small.map(({ named }) => named),
  );
  expect(begin('app', aFile('abc'))).toEqual({ has: 3 });
});

test('a very small one counts as more, or there could be any number of them', async () => {
  const files = filesIn(await tempFolder());
  const begin = (size: number): object =>
    files.put('app', { id: aFile('').named.id, from: 0, data: 'YQ', size });
  const most = attachmentLimits.waiting / largest;
  for (let count = 1; count < most; count += 1) expect(begin(largest)).toEqual({ has: 1 });
  expect(begin(largest - 2 * 65_536)).toEqual({ has: 1 });
  expect(begin(1)).toEqual({ has: 1 });
  expect(begin(1)).toEqual({ has: 1 });
  expect(begin(1)).toEqual(refused('too_much'));
});

test('one that another app began counts for whoever begins it again', async () => {
  const files = filesIn(await tempFolder());
  const begin = (by: string, id: string, size: number): object =>
    files.put(by, { id, from: 0, data: 'YWJj', size });
  const many = Array.from({ length: attachmentLimits.waiting / largest }, () => aFile('abc'));
  for (const { named } of many) begin('app', named.id, largest);
  const { id } = aFile('abc').named;
  begin('another', id, largest);
  expect(begin('app', id, largest - 1)).toEqual(refused('too_much'));
  expect(begin('another', id, largest - 1)).toEqual({ has: 3 });
});

test.each([
  ['file', '.'],
  ['folder', '..'],
  ['folder of all', '../..'],
])('one whose %s is shut is not here, until it can be read', async (_, place) => {
  const files = filesIn(await tempFolder());
  const file = aFile('abc');
  putFile(files, file);
  const shut = join(pathOf(files, file), place);
  chmodSync(shut, 0);
  try {
    expect(files.path(file.named)).toBeUndefined();
    expect(files.piece(file.named.id, 0)).toBeUndefined();
    expect(files.take('one', [file.named])).toBe(false);
  } finally {
    chmodSync(shut, 0o700);
  }
  expect(textOf(files, file)).toBe('abc');
});

test('without room nothing of it is kept, and it goes on once there is some', async () => {
  const files = filesIn(await tempFolder());
  const file = aFile('0123456789');
  files.put('app', partOf(file, 0, 4));
  freeRoom(1000);
  expect(() => files.put('app', partOf(file, 4))).toThrow(DiskFullError);
  expect(() => files.put('app', partOf(aFile('abc')))).toThrow(DiskFullError);
  freeRoom(1e12);
  expect(files.put('app', partOf(file, 0, 0))).toEqual({ has: 4 });
  putFile(files, file);
  expect(textOf(files, file)).toBe('0123456789');
});

test.each(['ENOSPC', 'EDQUOT'])('a disk that is full in the middle of a part: %s', async (code) => {
  const files = filesIn(await tempFolder());
  const file = aFile('0123456789');
  files.put('app', partOf(file, 0, 4));
  const works = fullAfter(3, code);
  expect(() => files.put('app', partOf(file, 4))).toThrow(DiskFullError);
  works();
  expect(files.put('app', partOf(file, 0, 0))).toEqual({ has: 4 });
  files.put('app', partOf(file, 4));
  expect(textOf(files, file)).toBe('0123456789');
});

test('what was written of a part before the disk was full is taken back', async () => {
  const folder = await tempFolder();
  const file = aFile('0123456789');
  const files = filesIn(folder);
  files.put('app', partOf(file, 0, 4));
  const works = fullAfter(3, 'ENOSPC');
  expect(() => files.put('app', partOf(file, 4))).toThrow(DiskFullError);
  works();
  // What the next fluxd finds.
  expect(filesIn(folder).put('app', partOf(file, 0, 0))).toEqual({ has: 4 });
});

test('it is given back from any byte on', async () => {
  const files = filesIn(await tempFolder());
  const file = aFile(Buffer.alloc(part + 5, 'abc'));
  putFile(files, file);
  const [first, rest] = [file.bytes.subarray(0, part), file.bytes.subarray(part)];
  const size = part + 5;
  expect(files.piece(file.named.id, 0)).toEqual({ data: first.toString('base64url'), size });
  expect(files.piece(file.named.id, part)).toEqual({ data: rest.toString('base64url'), size });
  expect(files.piece(file.named.id, part + 5)).toEqual({ data: '', size: part + 5 });
});

test('whoever waits for files hears of one that is whole, and of none before that', async () => {
  const files = filesIn(await tempFolder());
  const file = aFile('0123456789');
  let heard = 0;
  const end = files.watch(() => {
    heard += 1;
  });
  files.put('app', partOf(file, 0, 4));
  expect(heard).toBe(0);
  files.put('app', partOf(file, 4));
  files.put('app', partOf(file, 4));
  expect(heard).toBe(1);
  end();
  putFile(files, aFile('abc'));
  expect(heard).toBe(1);
});

test('a session that is given files gets all of them or none', async () => {
  const files = filesIn(await tempFolder());
  const [here, missing] = [aFile('abc'), aFile('def')];
  putFile(files, here);
  expect(files.take('one', [here.named, missing.named])).toBe(false);
  expect(files.take('one', [here.named, { ...here.named, size: 9 }])).toBe(false);
  expect(files.take('one', [here.named])).toBe(true);
  expect(files.take('one', [])).toBe(true);
});

test('a file is deleted a day after it came, unless a session or a message has it', async () => {
  let time = 1000;
  const folder = await tempFolder();
  const files = filesIn(folder, () => time);
  const [given, queued, half, unused] = [aFile('a'), aFile('b'), aFile('cd'), aFile('e')];
  for (const file of [given, queued, unused]) putFile(files, file);
  files.put('app', partOf(half, 0, 1));
  files.take(ONE, [given.named]);
  files.take(TWO, [given.named]);
  const sweep = (...here: string[]): void => {
    files.sweep({ isHere: (one) => here.includes(one), waiting: () => new Set([queued.named.id]) });
  };
  time += day - 1;
  sweep();
  expect(files.path(unused.named)).toBeDefined();
  time += 1;
  sweep(TWO);
  expect(files.path(unused.named)).toBeUndefined();
  expect(files.put('app', partOf(half, 0, 0))).toEqual({ has: 0 });
  expect(files.path(queued.named)).toBeDefined();
  expect(files.path(given.named)).toBeDefined();
  // It knows whose it is after a restart as well.
  const again = filesIn(folder, () => time);
  // By the clock of the disk from here on.
  time = Number.MAX_SAFE_INTEGER;
  again.sweep({ isHere: (one) => one === TWO, waiting: () => new Set() });
  expect(again.path(given.named)).toBeDefined();
  again.sweep({ isHere: () => false, waiting: () => new Set() });
  expect(again.path(given.named)).toBeUndefined();
});

test("a file that an agent gives the person is the session's, and all of it or nothing is kept", async () => {
  const folder = await tempFolder();
  const files = filesIn(folder);
  const bytes = Buffer.alloc(5 * 1_048_576 + 3, 'abc');
  const [sent, dropped, failed] = [aFile(bytes), aFile(''), aFile(bytes)];
  await files.keep(ONE, sent.named.id, bytes);
  await files.keep(ONE, dropped.named.id, dropped.bytes);
  expect(readFileSync(pathOf(files, sent)).equals(bytes)).toBe(true);
  expect(files.path(dropped.named)).toBeDefined();
  files.drop(dropped.named.id);
  expect(files.path(dropped.named)).toBeUndefined();
  const more = fullAfter(3 * 1_048_576, 'ENOSPC');
  await expect(files.keep(ONE, failed.named.id, bytes)).rejects.toThrow(DiskFullError);
  more();
  expect(files.path(failed.named)).toBeUndefined();
  // Nor after a restart.
  const again = filesIn(folder, () => Number.MAX_SAFE_INTEGER);
  again.sweep({ isHere: (one) => one === ONE, waiting: () => new Set() });
  expect(readFileSync(pathOf(again, sent)).equals(bytes)).toBe(true);
  expect(again.put('app', partOf(failed, 0, 0))).toEqual({ has: 0 });
});

test('an app is given the file that came, and nothing that was put in its place', async () => {
  const folder = await tempFolder();
  const files = filesIn(folder);
  const file = aFile('0123456789');
  putFile(files, file);
  const path = pathOf(files, file);
  expect(files.piece(file.named.id, 8)).toMatchObject({ size: 10, data: 'ODk' });
  const secret = join(folder, 'secret');
  writeFileSync(secret, 'hunter2 ab');
  rmSync(path);
  symlinkSync(secret, path);
  expect(files.piece(file.named.id, 0)).toBeUndefined();
  rmSync(path);
  writeFileSync(path, 'a longer one');
  expect(files.piece(file.named.id, 0)).toBeUndefined();
});
