import { expect, test } from 'vitest';

import { folderFiles } from './folder-files.ts';
import { requests } from './requests.ts';

const { isFile, limits } = folderFiles;
const file = { name: 'a.txt', type: 'file', size: 3 };
const session = 'boxA-boxA_boxA-boxA_01-s1';

test.each([{ name: '' }, { type: 'pipe' }, { size: -1 }, { size: null }])(
  'a row with %j makes no sense',
  (wrong) => {
    expect(isFile({ ...file, glow: 'of a later version' })).toBe(true);
    expect(isFile({ ...file, ...wrong })).toBe(false);
  },
);

test('a row that makes no sense is left out and given beside it', () => {
  const bad = { ...file, type: 'pipe' };
  expect(requests.readResult('files.list', { files: [file, bad] })).toEqual({
    result: { files: [file] },
    leftOut: [bad],
  });
});

test('a folder is asked for by its path or not at all, and a file always', () => {
  expect(requests.isParams('files.list', { session })).toBe(true);
  expect(requests.isParams('files.list', { session, path: 'src' })).toBe(true);
  expect(requests.isParams('files.list', { session, path: '' })).toBe(false);
  expect(requests.isParams('files.read', { session, path: 'a', from: 0 })).toBe(true);
  expect(requests.isParams('files.read', { session, from: 0 })).toBe(false);
  expect(requests.isParams('files.read', { session, path: 'a', from: -1 })).toBe(false);
});

test('the folder is that of a session or the one that a box shares, and never both or none', () => {
  const box = session.slice(0, 22);
  expect(requests.isParams('files.list', { box })).toBe(true);
  expect(requests.isParams('files.read', { box, path: 'a', from: 0 })).toBe(true);
  expect(requests.isParams('files.list', { box, session })).toBe(false);
  expect(requests.isParams('files.read', { box, session, path: 'a', from: 0 })).toBe(false);
  expect(requests.isParams('files.list', {})).toBe(false);
  expect(requests.isParams('files.list', { box: session })).toBe(false);
});

test('a part of a file fits into a part of an answer', () => {
  const data = 'A'.repeat((limits.part / 3) * 4);
  const part = { data, size: limits.file, version: 'a' };
  expect(requests.isResult('files.read', part)).toBe(true);
  expect(JSON.stringify(part).length).toBeLessThan(262_144);
  expect(requests.isResult('files.read', { ...part, version: '' })).toBe(false);
});
