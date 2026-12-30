import { readFileSync } from 'node:fs';
import { chmod, writeFile } from 'node:fs/promises';
import { delimiter, join } from 'node:path';

import { tempFolder } from './temp-folder.ts';

export interface StandInGh {
  // A PATH where it is the first `gh`.
  readonly path: string;
  readonly folder: string;
  // What it was given each time, in one text.
  readonly asked: () => string;
}

// A program `gh` that asks nobody: a script of the shell, that first notes what it was given.
export const standInGh = async (script: string): Promise<StandInGh> => {
  const folder = await tempFolder();
  const program = join(folder, 'gh');
  const note = `for one in "$@"; do echo "$one"; done >> "$(dirname "$0")/asked"`;
  await writeFile(program, `#!/bin/sh\n${note}\n${script}\n`);
  await chmod(program, 0o755);
  return {
    path: [folder, '/usr/bin', '/bin'].join(delimiter),
    folder,
    asked: () => readFileSync(join(folder, 'asked'), 'utf8'),
  };
};
