import { expect, test } from 'vitest';

import { changedFiles } from './changed-files.ts';
import { requests } from './requests.ts';

const { isFile, isPiece, limits } = changedFiles;
const file = { path: 'a.txt', kind: 'changed' };

test.each([
  { path: '' },
  { kind: 'moved' },
  { was: null },
  { type: 'file' },
  { added: -1 },
  { removed: 1.5 },
  { binary: 'yes' },
])('a row with %j makes no sense', (wrong) => {
  expect(isFile({ ...file, glow: 'of a later version' })).toBe(true);
  expect(isFile({ ...file, ...wrong })).toBe(false);
});

test('a line without its sign makes no sense', () => {
  const piece = { before: 1, after: 1, lines: [' a', '-b', '+c', '\\ d', '+'] };
  expect(isPiece(piece)).toBe(true);
  expect(isPiece({ ...piece, lines: ['a'] })).toBe(false);
  expect(isPiece({ ...piece, lines: [''] })).toBe(false);
  expect(isPiece({ ...piece, long: [-1] })).toBe(false);
});

test('the longest path there can be fits into its row, whatever its bytes are', () => {
  expect(isFile({ ...file, path: String.raw`\xE9`.repeat(4096) })).toBe(true);
  expect(isFile({ ...file, path: 'a'.repeat(16_385) })).toBe(false);
  // The longest line fits many times into a part of an answer.
  expect(limits.line * 6 * 2).toBeLessThan(262_144);
});

test('a row that makes no sense is left out and given beside it', () => {
  const bad = { ...file, kind: 'moved' };
  expect(requests.readResult('diff.list', { files: [file, bad] })).toEqual({
    result: { files: [file] },
    leftOut: [bad],
  });
});

test('a file is asked for by a path, and the session by its name', () => {
  const session = 'boxA-boxA_boxA-boxA_01-s1';
  expect(requests.isParams('diff.file', { session, path: 'a' })).toBe(true);
  expect(requests.isParams('diff.file', { session, path: '' })).toBe(false);
  expect(requests.isParams('diff.file', { session, path: 'a', was: null })).toBe(false);
  expect(requests.isParams('diff.list', { session: 'x' })).toBe(false);
});

test.each([true, undefined])('a list may say that its repo uses filters: %j', (filtered) => {
  const result = { files: [file], filtered };
  expect(requests.readResult('diff.list', result)).toEqual({ result, leftOut: [] });
  expect(requests.readResult('diff.list', { ...result, filtered: 'yes' })).toBeUndefined();
});
