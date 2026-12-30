import { closeSync, fsyncSync, openSync, readFileSync, writeSync } from 'node:fs';

import { isMissing } from '../is-missing.ts';
import type { GivenLine } from './given-line.ts';
import { readGivenLine } from './read-given-line.ts';

const textOf = (path: string): string => {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if (isMissing(error)) return '';
    throw error;
  }
};

export interface GivenMessages {
  readonly all: () => readonly GivenLine[];
  // It is on the disk when this returns, and throws if it cannot be.
  readonly add: (line: GivenLine) => void;
}

// The file beside a history of Pi's that says which message of Flux's each one in it is. A line cut
// off by a crash was never acted on, so it counts for nothing.
export const givenMessages = (path: string): GivenMessages => ({
  all: () =>
    textOf(path)
      .split('\n')
      .flatMap((line) => readGivenLine(line)),
  add: (line) => {
    const file = openSync(path, 'a', 0o600);
    try {
      // Begins a line of its own, whatever a crash left before it.
      writeSync(file, `\n${JSON.stringify(line)}\n`);
      fsyncSync(file);
    } finally {
      closeSync(file);
    }
  },
});
