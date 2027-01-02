import { spawnSync } from 'node:child_process';
import { chmod, cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { TestContext } from 'node:test';

import { built } from '../built.ts';
import { thrownAwayMac } from './beside/thrown-away-mac.ts';
import { emptyFolder } from './empty-folder.ts';
import { madeManifest } from './made-manifest.ts';
import { placeBroken } from './place-broken.ts';

const lowest = '24.11.0';

export interface Installed {
  readonly program: string;
  readonly data: string;
  // Updates it to a version that ends at its first line.
  readonly updateToBroken: (version: string) => Promise<void>;
  readonly output: () => Promise<string>;
  readonly fluxd: (...args: readonly string[]) => { status: number | null; said: string };
}

// As an installer leaves it: two versions, of which the later one is in force. In a folder of its own, or
// in this one. `guard` stops on a machine that is not thrown away afterwards.
export const installFluxd = async (
  t: TestContext,
  given?: { readonly folder: string; readonly env: Readonly<Record<string, string | undefined>> },
  guard = thrownAwayMac,
): Promise<Installed> => {
  guard();
  const { folder, env } = given ?? { folder: await emptyFolder(t), env: process.env };
  const program = join(folder, 'the program');
  const data = join(folder, 'data');
  const build = dirname(built('fluxd'));
  for (const version of ['3.0.0-rc.1', '3.0.0-rc.2']) {
    const versionFolder = join(program, 'versions', version);
    // oxlint-disable-next-line no-await-in-loop -- one after the other is as good
    await cp(build, versionFolder, { recursive: true });
    // oxlint-disable-next-line no-await-in-loop -- the same
    await writeFile(join(versionFolder, 'manifest.json'), madeManifest(build, version).manifest);
  }
  const starter = join(program, 'fluxd');
  await cp(join(dirname(built('fluxd')), 'starter.sh'), starter);
  await chmod(starter, 0o700);
  await writeFile(
    join(program, 'in-force'),
    `current 3.0.0-rc.2 ${lowest}\nbefore 3.0.0-rc.1 ${lowest}\nhighest 3.0.0-rc.2\n`,
  );
  await mkdir(data, { mode: 0o700 });
  return {
    program,
    data,
    updateToBroken: (version) => placeBroken(t, { program, running: '3.0.0-rc.2', build, version }),
    output: () => readFile(join(data, 'fluxd-output.txt'), 'utf8'),
    fluxd: (...args) => {
      const { status, stdout, stderr } = spawnSync(starter, args, {
        encoding: 'utf8',
        env: { ...env, FLUXD_DATA: data, FLUX_TOKEN: 'not for the service' },
      });
      return { status, said: `${stdout}${stderr}` };
    },
  };
};
