import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, cp, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

import { built } from './built.ts';
import { emptyFolder } from './test/empty-folder.ts';

// The service with the real launchd, which knows one for each user and not one for each test. So this
// runs on a machine of GitHub's that is thrown away afterwards, and refuses to run on any other. The
// job sends the public relay's name to that machine itself. `pnpm run e2e:service`.
const { env, platform } = process;
assert.ok(
  platform === 'darwin' &&
    env['GITHUB_ACTIONS'] === 'true' &&
    env['RUNNER_ENVIRONMENT'] === 'github-hosted',
  'this changes the services of the user, so it runs only on a Mac of GitHub',
);

const service = `gui/${String(process.getuid?.())}/me.fluxagent.fluxd`;
const file = join(homedir(), 'Library/LaunchAgents/me.fluxagent.fluxd.plist');
const lowest = '24.11.0';

interface Installed {
  readonly program: string;
  readonly data: string;
  readonly output: () => Promise<string>;
  readonly fluxd: (...args: readonly string[]) => { status: number | null; said: string };
}

// As an installer leaves it: two versions, of which the later one is in force.
const install = async (t: TestContext): Promise<Installed> => {
  const folder = await emptyFolder(t);
  const program = join(folder, 'the program');
  const data = join(folder, 'data');
  for (const version of ['3.0.0-rc.1', '3.0.0-rc.2']) {
    // oxlint-disable-next-line no-await-in-loop -- one after the other is as good
    await cp(dirname(built('fluxd')), join(program, 'versions', version), { recursive: true });
  }
  const starter = join(program, 'fluxd');
  await cp(join(dirname(built('fluxd')), 'starter.sh'), starter);
  await chmod(starter, 0o700);
  await writeFile(
    join(program, 'in-force'),
    `current 3.0.0-rc.2 ${lowest}\nbefore 3.0.0-rc.1 ${lowest}\nhighest 3.0.0-rc.2\n`,
  );
  await mkdir(data, { mode: 0o700 });
  t.after(() => {
    spawnSync('/bin/launchctl', ['bootout', service]);
  });
  return {
    program,
    data,
    output: () => readFile(join(data, 'fluxd-output.txt'), 'utf8'),
    fluxd: (...args) => {
      const { status, stdout, stderr } = spawnSync(starter, args, {
        encoding: 'utf8',
        env: { ...env, FLUXD_DATA: data, FLUX_TOKEN: 'not for the service' },
      });
      return { status, said: `${stdout}${stderr}` };
    },
  };
};

const pause = 200;
// Until it is so. launchd waits up to 10 seconds before it starts anything again.
const until = async <T>(
  what: string,
  look: () => T | null | Promise<T | null>,
  looks = 200,
): Promise<T> => {
  const found = await look();
  if (found !== null) return found;
  assert.ok(looks > 0, `it did not come to this: ${what}`);
  await delay(pause);
  return until(what, look, looks - 1);
};

const modeOf = async (path: string): Promise<number> => (await stat(path)).mode % 0o1000;

// Of the fluxd that has started and answers.
const pidOf = ({ fluxd }: Installed, not?: number): Promise<number> =>
  until('fluxd runs as the service', () => {
    if (fluxd('members').status !== 0) return null;
    const found = Number(/runs, as process (\d+)/u.exec(fluxd('service', 'status').said)?.[1]);
    return Number.isNaN(found) || found === not ? null : found;
  });

const succeeds = ({ fluxd }: Installed, ...args: readonly string[]): string => {
  const { status, said } = fluxd(...args);
  assert.equal(status, 0, said);
  return said;
};

// By this line fluxd knows whose service it is. macOS promises nothing about it, so the log shows it.
const namesItsFile = (): void => {
  const said = execFileSync('/bin/launchctl', ['print', service], { encoding: 'utf8' });
  const lines = said.split('\n').filter((line) => line.includes('path = '));
  console.log(`launchctl print says:\n${lines.join('\n')}`);
  assert.ok(lines.includes(`\tpath = ${file}`), 'launchd names the file of the service');
};

const looksRight = async (installed: Installed, pid: number): Promise<void> => {
  const status = succeeds(installed, 'service', 'status');
  assert.match(status, /Version 3\.0\.0-rc\.2 is in force, and 3\.0\.0-rc\.1 can/u);
  assert.equal(await modeOf(file), 0o600);
  assert.equal(await modeOf(join(installed.data, 'fluxd-output.txt')), 0o600);
  assert.match(await installed.output(), /starting fluxd 3\.0\.0-rc\.2\n/u);
  namesItsFile();
  const environment = execFileSync('/bin/ps', ['-E', '-ww', '-o', 'args=', '-p', String(pid)], {
    encoding: 'utf8',
  });
  assert.match(environment, /fluxd\.mjs service run /u);
  // This one is there, so the environment can be seen and what is not in it is not.
  assert.ok(environment.includes(` FLUXD_DATA=${installed.data} `), environment);
  const path = /<key>PATH<\/key>\s*<string>([^<]*)</u.exec(await readFile(file, 'utf8'))?.[1] ?? '';
  assert.ok(path.split(':').includes('/usr/bin'), path);
  assert.ok(
    path.split(':').every((part) => part.startsWith('/')),
    path,
  );
  assert.ok(environment.includes(` PATH=${path} `), environment);
  assert.doesNotMatch(environment, /FLUX_TOKEN/u);
};

// The version in force ends at its first line from now on. Gives the fluxd of the one before.
const goesBack = async (installed: Installed, pid: number): Promise<number> => {
  const broken = join(installed.program, 'versions/3.0.0-rc.2/fluxd.mjs');
  await writeFile(broken, 'throw new TypeError("a broken one");\n');
  process.kill(pid, 'SIGTERM');
  await until('it has failed more than once', async () =>
    (await installed.output()).split('TypeError: a broken one').length > 2 ? true : null,
  );
  const said = succeeds(installed, 'update', '--back');
  assert.match(said, /3\.0\.0-rc\.1 is in force again.*\nThe service goes on with it/u);
  const last = await pidOf(installed);
  assert.match(await installed.output(), /starting fluxd 3\.0\.0-rc\.1\n/u);
  return last;
};

await test('launchd runs it, starts it again, and goes back with it', async (t) => {
  const installed = await install(t);
  assert.equal(installed.fluxd('service', 'status').status, 1);
  succeeds(installed, 'service', 'install');
  const first = await pidOf(installed);
  await looksRight(installed, first);

  process.kill(first, 'SIGKILL');
  const second = await pidOf(installed, first);

  // In place of itself.
  succeeds(installed, 'service', 'install');
  const third = await pidOf(installed, second);

  const last = await goesBack(installed, third);

  succeeds(installed, 'service', 'remove');
  assert.throws(() => process.kill(last, 0), { code: 'ESRCH' });
  assert.notEqual(spawnSync('/bin/launchctl', ['print', service]).status, 0);
  assert.equal(existsSync(file), false);
  assert.ok(existsSync(join(installed.data, 'key')));
});
