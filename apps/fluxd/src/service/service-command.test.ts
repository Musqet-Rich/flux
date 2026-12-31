import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import type { InstalledFluxd } from '../../test/installed-fluxd.ts';
import { installedFluxd } from '../../test/installed-fluxd.ts';
import { typedService, type Typed } from '../../test/typed-service.ts';
import { holdFolder } from '../hold-folder.ts';
import { StartError } from '../start-error.ts';
import { serviceCommand, type ServiceCommand } from './service-command.ts';
import { serviceFile } from './service-file.ts';

// launchctl is a stand-in in all of these. The real launchd is tried in e2e/service-macos.test.ts.

let fluxd: InstalledFluxd;
let env: Record<string, string>;
let given = '';
let file = '';
let data = '';
beforeEach(async () => {
  fluxd = await installedFluxd();
  const node = fluxd.node('node', '24.11.0');
  const tools = join(fluxd.home, 'tools');
  for (const name of ['claude', 'git', 'gh']) fluxd.script(join(tools, name), '');
  given = `${node}:${tools}`;
  env = { PATH: given };
  file = serviceFile.pathIn(fluxd.home);
  data = join(fluxd.home, '.fluxd');
});

const service = `gui/501/${serviceFile.label}`;
// What launchctl was asked besides looking.
const done = (): string[] => fluxd.asked().filter((line) => !line.startsWith('print '));

const typed = (command: ServiceCommand): Promise<Typed> => typedService(fluxd, env, command);

test.each([
  [['service', 'install'], 'install'],
  [['service', 'status'], 'status'],
  [['service', 'remove'], 'remove'],
  [['service'], undefined],
  [['service', 'run'], undefined],
  [['service', 'install', 'now'], undefined],
  [['install'], undefined],
])('%j', (args, command) => {
  expect(serviceCommand.read(args)).toBe(command);
});

test('installs: a file for this user only, and then launchd is told', async () => {
  env = { ...env, FLUX_SESSION: '', FLUX_TOKEN: 'x', FLUXD_REPOS: '/repos', OTHER: 'x' };
  const { code, screen } = await typed('install');
  expect(code).toBe(0);
  expect(screen).toContain(`The data folder is ${data}.`);
  expect(screen).toContain(`  claude: ${fluxd.home}/tools/claude\n`);
  expect(screen).not.toMatch(/NOT FOUND|!/u);
  expect(statSync(file).mode % 0o1000).toBe(0o600);
  expect(statSync(data).mode % 0o1000).toBe(0o700);
  expect(serviceFile.read(readFileSync(file, 'utf8'))).toEqual({
    starter: fluxd.starter,
    home: fluxd.home,
    env: { PATH: given, FLUXD_REPOS: '/repos' },
    isChanged: false,
  });
  expect(fluxd.asked()).toEqual([
    `print ${service}`,
    `enable ${service}`,
    `bootstrap gui/501 ${file}`,
  ]);
});

test('installs once more in place of itself, with what is set now', async () => {
  await typed('install');
  env = { ...env, FLUXD_DATA: join(fluxd.home, 'other') };
  const { screen } = await typed('install');
  expect(screen).toMatch(/^The service is started again, so the turns that run now end\.\n/u);
  expect(readFileSync(file, 'utf8')).toContain(`<string>${fluxd.home}/other</string>`);
  expect(fluxd.asked().slice(3)).toEqual([
    `print ${service}`,
    `bootout ${service}`,
    `print ${service}`,
    `enable ${service}`,
    `bootstrap gui/501 ${file}`,
  ]);
});

test('keeps the folders that the service has and this terminal does not set, and says so', async () => {
  const other = join(fluxd.home, 'other');
  env = { PATH: given, FLUXD_DATA: other, FLUXD_REPOS: '/repos' };
  await typed('install');
  const before = readFileSync(file, 'utf8');
  env = { PATH: given, FLUXD_DATA: '' };
  const { screen } = await typed('install');
  expect(readFileSync(file, 'utf8')).toBe(before);
  expect(screen).toContain(
    `! FLUXD_DATA is not set here and stays ${other}, as the service had it.`,
  );
  expect(screen).toContain('! FLUXD_REPOS is not set here and stays /repos');
  expect(existsSync(data)).toBe(false);
  env = { PATH: given, FLUXD_DATA: data };
  await typed('install');
  expect(readFileSync(file, 'utf8')).toContain(`<string>${data}</string>`);
});

test('what is left out of the PATH can be linked to, as it says', async () => {
  mkdirSync(join(fluxd.home, 'code/app/.git'), { recursive: true });
  const tool = fluxd.script(join(fluxd.home, 'code/app/bin/claude'), '');
  rmSync(join(fluxd.home, 'tools/claude'));
  env = { PATH: `${dirname(tool)}:${given}` };
  const { screen } = await typed('install');
  expect(screen).toContain('claude: NOT FOUND');
  expect(screen).toContain('put a link to the program itself into a folder of the PATH');
  symlinkSync(tool, join(fluxd.home, 'tools/claude'));
  expect((await typed('install')).screen).toContain(`claude: ${fluxd.home}/tools/claude\n`);
});

test('says what of the PATH and which variables the service does not get', async () => {
  env = { PATH: `.::${given}`, FLUXD_RELAY: 'http://127.0.0.1:9' };
  rmSync(join(fluxd.home, 'tools/claude'));
  const { screen } = await typed('install');
  expect(screen).toContain('! . of the PATH is left out, as it depends on');
  expect(screen).toContain('! an empty part of the PATH is left out');
  expect(screen).toContain('! the service does not get FLUXD_RELAY, which is set here.');
  expect(screen).toContain('claude: NOT FOUND, so no session with Claude Code can work');
  expect(readFileSync(file, 'utf8')).not.toContain('127.0.0.1');
});

