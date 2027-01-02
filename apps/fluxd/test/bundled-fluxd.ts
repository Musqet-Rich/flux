import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'tsdown';
import { afterAll } from 'vitest';

import { noLaunchctl } from './no-launchctl.ts';
import { onlyTemp } from './only-temp.ts';

const fluxd = fileURLToPath(new URL('..', import.meta.url));

// One file made of the sources as they are now, as a build makes it, for a test file that starts fluxd
// many times: it loads far sooner than all of them. In a folder of its own, so that no build from
// before is ever taken for it, and without launchctl. Gives the file, which goes after the tests.
export const bundledFluxd = async (): Promise<string> => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'fluxd-test-')));
  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  symlinkSync(join(fluxd, 'node_modules'), join(folder, 'node_modules'));
  await build({ cwd: fluxd, outDir: join(folder, 'dist'), logLevel: 'silent' });
  const file = join(folder, 'dist', 'fluxd.mjs');
  writeFileSync(file, onlyTemp.into(noLaunchctl.takenOutOf(readFileSync(file, 'utf8'))));
  // These have the real one in them, and no test needs them from here.
  for (const name of ['install.sh', 'starter.sh']) rmSync(join(folder, 'dist', name));
  return file;
};
