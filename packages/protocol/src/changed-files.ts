import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';

// What a session has changed in its files: the rows of `diff.list`, and the lines of one file for
// `diff.file` (2-messages-versions, 2.4).

export interface ChangedFile {
  // From the folder of the session, with `/` between its parts. If the name is not UTF-8, each byte
  // that is not plain ASCII is written as `\xE9`. The app sends it back as it came.
  path: string;
  kind: 'added' | 'changed' | 'deleted' | 'renamed';
  // Its old name, only with `renamed`.
  was?: string | undefined;
  // Left out for a file. A link is never followed: its one line is where it points. `repo` is one
  // inside this one, of which only the commit is known.
  type?: 'link' | 'repo' | undefined;
  // Lines. Both are left out if they were not counted: it is binary, or there was too much to count.
  added?: number | undefined;
  removed?: number | undefined;
  // It has no lines to show, or its repo says that they are not for people.
  binary?: boolean | undefined;
}

// Lines that stand together in the file.
export interface ChangedPiece {
  // The number of the first line, before and after. In a file that is new or gone one of them counts
  // from 0 or 1, and no line has that number.
  before: number;
  after: number;
  // Each begins with its sign: ` ` was there and still is, `-` was taken away, `+` is new. One that
  // begins with `\` is a remark of git on the line above it, that no line end follows it.
  lines: string[];
  // The places in `lines`, from 0, of those of which this is only the start.
  long?: number[] | undefined;
}

// How much a box sends of each at most. The answer says so if there is more.
const limits: Readonly<Record<'files' | 'lines' | 'bytes' | 'line', number>> = {
  // In a list.
  files: 2000,
  // Of one file.
  lines: 5000,
  bytes: 1_048_576,
  // Of one line, in UTF-16 units, without its sign.
  line: 2000,
};

const { isShape, isOneOf, isOptional, isText, isBoolean, isList, isMatch } = guards;
const { isCount } = fields;

// Each byte of the longest path may be written as four letters.
const isPath: Guard<string> = isText(16_384);

const isFile: Guard<ChangedFile> = isShape<ChangedFile>({
  path: isPath,
  kind: isOneOf(['added', 'changed', 'deleted', 'renamed']),
  was: isOptional(isPath),
  type: isOptional(isOneOf(['link', 'repo'])),
  added: isOptional(isCount),
  removed: isOptional(isCount),
  binary: isOptional(isBoolean),
});

const isPiece: Guard<ChangedPiece> = isShape<ChangedPiece>({
  before: isCount,
  after: isCount,
  lines: isList(isMatch(/^[ +\-\\]/u)),
  long: isOptional(isList(isCount)),
});

export const changedFiles: {
  readonly limits: typeof limits;
  isPath: typeof isPath;
  isFile: typeof isFile;
  isPiece: typeof isPiece;
} = { limits, isPath, isFile, isPiece };
