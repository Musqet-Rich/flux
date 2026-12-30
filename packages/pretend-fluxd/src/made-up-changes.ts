import type { ChangedFile, ChangedPiece } from '@flux/protocol';
import { changedFiles } from '@flux/protocol';

export interface MadeUpChange {
  file: ChangedFile;
  pieces: ChangedPiece[];
  cut?: true;
}

const countOf = (pieces: readonly ChangedPiece[], sign: string): number =>
  pieces.flatMap(({ lines }) => lines).filter((line) => line.startsWith(sign)).length;

const withLines = (
  file: Pick<ChangedFile, 'path' | 'kind' | 'was' | 'type'>,
  ...pieces: ChangedPiece[]
): MadeUpChange => ({
  file: { ...file, added: countOf(pieces, '+'), removed: countOf(pieces, '-') },
  pieces,
});

const { limits } = changedFiles;
const noEnd = String.raw`\ No newline at end of file`;

// Longer than a box sends.
const lock: MadeUpChange = {
  file: { path: 'pnpm-lock.yaml', kind: 'changed', added: 8211, removed: 4030 },
  pieces: [
    {
      before: 12,
      after: 12,
      lines: Array.from({ length: limits.lines }, (_, at) => {
        const sign = at % 3 === 0 ? '-' : '+';
        return `${sign}  made-up-package-${String(at)}: 1.${String(at % 40)}.0`;
      }),
    },
  ],
  cut: true,
};

// One of each kind that a session can have changed, by path.
export const madeUpChanges: readonly MadeUpChange[] = (
  [
    withLines(
      { path: 'docs/old plan.md', kind: 'deleted' },
      { before: 1, after: 0, lines: ['-# The plan', '-', '-Round each line. Then add them up.'] },
    ),
    { file: { path: 'docs/totals.png', kind: 'added', binary: true }, pieces: [] },
    lock,
    withLines(
      {
        path: 'src/reports/quarterly/a-folder-with-a-long-name/round-at-the-end.ts',
        was: 'src/round.ts',
        kind: 'renamed',
      },
      {
        before: 1,
        after: 1,
        lines: [
          '-export const round = (value: number): number => Math.round(value);',
          '+// Once, at the end: rounding each line made the total a cent off.',
          '+export const roundAtTheEnd = (values: readonly number[]): number =>',
          '+  Math.round(values.reduce((sum, value) => sum + value, 0));',
        ],
      },
    ),
    withLines(
      { path: 'src/table.min.js', kind: 'changed' },
      {
        before: 1,
        after: 1,
        lines: [
          `-${'var a=1;'.repeat(limits.line / 8)}`,
          `+${'var b=2;'.repeat(limits.line / 8)}`,
          noEnd,
        ],
        long: [0, 1],
      },
    ),
    withLines(
      { path: 'src/totals.ts', kind: 'changed' },
      {
        before: 1,
        after: 1,
        lines: [
          "-import { round } from './round.ts';",
          "+import { roundAtTheEnd } from './reports/quarterly/a-folder-with-a-long-name/round-at-the-end.ts';",
          ' ',
          ' export interface Line {',
          '   price: number;',
        ],
      },
      {
        before: 40,
        after: 40,
        lines: [
          ' export const total = (lines: readonly Line[]): number => {',
          '-  let sum = 0;',
          '-  for (const { price } of lines) sum += round(price);',
          '-  return sum;',
          '+  return roundAtTheEnd(lines.map(({ price }) => price));',
          ' };',
        ],
      },
    ),
    withLines(
      { path: 'src/totals.test.ts', kind: 'added' },
      {
        before: 0,
        after: 1,
        lines: [
          "+test('a total is not a cent off', () => {",
          '+  expect(total([{ price: 0.4 }, { price: 0.4 }])).toBe(1);',
          '+});',
        ],
      },
    ),
    withLines(
      { path: 'today', kind: 'added', type: 'link' },
      { before: 0, after: 1, lines: ['+docs/2026-12-29.md', noEnd] },
    ),
  ] satisfies MadeUpChange[]
).toSorted((a, b) => (a.file.path < b.file.path ? -1 : 1));
