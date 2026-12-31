import { basename, dirname } from 'node:path';

// A file was not moved, as there is one of its name in the other folder already. It has the code that an
// error of the system would have.
export class NotMovedError extends Error {
  readonly code = 'EEXIST';

  constructor(from: string, to: string) {
    super(
      `there is a \`${basename(from)}\` both in ${dirname(from)} and in ${dirname(to)}: EEXIST`,
    );
    this.name = 'NotMovedError';
  }
}
