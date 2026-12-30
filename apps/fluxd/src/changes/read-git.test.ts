import { changedFiles } from '@flux/protocol';
import { expect, test } from 'vitest';

import { asNew } from './as-new.ts';
import { pathText } from './path-text.ts';
import { readCounts } from './read-counts.ts';
import { readPieces } from './read-pieces.ts';
import { readRows } from './read-rows.ts';

const { limits } = changedFiles;
const zeros = '0'.repeat(7);
// As git gives them, from a real run.
const raw = [
  `:100644 000000 587be6b ${zeros} D\0n\u00E9/\u00FF a\0`,
  ':100644 100755 94ebaf9 94ebaf9 R100\0old\0new\0',
  `:100644 120000 d00491f ${zeros} T\0link\0`,
  `:160000 160000 d00491f ${zeros} M\0lib\0`,
];

test('each kind of row is read, and what was cut off is no row', () => {
  const rows = [
    { path: 'n\u00E9/\u00FF a', kind: 'deleted' },
    { path: 'new', was: 'old', kind: 'renamed' },
    { path: 'link', kind: 'changed', type: 'link' },
    { path: 'lib', kind: 'changed', type: 'repo' },
  ];
  expect(readRows(raw.join(''))).toEqual(rows);
  expect(readRows('')).toEqual([]);
  expect(readRows(raw.join('').slice(0, -2))).toEqual(rows.slice(0, 3));
  expect(readRows(raw.slice(0, 2).join('').slice(0, -1))).toEqual(rows.slice(0, 1));
});

test('one in the middle of a merge is one row', () => {
  const unmerged = `:000000 000000 ${zeros} ${zeros} U\0f\0`;
  const changed = `:100644 100644 2bdf67a ${zeros} M\0f\0`;
  const row = [{ path: 'f', kind: 'changed' }];
  expect(readRows(unmerged)).toEqual(row);
  expect(readRows(unmerged + changed)).toEqual(row);
  expect(readRows(changed + unmerged)).toEqual(row);
});

test('lines are counted for each path, also with a tab or two names', () => {
  const said = '1\t2\ta\tb\n\0-\t-\tpicture\u00000\t0\t\0old\0new\u00003\t';
  expect([...readCounts(said)]).toEqual([
    ['a\tb\n', { added: 1, removed: 2 }],
    ['picture', { binary: true }],
    ['new', { added: 0, removed: 0 }],
  ]);
});

test('a name that is not UTF-8 is written out, and found again by that', () => {
  const bytes = 'n\u00E9/\u00FF a';
  const named = String.raw`n\xE9/\xFF a`;
  expect(pathText.text(bytes)).toBe(named);
  expect(pathText.patterns(named)).toEqual([String.raw`:(glob)n\\xE9/\\xFF a`, ':(glob)n?/? a']);
  expect(pathText.pattern(bytes)).toBe(':(glob)n?/? a');
  expect(pathText.bytes(named)).toBe(bytes);
  expect(pathText.bytes('café')).toBeUndefined();
  // Written out, this one would not have been.
  expect(pathText.bytes(String.raw`caf\xC3\xA9`)).toBeUndefined();
  expect(pathText.text('caf\u00C3\u00A9')).toBe('café');
  expect(pathText.pattern('caf\u00C3\u00A9[1]')).toBe(String.raw`:(glob)café\[1]`);
});

const header = 'diff --git a/f b/f\nindex 1..2 100644\n--- a/f\n+++ b/f\n';

test('lines that look like something of git are lines', () => {
  const said = `${header}@@ -3,3 +3,3 @@ function\n a\n--- a/f\n+@@ -1 +1 @@\n b\n@@ -90 +90,0 @@\n-diff --git a/f b/f\n`;
  expect(readPieces(said, false)).toEqual({
    pieces: [
      { before: 3, after: 3, lines: [' a', '--- a/f', '+@@ -1 +1 @@', ' b'] },
      { before: 90, after: 90, lines: ['-diff --git a/f b/f'] },
    ],
    isCut: false,
    isBinary: false,
  });
});

test('a file with too many lines is cut, and its pieces fit into parts and go on in number', () => {
  const lines = Array.from(
    { length: limits.lines + 1 },
    (_, at) => `+${'é'.repeat(50)}${String(at)}`,
  );
  const said = Buffer.from(
    `${header}@@ -0,0 +1,${String(lines.length)} @@\n${lines.join('\n')}\n`,
  ).toString('latin1');
  const { pieces, isCut } = readPieces(said, false);
  expect(isCut).toBe(true);
  expect(pieces.flatMap((piece) => piece.lines)).toEqual(lines.slice(0, limits.lines));
  expect(pieces.length).toBeGreaterThan(1);
  const counts = pieces.map((piece) => piece.lines.length);
  expect(pieces.map(({ before, after }) => [before, after])).toEqual(
    counts.map((_, at) => [0, 1 + counts.slice(0, at).reduce((sum, one) => sum + one, 0)]),
  );
  expect(Math.max(...pieces.map((piece) => JSON.stringify(piece).length))).toBeLessThan(66_000);
  // One line fewer is all of it.
  const whole = asNew.patch({ data: 'a\n'.repeat(limits.lines), isCut: false });
  expect(readPieces(whole, false)).toMatchObject({ isCut: false });
});

test('of a very long line only the start is sent, and never half a letter', () => {
  const data = `short\n${'a'.repeat(limits.line - 1)}😀${'b'.repeat(1_000_000)}`;
  const bytes = Buffer.from(data).toString('latin1');
  const { pieces, isCut } = readPieces(asNew.patch({ data: bytes, isCut: false }), false);
  expect(isCut).toBe(false);
  expect(pieces).toEqual([
    {
      before: 0,
      after: 1,
      lines: ['+short', `+${'a'.repeat(limits.line - 1)}`, String.raw`\ No newline at end of file`],
      long: [1],
    },
  ]);
});

test('where the end of a file is missing its last line is only a start', () => {
  const { pieces, isCut } = readPieces(asNew.patch({ data: 'one\ntw', isCut: true }), true);
  expect(isCut).toBe(true);
  expect(pieces).toEqual([{ before: 0, after: 1, lines: ['+one', '+tw'], long: [1] }]);
});

test('an empty file has no lines, and a binary one says so', () => {
  const [empty, binary] = [
    { data: '', isCut: false },
    { data: 'a\0b\n', isCut: false },
  ] as const;
  const none = { pieces: [], isCut: false };
  expect(asNew.counts(empty)).toEqual({ added: 0, removed: 0 });
  expect(readPieces(asNew.patch(empty), false)).toEqual({ ...none, isBinary: false });
  expect(asNew.counts(binary)).toEqual({ binary: true });
  expect(readPieces(asNew.patch(binary), false)).toEqual({ ...none, isBinary: true });
});
