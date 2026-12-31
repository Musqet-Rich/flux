// @full-writes
import {
  chmodSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { expect, test } from 'vitest';

import { type AFile, aFile, partOf, pathOf, putFile, textOf } from '../../test/a-file.ts';
import { filesIn } from '../../test/files-in.ts';
import { flushedIn } from '../../test/flushed-in.ts';
import { pictures } from '../../test/pictures.ts';
import { tempFolder } from '../../test/temp-folder.ts';

const modeOf = (path: string): number => statSync(path).mode % 0o1000;
const placeOf = (folder: string): string => {
  const [name = ''] = readdirSync(join(folder, 'attachments'));
  return join(folder, 'attachments', name);
};
const named = (bytes: Buffer | string, name: string): AFile => aFile(bytes, name);

test('only the user that fluxd runs as can read them, and an agent cannot write them by mistake', async () => {
  const folder = await tempFolder();
  const files = filesIn(folder);
  const file = aFile('0123456789');
  files.put('app', partOf(file, 0, 4));
  const place = placeOf(folder);
  expect(modeOf(dirname(place))).toBe(0o700);
  expect(modeOf(place)).toBe(0o700);
  expect(readdirSync(place).toSorted()).toEqual(['about.json', 'part']);
  expect(readdirSync(place).map((name) => modeOf(join(place, name)))).toEqual([0o600, 0o600]);
  files.put('app', partOf(file, 4));
  expect(modeOf(pathOf(files, file))).toBe(0o400);
});

test('nothing that came with a file is in its path, and its ending is by its content', async () => {
  const folder = await tempFolder();
  const files = filesIn(folder);
  const tricks = [
    named('#!/bin/sh', '../../../run.sh'),
    named(pictures.png(1, 1), 'page.html'),
    named('%PDF-1.7', '-rf'),
  ];
  for (const file of tricks) putFile(files, file);
  const paths = tricks.map((file) => pathOf(files, file));
  expect(paths.map((path) => path.slice(path.lastIndexOf('/')))).toEqual([
    '/file',
    '/file.png',
    '/file.pdf',
  ]);
  const all = readdirSync(join(folder, 'attachments'));
  expect(all).toHaveLength(3);
  expect(all.every((name) => /^[0-9a-f]{64}$/u.test(name))).toBe(true);
  const about = paths.map((path) => readFileSync(join(dirname(path), 'about.json'), 'utf8'));
  expect(about.join('')).not.toMatch(/run\.sh|page\.html|-rf/u);
});

test('two ids that differ in capitals only are two files', async () => {
  const files = filesIn(await tempFolder());
  const [small, large] = [aFile('small'), aFile('large')];
  Object.assign(small.named, { id: 'abc' });
  Object.assign(large.named, { id: 'ABC' });
  putFile(files, small);
  putFile(files, large);
  expect(textOf(files, small)).toBe('small');
  expect(textOf(files, large)).toBe('large');
});

test('one that was half here when fluxd ended goes on from there', async () => {
  const folder = await tempFolder();
  const file = aFile('0123456789');
  filesIn(folder).put('app', partOf(file, 0, 4));
  const files = filesIn(folder);
  expect(files.put('app', partOf(file, 0, 0))).toEqual({ has: 4 });
  putFile(files, file);
  expect(textOf(files, file)).toBe('0123456789');
  expect(filesIn(folder).path(file.named)).toBe(files.path(file.named));
});

test('one that was whole and not named yet when fluxd ended is whole', async () => {
  const folder = await tempFolder();
  const file = aFile(pictures.gif(1, 1));
  const before = filesIn(folder);
  putFile(before, file);
  const path = pathOf(before, file);
  renameSync(path, join(dirname(path), 'part'));
  expect(filesIn(folder).path(file.named)).toBe(path);
});

test('one of which nothing but its name came is there to go on with', async () => {
  const folder = await tempFolder();
  const file = aFile('0123456789');
  filesIn(folder).put('app', partOf(file, 0, 4));
  rmSync(join(placeOf(folder), 'part'));
  const files = filesIn(folder);
  expect(files.put('app', partOf(file, 0, 0))).toEqual({ has: 0 });
  putFile(files, file);
  expect(textOf(files, file)).toBe('0123456789');
});

test.each([
  ['about.json', 'not json'],
  ['about.json', '{"id":3}'],
  ['file', 'longer than it was said to be'],
])('one whose %s makes no sense is gone, and can come again', async (name, text) => {
  const folder = await tempFolder();
  const file = aFile('0123456789');
  putFile(filesIn(folder), file);
  const path = join(placeOf(folder), name);
  chmodSync(path, 0o600);
  writeFileSync(path, text);
  const files = filesIn(folder);
  expect(files.path(file.named)).toBeUndefined();
  expect(readdirSync(join(folder, 'attachments'))).toEqual([]);
  putFile(files, file);
  expect(files.path(file.named)).toBeDefined();
});

test('one that somebody deleted by hand is not here, and can come again', async () => {
  const folder = await tempFolder();
  const files = filesIn(folder);
  const file = aFile('0123456789');
  putFile(files, file);
  rmSync(pathOf(files, file));
  expect(files.piece(file.named.id, 0)).toBeUndefined();
  putFile(files, file);
  expect(files.path(file.named)).toBeDefined();
});

test('if they cannot be read the box still starts, says so once, and tries again', async () => {
  const folder = await tempFolder();
  writeFileSync(join(folder, 'attachments'), 'in the way');
  const said: string[] = [];
  const files = filesIn(folder, undefined, (sentence) => {
    said.push(sentence);
  });
  const file = aFile('0123456789');
  expect(files.path(file.named)).toBeUndefined();
  expect(() => files.put('app', partOf(file))).toThrow('EEXIST');
  expect(said).toHaveLength(1);
  rmSync(join(folder, 'attachments'));
  putFile(files, file);
  expect(files.path(file.named)).toBeDefined();
});

test('what came is on the drive before it is said to be here, and so are the names', async () => {
  const folder = await tempFolder();
  const files = filesIn(folder);
  const file = aFile('0123456789');
  const steps = await flushedIn(folder, () => {
    files.put('app', partOf(file, 0, 4));
    files.put('app', partOf(file, 4));
  });
  const place = basename(placeOf(folder));
  expect(steps).toEqual([
    'write about.json.new',
    'flush about.json.new',
    'name about.json',
    `flush ${place}`,
    'write part',
    'flush part',
    'write part',
    'flush part',
    'name file',
    `flush ${place}`,
  ]);
});
