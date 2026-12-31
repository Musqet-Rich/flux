import { join } from 'node:path';

import { writeWhole } from '../aside/write-whole.ts';
import { releaseVersion } from '../release/release-version.ts';
import { inForce, type InstalledVersion } from '../service/in-force.ts';
import type { ProgramNow } from './look-at-program.ts';
import { lookAtProgram } from './look-at-program.ts';

const isBelow = (version: string, other: string | undefined): boolean => {
  const [one, two] = [releaseVersion.read(version), releaseVersion.read(other ?? '')];
  return one !== undefined && two !== undefined && releaseVersion.compare(one, two) < 0;
};

// The one that ran is known to do so, and one that was put in force since and never started is not.
const beforeOf = (
  { current, before }: ProgramNow['says'],
  running: string,
): InstalledVersion | undefined =>
  [current, before].find((one) => one?.version === running) ?? current;

// By one rename. Throws what the system says if that was not done, and then all is as it was.
const write = (program: string, text: string): void => {
  try {
    writeWhole(join(program, 'in-force'), text);
  } catch (error) {
    // The drive can still refuse after the rename, and then it is done all the same.
    const after = lookAtProgram(program);
    if (!after.ok || after.text !== text) throw error;
  }
};

// For who has the lock: puts a version in force, or throws as `write` does.
const put = (program: string, now: ProgramNow, next: InstalledVersion, running: string): void => {
  // It was done before, and only the restart is missing.
  if (now.says.current.version === next.version) return;
  const text = inForce.change(now.text, {
    current: next,
    before: beforeOf(now.says, running),
    highest: next.version,
  });
  write(program, text);
};

export const switchVersion: {
  isBelow: typeof isBelow;
  put: typeof put;
  write: typeof write;
} = { isBelow, put, write };
