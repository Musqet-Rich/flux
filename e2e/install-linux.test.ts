import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readlinkSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { emptyFolder } from './test/empty-folder.ts';
import type { Installed } from './test/install-fluxd.ts';
import { offeredRelease } from './test/offered-release.ts';
import { systemdHere } from './test/systemd-here.ts';

// The line that a person types, as `install-macos.test.ts` has it, with the real systemd.

const { guard, pidOf, succeeds } = systemdHere;

await test('install.sh installs it, and systemd runs it', async (t) => {
  const data = join(await emptyFolder(t), 'data');
  const program = join(homedir(), '.local/share/fluxd');
  const link = join(homedir(), '.local/bin/fluxd');
  const offered = await offeredRelease(t, '3.0.0-rc.1', await emptyFolder(t), guard);
  systemdHere.endAfter(t);
  t.after(() => {
    for (const path of [link, program]) rmSync(path, { recursive: true, force: true });
  });
  const env = { ...process.env, FLUXD_DATA: data };
  const type = async (): Promise<string> => {
    const { code, said } = await offered.type(env);
    assert.equal(code, 0, said);
    return said;
  };
  assert.match(await type(), /fluxd 3\.0\.0-rc\.1 is installed and runs as a service\./u);
  assert.equal(readlinkSync(link), join(program, 'fluxd'));
  const installed: Pick<Installed, 'fluxd'> = {
    fluxd: (...args) => {
      const { status, stdout, stderr } = spawnSync(link, args, { encoding: 'utf8', env });
      return { status, said: `${stdout}${stderr}` };
    },
  };
  const first = await pidOf(installed);
  // It is there already, and the one that runs goes on.
  assert.match(await type(), /is installed already\. Nothing was changed\./u);
  assert.equal(await pidOf(installed), first);
  succeeds(installed, 'service', 'remove');
  assert.ok(existsSync(join(data, 'key')));
});
