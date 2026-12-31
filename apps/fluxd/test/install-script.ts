import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll } from 'vitest';

import { bundle } from './bundle.ts';

// The text of a program as a build bundles it, made once for a test file.
export const bundled = (entry: string, version: string, isRaised?: boolean): Promise<string> => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'fluxd-test-')));
  afterAll(() => {
    rmSync(folder, { recursive: true, force: true });
  });
  return bundle(entry, version, folder, isRaised);
};
