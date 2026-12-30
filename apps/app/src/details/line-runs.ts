import type { ChangedPiece } from '@flux/protocol';

export interface LineRun {
  // Where its first line is in the piece.
  at: number;
  is: 'new' | 'gone' | 'same';
  // Each line begins with its sign, so that they are not told apart by their colour alone.
  text: string;
}

const kinds: ReadonlyMap<string, LineRun['is']> = new Map([
  ['+', 'new'],
  ['-', 'gone'],
]);

// The lines of a piece, with those of one kind that follow each other as one. A file can have
// thousands, and each as an element of its own would make the page slow.
export const lineRuns = ({ lines, long = [] }: ChangedPiece): LineRun[] => {
  const cut = new Set(long);
  const runs: LineRun[] = [];
  for (const [at, line] of lines.entries()) {
    const is = kinds.get(line.charAt(0)) ?? 'same';
    const text = cut.has(at) ? `${line} … (there is more of this line)` : line;
    const last = runs.at(-1);
    if (last?.is === is) last.text += `\n${text}`;
    else runs.push({ at, is, text });
  }
  return runs;
};
