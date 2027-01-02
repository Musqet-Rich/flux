import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync } from 'node:fs';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

import { emptyFolder } from './test/empty-folder.ts';
import { type Installed, installFluxd } from './test/install-fluxd.ts';
import { systemdHere } from './test/systemd-here.ts';

// The service with the real systemd. `test/systemd-here.ts` says where this runs.
const { file, unit, wants, ask, guard, pidOf, succeeds, until } = systemdHere;
const modeOf = async (path: string): Promise<number> => (await stat(path)).mode % 0o1000;
const isThere = (pid: number): boolean => existsSync(`/proc/${String(pid)}`);

// Signs in the path that mean something to systemd.
const oddFolder = async (folder: string): Promise<string> => {
  const odd = join(folder, 'a $HOME of 100%h');
  await mkdir(odd);
  return odd;
};

const looksRight = async (installed: Installed, pid: number): Promise<void> => {
  systemdHere.verified();
  const status = succeeds(installed, 'service', 'status');
  assert.match(status, /Version 3\.0\.0-rc\.2 is in force, and 3\.0\.0-rc\.1 can/u);
  assert.equal(await modeOf(file), 0o600);
  assert.equal(await modeOf(join(installed.data, 'fluxd-output.txt')), 0o600);
  assert.match(await installed.output(), /starting fluxd 3\.0\.0-rc\.2\n/u);
  const environment = (await readFile(`/proc/${String(pid)}/environ`, 'utf8')).split('\0');
  // This one is there, so the environment can be seen and what is not in it is not.
  assert.ok(environment.includes(`FLUXD_DATA=${installed.data}`), 'it has its data folder');
  assert.ok(!environment.some((one) => one.startsWith('FLUX_TOKEN=')), 'and nothing else');
  const path = environment.find((one) => one.startsWith('PATH='))?.slice(5) ?? '';
  assert.ok(path.split(':').includes('/usr/bin'), path);
};

await test('systemd runs it, starts it again, and has it run without a login', async (t) => {
  const folder = await oddFolder(await emptyFolder(t));
  systemdHere.endAfter(t);
  const installed = await installFluxd(t, { folder, env: process.env }, guard);
  assert.equal(installed.fluxd('service', 'status').status, 1);
  const said = succeeds(installed, 'service', 'install');
  assert.match(said, /It starts with this computer, also if nobody logs in/u);
  assert.ok(systemdHere.isLingering(), 'nobody had to be asked for that');
  const first = await pidOf(installed);
  await looksRight(installed, first);

  process.kill(first, 'SIGKILL');
  const second = await pidOf(installed, first);

  // In place of itself.
  assert.match(succeeds(installed, 'service', 'install'), /The service is started again/u);
  const third = await pidOf(installed, second);

  // In good order too, as after an update.
  process.kill(third, 'SIGTERM');
  const fourth = await pidOf(installed, third);

  systemdHere.startAnew();
  const fifth = await pidOf(installed, fourth);

  assert.equal(ask('stop', unit).status, 0);
  const stopped = installed.fluxd('service', 'status');
  assert.equal(stopped.status, 1);
  assert.match(stopped.said, /systemd does not run it\. To start it: fluxd service install/u);
  assert.ok(!isThere(fifth), 'it has ended');
  succeeds(installed, 'service', 'install');
  const last = await pidOf(installed);

  const removed = succeeds(installed, 'service', 'remove');
  assert.match(removed, /The service is removed.*\n.*loginctl disable-linger/u);
  assert.ok(!isThere(last), 'it has ended');
  // The link itself, as what it leads to is gone in any case.
  for (const path of [file, wants]) {
    assert.equal(lstatSync(path, { throwIfNoEntry: false }), undefined, path);
  }
  assert.match(ask('show', unit, '--property=LoadState').said, /^LoadState=not-found$/mu);
  assert.ok(existsSync(join(installed.data, 'key')));
});

await test('the way back has a version that runs well end, and the one before start', async (t) => {
  systemdHere.endAfter(t);
  // As in a shell that is not that of a login.
  const env = { ...process.env, XDG_RUNTIME_DIR: undefined };
  const installed = await installFluxd(t, { folder: await emptyFolder(t), env }, guard);
  succeeds(installed, 'service', 'install');
  const pid = await pidOf(installed);
  assert.doesNotMatch(await installed.output(), /starting fluxd 3\.0\.0-rc\.1\n/u);
  assert.match(
    succeeds(installed, 'update', '--back'),
    /3\.0\.0-rc\.1 is in force again, in place of 3\.0\.0-rc\.2\.\nThe service goes on/u,
  );
  await pidOf(installed, pid);
  assert.ok(!isThere(pid), 'it has ended');
  assert.match(await installed.output(), /rc\.2\n[^]*starting fluxd 3\.0\.0-rc\.1\n/u);
  succeeds(installed, 'service', 'remove');
});

// A command as this version does it, whichever is in force.
const byVersion =
  ({ program, data }: Installed, version: string): Installed['fluxd'] =>
  (...args) => {
    const fluxd = join(program, 'versions', version, 'fluxd.mjs');
    const { status, stdout, stderr } = spawnSync(process.execPath, [fluxd, ...args], {
      encoding: 'utf8',
      env: { ...process.env, FLUXD_DATA: data },
    });
    return { status, said: `${stdout}${stderr}` };
  };

await test('systemd never gives up on one that ends at once, and says how it ended', async (t) => {
  systemdHere.endAfter(t);
  const folder = await oddFolder(await emptyFolder(t));
  const installed = await installFluxd(t, { folder, env: process.env }, guard);
  succeeds(installed, 'service', 'install');
  const pid = await pidOf(installed);
  await installed.updateToBroken('3.0.0-rc.3');
  process.kill(pid, 'SIGTERM');
  // More often than systemd would try by itself.
  await until('it has failed more than five times', async () =>
    (await installed.output()).split('TypeError: a broken one').length > 6 ? true : null,
  );
  // What is in force cannot even say how it does, so the one before is asked.
  const before = { fluxd: byVersion(installed, '3.0.0-rc.2') };
  const down = await until('somebody looks while it is down', () => {
    const { said } = before.fluxd('service', 'status');
    return said.includes('down at the moment') ? said : null;
  });
  assert.match(down, /systemd starts it again within seconds\. It ended the last time with 1\./u);

  // By the starter alone, and the service goes on with it.
  assert.match(
    succeeds(installed, 'update', '--back'),
    /3\.0\.0-rc\.2 is in force again, in place of 3\.0\.0-rc\.3\.\nThe service goes on/u,
  );
  await pidOf(installed);
  assert.match(await installed.output(), /rc\.3\n[^]*starting fluxd 3\.0\.0-rc\.2\n/u);
  const again = installed.fluxd('update', '--back');
  assert.equal(again.status, 1);
  assert.match(again.said, /gone back to from 3\.0\.0-rc\.3 already, so nothing was changed/u);
  succeeds(installed, 'service', 'remove');
});