test.each([
  ['in a session of V2', { FLUX_SESSION: 'one' }, 'session of an agent'],
  ['in a session of V3', { FLUXD_SESSION: 'one' }, 'session of an agent'],
  ['with repos that are no whole path', { FLUXD_REPOS: 'repos' }, 'not a whole path'],
  ['without a Node', { PATH: '/none' }, 'no Node that is new enough'],
  ['with a PATH that no such file can hold', { PATH: '/a\n' }, 'cannot be in the file'],
])('%s it changes nothing', async (_, more, sentence) => {
  await typed('install');
  const [before, asked] = [readFileSync(file, 'utf8'), done()];
  env = { ...env, ...more };
  await expect(typed('install')).rejects.toThrow(sentence);
  expect(readFileSync(file, 'utf8')).toBe(before);
  expect(done()).toEqual(asked);
});

test('a fluxd that somebody started at a terminal is named before anything is stopped', async () => {
  mkdirSync(data, { mode: 0o700 });
  const release = holdFolder(data);
  await expect(typed('install')).rejects.toThrow('another fluxd is running');
  expect(existsSync(file)).toBe(false);
  release();
  await typed('install');
  const asked = done();
  // It keeps the service out, which so is down each time somebody looks.
  writeFileSync(join(fluxd.home, 'launchd/loaded'), 'x = {\n\tlast exit code = 1\n}\n');
  const again = holdFolder(data);
  await expect(typed('install')).rejects.toThrow('another fluxd is running');
  expect(done()).toEqual(asked);
  again();
});

test('the service itself has its folder, which keeps no new installation out', async () => {
  await typed('install');
  const release = holdFolder(data);
  expect((await typed('install')).code).toBe(0);
  release();
});

test('tries again if launchd refuses at first, and then says what is left', async () => {
  const refuses = join(fluxd.home, 'launchd/refuses');
  writeFileSync(refuses, '1\n2\n3\n');
  expect((await typed('install')).code).toBe(0);
  writeFileSync(refuses, '1\n'.repeat(6));
  await expect(typed('install')).rejects.toThrow(
    /\(Bootstrap failed: 125\), so fluxd does not run as one now\. Its file is there/u,
  );
  expect(existsSync(file)).toBe(true);
  expect((await typed('status')).screen).toContain('launchd does not run it. To start it: ');
});

test('a build from a checkout is no service', async () => {
  rmSync(join(fluxd.program, 'in-force'));
  await expect(typed('install')).rejects.toThrow(StartError);
  expect(fluxd.asked()).toEqual([]);
});

test('status says how it does', async () => {
  expect(await typed('status')).toEqual({
    code: 1,
    screen: 'The service is not installed. To install it: fluxd service install\n',
  });
  await typed('install');
  const { code, screen } = await typed('status');
  expect(code).toBe(0);
  expect(screen).toContain('The service runs, as process 77.\n');
  expect(screen).toContain('Version 3.0.0-rc.2 is in force, and 3.0.0-rc.1 can be gone back to.\n');
  expect(screen).toContain(`What it says goes to ${data}/fluxd-output.txt.\n`);
  expect(screen).toContain(`  node: ${fluxd.home}/node/node\n`);
  expect(screen).not.toMatch(/GONE|NOT FOUND/u);
});

test('status names all that is gone, by the PATH of the service', async () => {
  await typed('install');
  for (const path of ['node', 'tools/claude', 'tools/gh', '.fluxd', 'programs/fluxd/versions']) {
    rmSync(join(fluxd.home, path), { recursive: true });
  }
  env = { PATH: fluxd.node('of the terminal', '24.11.0') };
  const { code, screen } = await typed('status');
  expect(code).toBe(1);
  expect(screen).toContain('Its files are GONE. Install fluxd again.');
  expect(screen).toContain(`The data folder is ${data}, which is GONE.`);
  for (const name of ['node', 'claude', 'gh']) expect(screen).toContain(`  ${name}: NOT FOUND`);
  expect(screen).toContain(`  git: ${fluxd.home}/tools/git\n`);
  rmSync(fluxd.starter);
  const without = (await typed('status')).screen;
  expect(without).toContain(`${fluxd.starter} is GONE`);
  expect(without).toContain('  node: not looked for, as fluxd has to be installed again');
});

test('status says that it is down, or not started', async () => {
  await typed('install');
  const loaded = join(fluxd.home, 'launchd/loaded');
  writeFileSync(loaded, 'x = {\n\tstate = spawn scheduled\n\tlast exit code = 1\n}\n');
  const down = await typed('status');
  expect(down.code).toBe(1);
  expect(down.screen).toContain('starts it again within seconds. It ended the last time with 1.');
  rmSync(loaded);
  expect((await typed('status')).screen).toContain('launchd does not run it');
});

test('remove ends it and takes only its file', async () => {
  await typed('install');
  expect(await typed('remove')).toMatchObject({ code: 0 });
  expect(existsSync(file)).toBe(false);
  expect([data, fluxd.starter].every((path) => existsSync(path))).toBe(true);
  expect(fluxd.asked().slice(-2)).toEqual([`bootout ${service}`, `print ${service}`]);
  expect((await typed('remove')).screen).toContain('nothing was removed');
});
