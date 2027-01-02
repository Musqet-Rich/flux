import assert from 'node:assert/strict';
import { test } from 'node:test';

import { emptyFolder } from './test/empty-folder.ts';
import { offeredRelease } from './test/offered-release.ts';
import { program } from './test/program.ts';
import { thrownAwayLinux } from './test/thrown-away-linux.ts';

// The built fluxd has the real launchctl, so what could ask for it is not even started but on a Mac of
// GitHub's. Nothing is started here.

const isRefused = /only on a Mac of GitHub/u;

await test('the built fluxd is not asked for its service', (t) => {
  // fluxd knows none of them, should they ever get through.
  for (const command of ['service nothing', 'remove nothing', ' remove nothing']) {
    assert.throws(() => program.typed(t, {}, command), isRefused);
  }
});

await test('no release is offered that would install a service', async (t) => {
  await assert.rejects(offeredRelease(t, '3.0.0-rc.1', await emptyFolder(t)), isRefused);
});

await test('nor is systemd asked on a machine that somebody uses', () => {
  const env = { GITHUB_ACTIONS: 'true', RUNNER_ENVIRONMENT: 'github-hosted' };
  thrownAwayLinux({ platform: 'linux', env });
  for (const machine of [
    { platform: 'linux', env: {} },
    { platform: 'linux', env: { ...env, RUNNER_ENVIRONMENT: 'self-hosted' } },
    { platform: 'darwin', env },
  ]) {
    assert.throws(() => {
      thrownAwayLinux(machine);
    }, /only on a Linux of GitHub/u);
  }
});
