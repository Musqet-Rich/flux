// @full-writes
import { copyFileSync, statSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { bundledFluxd } from '../../test/bundled-fluxd.ts';
import { noAgents } from '../../test/fake-program.ts';
import type { InstalledFluxd } from '../../test/installed-fluxd.ts';
import { installedFluxd } from '../../test/installed-fluxd.ts';
import { outputFile } from './output-file.ts';
import { serviceFile } from './service-file.ts';

// fluxd itself, started by the starter as launchd would start it, but without launchd.

const built = await bundledFluxd();

let fluxd: InstalledFluxd;
let env: Record<string, string>;
let file = '';
beforeEach(async () => {
  fluxd = await installedFluxd();
  copyFileSync(built, join(fluxd.program, 'versions/3.0.0-rc.2/fluxd.mjs'));
  const node = join(fluxd.home, 'real');
  fluxd.script(join(node, 'node'), `#!/bin/sh\nexec '${process.execPath}' "$@"\n`);
  const data = join(fluxd.home, 'data');
  file = join(data, outputFile.name);
  env = {
    HOME: fluxd.home,
    PATH: `${node}:${noAgents}:/usr/bin:/bin`,
    FLUXD_DATA: data,
    FLUXD_RELAY: 'http://127.0.0.1:9',
  };
});

const asLaunchd = (): Record<string, string> => ({
  ...env,
  XPC_SERVICE_NAME: serviceFile.label,
});

// It says so once it listens to the signals.
const starts = (): number => fluxd.read(file).split('data folder').length;

const started = async (before = 1): Promise<() => Promise<number | null>> => {
  const child = spawn(fluxd.starter, ['service', 'run'], { env: asLaunchd(), stdio: 'ignore' });
  onTestFinished(() => {
    child.kill('SIGKILL');
  });
  await vi.waitFor(
    () => {
      expect(starts()).toBeGreaterThan(before);
    },
    { timeout: 4000 },
  );
  return async () => {
    child.kill('SIGTERM');
    await once(child, 'exit');
    return child.exitCode;
  };
};

test('a new box begins beside its output, runs, takes commands and ends at the signal', async () => {
  const stop = await started();
  expect(await fluxd.run(env, 'members')).toMatchObject({ code: 0, error: '' });
  // The signal of launchd goes to the one process that it started.
  expect(await stop()).toBe(0);
  expect(fluxd.read(file)).toMatch(/^[-\d: ]+ starting fluxd 3\.0\.0-rc\.2\n/u);
  expect(statSync(file).mode % 0o1000).toBe(0o600);
});

test('its version and its data are reached through the starter, and the output stays', async () => {
  const stop = await started();
  await stop();
  expect((await fluxd.run(env, '--version')).out).toMatch(/^fluxd 3\./u);
  expect((await fluxd.run(env, 'data', 'aside')).out).toContain('Set aside in');
  expect(fluxd.read(file)).toContain('starting fluxd');
  expect((await fluxd.run(env, 'data', 'back')).out).toContain('is back in');
  const again = await started(starts());
  expect(await again()).toBe(0);
});

test('a version that throws at its first line leaves why in the output', async () => {
  const broken = join(fluxd.program, 'versions/3.0.0-rc.2/fluxd.mjs');
  writeFileSync(broken, 'throw new TypeError("a broken one");\n');
  expect(await fluxd.run(asLaunchd(), 'service', 'run')).toEqual({ code: 1, out: '', error: '' });
  expect(fluxd.read(file)).toContain('TypeError: a broken one');
});
