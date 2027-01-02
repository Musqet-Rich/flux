import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import { type InstalledFluxd, installedFluxd } from '../../test/installed-fluxd.ts';
import { type StandInSystemd, standInSystemd } from '../../test/stand-in-systemd.ts';
import { typedService, type Typed } from '../../test/typed-service.ts';
import type { ServiceCommand } from './service-command.ts';
import { systemd } from './systemd.ts';
import { unitFile } from './unit-file.ts';

// The same commands as on a Mac, with systemd. systemctl and loginctl are stand-ins in all of these. The real ones are
// tried in e2e/service-linux.test.ts.

const { unit } = unitFile;
let fluxd: InstalledFluxd;
let here: StandInSystemd;
let env: Record<string, string>;
let file = '';
let data = '';
beforeEach(async () => {
  fluxd = await installedFluxd();
  const node = fluxd.node('node', '24.11.0');
  const tools = join(fluxd.home, 'tools');
  for (const name of ['claude', 'git', 'gh']) fluxd.script(join(tools, name), '');
  env = { PATH: `${node}:${tools}` };
  file = unitFile.pathIn(fluxd.home);
  data = join(fluxd.home, '.fluxd');
  here = standInSystemd(join(fluxd.home, '..', 'systemd'), fluxd.home);
});

const typed = (command: ServiceCommand): Promise<Typed> =>
  typedService(fluxd, env, command, systemd(501, here.programs));

const taking = ['--user daemon-reload', `--user enable ${unit}`, `--user start ${unit}`] as const;
const lingering = '--no-ask-password enable-linger 501';

test('installs: a file for this user only, and then systemd is told', async () => {
  env = { ...env, FLUX_TOKEN: 'x', FLUXD_REPOS: '/repos' };
  const { code, screen } = await typed('install');
  expect(code).toBe(0);
  expect(screen).toMatch(
    /^fluxd runs as a service now\. It starts with this computer, also if nobody/u,
  );
  expect(screen).toContain('lingering was turned on for you, which holds for all services');
  expect(screen).toContain(`What it says goes to ${data}/fluxd-output.txt.`);
  expect(screen).toContain(`  claude: ${fluxd.home}/tools/claude\n`);
  expect(screen).not.toMatch(/NOT FOUND|!/u);
  expect(statSync(file).mode % 0o1000).toBe(0o600);
  expect(unitFile.read(readFileSync(file, 'utf8'))).toMatchObject({
    starter: fluxd.starter,
    env: { FLUXD_REPOS: '/repos', PATH: env['PATH'] },
  });
  expect(here.done()).toEqual([...taking, lingering]);
});

test('installs once more in place of itself, and keeps what the service had', async () => {
  const other = join(fluxd.home, 'other');
  env = { ...env, FLUXD_DATA: other };
  await typed('install');
  const before = readFileSync(file, 'utf8');
  delete env['FLUXD_DATA'];
  const { screen } = await typed('install');
  expect(screen).not.toContain('lingering');
  expect(screen).toContain('The service is started again, so the turns that run now end.\n');
  expect(screen).toContain(`! FLUXD_DATA is not set here and stays ${other}`);
  expect(readFileSync(file, 'utf8')).toBe(before);
  expect(here.done().slice(4)).toEqual([`--user stop --no-block ${unit}`, ...taking]);
});

test('where only the administrator may allow it to go on, the line for that is shown', async () => {
  here.put('forbidden');
  const line = 'sudo loginctl enable-linger 501';
  const { code, screen } = await typed('install');
  expect(code).toBe(0);
  expect(screen).toContain('It starts when you log in, and again if it ends.\n');
  expect(screen).toContain(line);
  const status = await typed('status');
  expect(status.code).toBe(0);
  expect(status.screen).toContain(line);
  here.put('lingers');
  expect((await typed('status')).screen).not.toContain('linger');
});

test('a systemd that does not answer in this shell is said, and nothing is changed', async () => {
  here.put('silent');
  for (const command of ['install', 'remove', 'status'] as const) {
    // oxlint-disable-next-line no-await-in-loop -- they share the screen and the variables
    await expect(typed(command)).rejects.toThrow(
      /does not answer for this user \(Failed to connect to bus: No medium found\).*su or sudo/u,
    );
  }
  expect(existsSync(file)).toBe(false);
});

