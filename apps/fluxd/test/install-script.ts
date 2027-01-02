import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';

import { bundle } from './bundle.ts';
import { noLaunchctl } from './no-launchctl.ts';
import { onlyTemp } from './only-temp.ts';

// The text of a program as a build bundles it, made once for a test file, but that it has no launchctl.
export const bundled = async (
  entry: string,
  version: string,
  isRaised?: boolean,
): Promise<string> => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'fluxd-test-')));
  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  return onlyTemp.into(noLaunchctl.takenOutOf(await bundle(entry, version, folder, isRaised)));
};
