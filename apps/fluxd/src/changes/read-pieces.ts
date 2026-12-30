import type { ChangedPiece } from '@flux/protocol';
import { changedFiles } from '@flux/protocol';

export interface Pieces {
  readonly pieces: ChangedPiece[];
  readonly isCut: boolean;
  readonly isBinary: boolean;
}

const { limits } = changedFiles;
// Bytes of one piece as JSON, so that several fit into a part of an answer.
const pieceSize = 65_536;

// The start of a hunk, with where it begins and how many lines it has on either side.
const start = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u;

const isBefore = (sign: string | undefined): boolean => sign === ' ' || sign === '-';
const isAfter = (sign: string | undefined): boolean => sign === ' ' || sign === '+';

// One line as it is sent. No more of it is decoded than may be needed, as it can be the whole of a
// large file.
const shown = (line: string): { text: string; isLong: boolean } => {
  const text = Buffer.from(line.slice(0, 4 * limits.line + 1), 'latin1').toString('utf8');
  if (text.length <= limits.line + 1) return { text, isLong: false };
  // Not one half of a letter that takes two units.
  return { text: text.slice(0, limits.line + 1).replace(/[\uD800-\uDBFF]$/u, ''), isLong: true };
};

// Puts lines together to pieces that are not too large.
class Collected {
  readonly pieces: ChangedPiece[] = [];
  lines = 0;
  #piece: ChangedPiece | undefined;
  #left = 0;
  #before = 0;
  #after = 0;

  begin(before: number, after: number): void {
    this.#before = before;
    this.#after = after;
    this.#piece = undefined;
  }

  add(line: string, isStart: boolean): void {
    const { text, isLong } = shown(line);
    const size = Buffer.byteLength(JSON.stringify(text)) + 1;
    if (this.#piece === undefined || size > this.#left) {
      this.#piece = { before: this.#before, after: this.#after, lines: [] };
      this.#left = pieceSize;
      this.pieces.push(this.#piece);
    }
    this.#left -= size;
    if (isLong || isStart) (this.#piece.long ??= []).push(this.#piece.lines.length);
    this.#piece.lines.push(text);
    this.lines += 1;
    if (isBefore(text[0])) this.#before += 1;
    if (isAfter(text[0])) this.#after += 1;
  }
}

// What `git diff` says of one file, byte by byte. If it was cut off somewhere, its last line is only
// the start of one. Where a file has become a link git tells of two, one gone and one new.
export const readPieces = (said: string, isEndMissing: boolean): Pieces => {
  const all = said.split('\n');
  const last = all.length - 1;
  const found = new Collected();
  let [before, after] = [0, 0];
  let isBinary = false;
  let isCut = isEndMissing;
  for (const [at, line] of all.entries()) {
    const isInside = before > 0 || after > 0;
    const isRemark = line.startsWith('\\') && found.pieces.length > 0;
    if (!isInside && !isRemark) {
      const [, from = '', fromCount = '1', to = '', toCount = '1'] = start.exec(line) ?? [];
      if (from !== '') {
        [before, after] = [Number(fromCount), Number(toCount)];
        found.begin(Number(from), Number(to));
      } else if (line.startsWith('Binary files ')) isBinary = true;
      continue;
    }
    if (line === '') continue;
    if (found.lines === limits.lines) {
      isCut = true;
      break;
    }
    found.add(line, isEndMissing && at === last);
    before -= Number(isBefore(line[0]));
    after -= Number(isAfter(line[0]));
  }
  return { pieces: found.pieces, isCut, isBinary };
};
