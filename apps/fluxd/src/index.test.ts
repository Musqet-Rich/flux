import { spawnSync } from 'node:child_process';
import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

import { tempFolder } from '../test/temp-folder.ts';

const program = fileURLToPath(new URL('index.ts', import.meta.url));

test('prints in one line that others could read the key, and only once', async () => {
  const home = await tempFolder();
  const folder = join(home, 'data');
  const start = (): { status: number | null; stderr: string } =>
    spawnSync(process.execPath, [program], {
      encoding: 'utf8',
      env: { ...process.env, HOME: home, FLUXD_DATA: folder },
    });
  expect(start()).toMatchObject({ status: 0, stderr: '' });
  chmodSync(folder, 0o755);
  chmodSync(join(folder, 'key'), 0o644);
  const { status, stderr } = start();
  expect(status).toBe(0);
  expect(stderr).toMatch(/^fluxd: the key in .* could be read by other users .*\n$/u);
  expect(start()).toMatchObject({ status: 0, stderr: '' });
});
