import { buildStamp } from '@flux/protocol';
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

import { writeWhole } from './aside/write-whole.ts';
import { errorCode } from './error-code.ts';
import { releaseVersion } from './release/release-version.ts';
import { installedProgram } from './service/installed-program.ts';
import { StartError } from './start-error.ts';

// A file in the data folder that says which installed fluxd uses it, by the folder of its program. Whoever
// works on fluxd runs a build of a checkout too, and that is not to open the box they use every day: it may
// write what no release can read.

const name = 'installed';

const read = (folder: string): string | undefined => {
  try {
    return readFileSync(join(folder, name), 'utf8').trim();
  } catch (error) {
    if (errorCode(error) === 'ENOENT') return undefined;
    throw error;
  }
};

// For who holds the folder. Does nothing in a build from a checkout, which is not in a folder of versions.
const write = (folder: string, file = import.meta.filename): void => {
  const program = installedProgram(file)?.folder;
  if (program !== undefined && read(folder) !== program)
    writeWhole(join(folder, name), `${program}\n`);
};

// Once the program is gone, the data is anybody's.
const refuse = (
  folder: string,
  version = buildStamp.version,
  file = import.meta.filename,
): void => {
  if (releaseVersion.read(version) !== undefined) return;
  const program = read(folder);
  if (program === undefined || !isAbsolute(program)) return;
  if (!existsSync(join(program, 'in-force'))) return;
  // It may be this very program, installed from a build that is no release.
  if (installedProgram(file)?.folder === program) return;
  throw new StartError(
    `${folder} is the data of the installed fluxd, and this one is a build from a checkout. Set FLUXD_DATA to another folder.`,
  );
};

export const installedMark: {
  names: readonly string[];
  write: typeof write;
  refuse: typeof refuse;
} = { names: [name, `${name}.new`], write, refuse };
