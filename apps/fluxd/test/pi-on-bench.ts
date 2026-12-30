import { chmod, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { BoxOptions } from '../src/start-box.ts';
import { agentsHere } from '../src/agents-here.ts';
import { tempFolder } from './temp-folder.ts';

const program = fileURLToPath(import.meta.resolve('./stand-in-pi.ts'));

// What a box is started with that has Pi and no other agent, all of it as in fluxd itself but the
// program. That one is of `stand-in-pi.ts`.
export const piOnBench = async (): Promise<Required<Pick<BoxOptions, 'runs'>>> => {
  const bin = await tempFolder();
  // Its version comes from the shell, as that saves a start of Node for each check.
  const lines = [
    '#!/bin/sh',
    `[ "$1" = --version ] && echo 1.12.0 && exit 0`,
    `exec '${process.execPath}' '${program}' "$@"`,
  ];
  await writeFile(join(bin, 'pi'), `${lines.join('\n')}\n`);
  await chmod(join(bin, 'pi'), 0o755);
  const env = { PATH: [bin, '/usr/bin', '/bin'].join(':'), HOME: await tempFolder() };
  return { runs: (folder) => agentsHere({ folder, env, warn: () => {} }) };
};
