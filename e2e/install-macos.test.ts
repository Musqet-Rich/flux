import assert from 'node:assert/strict';
import { existsSync, readlinkSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { emptyFolder } from './test/empty-folder.ts';
import { offeredRelease } from './test/offered-release.ts';
import {
  endService,
  file,
  type Installed,
  namesItsFile,
  pidOf,
  succeeds,
  typed,
} from './test/service-here.ts';

// The line that a person types, with a release that is signed for this test. It installs into the home
// folder of this machine, as everybody has it.
await test('install.sh installs it, and launchd runs it', async (t) => {
  const folder = await emptyFolder(t);
  const data = join(folder, 'data');
  const program = join(homedir(), '.local/share/fluxd');
  const link = join(homedir(), '.local/bin/fluxd');
  const offered = await offeredRelease(t, '3.0.0-rc.1', await emptyFolder(t));
  endService(t);
  t.after(() => rm(program, { recursive: true, force: true }));
  t.after(() => rm(link, { force: true }));

  const type = async (): Promise<string> => {
    const { code, said } = await offered.type({ ...process.env, FLUXD_DATA: data });
    assert.equal(code, 0, said);
    return said;
  };
  assert.match(await type(), /fluxd 3\.0\.0-rc\.1 is installed and runs as a service\./u);
  assert.equal(readlinkSync(link), join(program, 'fluxd'));
  const installed: Installed = {
    program,
    data,
    output: () => readFile(join(data, 'fluxd-output.txt'), 'utf8'),
    fluxd: typed(link, data),
  };
  const first = await pidOf(installed);
  namesItsFile();
  assert.match(succeeds(installed, '--version'), /^fluxd 3\.0\.0-rc\.1, commit /u);

  // It is there already, and the one that runs goes on.
  assert.match(await type(), /is installed already\. Nothing was changed\./u);
  assert.equal(await pidOf(installed), first);

  process.kill(first, 'SIGKILL');
  await pidOf(installed, first);
  succeeds(installed, 'service', 'remove');
  assert.equal(existsSync(file), false);
  assert.ok(existsSync(join(data, 'key')));

  succeeds(installed, 'service', 'install');
  await pidOf(installed);
  assert.match(succeeds(installed, 'remove'), /^fluxd is removed\.\nThe box is still in /u);
  for (const path of [file, program, link]) assert.equal(existsSync(path), false, path);
  assert.ok(existsSync(join(data, 'key')));
});