test('says why it does not run if systemd does not take it', async () => {
  here.put('refuses');
  await expect(typed('install')).rejects.toThrow('systemd did not take the service (made up)');
  expect((await typed('status')).screen).toContain(
    'The service is installed, but systemd does not run it. To start it: fluxd service install',
  );
  here.take('refuses');
  here.put('elsewhere');
  await expect(typed('install')).rejects.toThrow(
    `does not look for services of this user in ${dirname(file)}`,
  );
  here.take('elsewhere');
  expect((await typed('install')).code).toBe(0);
});

// One that systemd is about to start again.
const down = (code: number, status: number): string =>
  `ActiveState=activating\nMainPID=0\nExecMainCode=${String(code)}\nExecMainStatus=${String(status)}\nFragmentPath=${file}\n`;

test('status says that it runs, and how it ended if it is down', async () => {
  expect((await typed('status')).screen).toContain('The service is not installed.');
  await typed('install');
  expect((await typed('status')).screen).toContain('The service runs, as process 77.\n');
  here.put('loaded', down(1, 1));
  const ended = await typed('status');
  expect(ended.code).toBe(1);
  expect(ended.screen).toContain(
    'down at the moment, and systemd starts it again within seconds. It ended the last time with 1.',
  );
  here.put('loaded', down(2, 9));
  expect((await typed('status')).screen).toContain('ended the last time with signal 9.');
});

test('one that systemd calls failed does not run, and is installed anew without a stop', async () => {
  await typed('install');
  here.put('loaded', `ActiveState=failed\nMainPID=0\nFragmentPath=${file}\n`);
  const { code, screen } = await typed('status');
  expect(code).toBe(1);
  expect(screen).toContain('The service is installed, but systemd does not run it.');
  const asked = here.done().length;
  expect((await typed('install')).screen).not.toContain('started again, so');
  expect(here.done().slice(asked)).toEqual(taking);
});

test('remove ends it and takes only what is its own', async () => {
  await typed('install');
  const wants = join(dirname(file), 'default.target.wants');
  mkdirSync(wants);
  for (const name of [unit, 'other.service']) symlinkSync(`../${name}`, join(wants, name));
  writeFileSync(join(dirname(file), 'other.service'), 'x');
  const { code, screen } = await typed('remove');
  expect(code).toBe(0);
  expect(screen).toContain('The service is removed');
  // Something else may need it.
  expect(screen).toContain('loginctl disable-linger 501');
  expect(here.done().slice(4)).toEqual([`--user stop --no-block ${unit}`, '--user daemon-reload']);
  expect(existsSync(file)).toBe(false);
  // The link itself, as what it leads to is gone in any case.
  expect(() => lstatSync(join(wants, unit))).toThrow('ENOENT');
  expect(readFileSync(join(wants, 'other.service'), 'utf8')).toBe('x');
  expect(existsSync(fluxd.starter)).toBe(true);
  expect((await typed('remove')).screen).toContain('nothing was removed');
});

test.each(['install', 'remove'] as const)(
  '%s ends no service that is not its own',
  async (command) => {
    const running = `ActiveState=active\nMainPID=77\nFragmentPath=`;
    here.put('loaded', `${running}/elsewhere/${unit}\n`);
    await expect(typed(command)).rejects.toThrow(
      `systemd has a service of this name, but its file is not in this home folder`,
    );
    mkdirSync(dirname(file), { recursive: true });
    here.put('loaded', `${running}${file}\n`);
    writeFileSync(file, 'something else');
    await expect(typed(command)).rejects.toThrow('was not written by fluxd');
    writeFileSync(file, unitFile.write({ starter: '/gone/fluxd', home: fluxd.home, env: {} }));
    await expect(typed(command)).rejects.toThrow(
      `type: systemctl --user stop ${unit}; rm '${file}'`,
    );
    expect(here.done()).toEqual([]);
  },
);

test('a change by hand is not lost, and an agent does not take the service away', async () => {
  await typed('install');
  const asked = here.done();
  const text = readFileSync(file, 'utf8');
  writeFileSync(file, text.replace('RestartSec=3', 'RestartSec=60'));
  await expect(typed('install')).rejects.toThrow('was changed since fluxd wrote it');
  writeFileSync(file, text);
  env = { ...env, FLUXD_SESSION: 'one' };
  await expect(typed('remove')).rejects.toThrow('session of an agent');
  expect(here.done()).toEqual(asked);
});

test('systemctl that cannot be started is said', async () => {
  rmSync(here.programs.systemctl);
  await expect(typed('status')).rejects.toThrow('could not be started');
});
