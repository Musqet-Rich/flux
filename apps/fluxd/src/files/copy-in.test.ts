// @full-writes
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { sharedFolder } from './shared-folder.ts';

const program = join(import.meta.dirname, '../../test/copy-until-killed.ts');

test('killed in the middle of a copy, the next fluxd clears what there is of it', async () => {
  const folder = await tempFolder();
  const file = join(folder, 'large.bin');
  writeFileSync(file, '');
  truncateSync(file, 64 * 1_048_576);
  const child = spawn(process.execPath, [program, folder, file], { stdio: 'ignore' });
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  const names = (): string[] => readdirSync(join(folder, 'files'));
  await vi.waitFor(
    () => {
      expect(names()).toEqual([expect.stringMatching(/^\.flux-.*\.part$/u)]);
    },
    { timeout: 20_000, interval: 1 },
  );
  child.kill('SIGKILL');
  await once(child, 'exit');
  sharedFolder(folder);
  // Unless it was killed right after it had put one in its place, which is whole then.
  expect(names().filter((name) => name !== 'large.bin')).toEqual([]);
});
