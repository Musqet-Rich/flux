import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';

import { leaveNothing } from './leave-nothing.ts';

// A folder outside this repository, for one test. Gone after it, with all that is in it.
export const emptyFolder = async (t: TestContext): Promise<string> => {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'flux3-build-')));
  leaveNothing.onDisk(folder);
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }));
  return folder;
};
