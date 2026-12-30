import type { BigIntStats } from 'node:fs';

// Another one as soon as somebody writes to the file, or puts another in its place. Not by `ctime`: that
// is another one too once a Mac notes on the file that somebody has opened it, or its rights change.
export const versionOf = ({ ino, size, mtimeNs }: BigIntStats): string =>
  [ino, size, mtimeNs].map((one) => one.toString(36)).join('-');
