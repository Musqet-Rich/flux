import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import type { InstalledFluxd } from '../../test/installed-fluxd.ts';
import { installedFluxd } from '../../test/installed-fluxd.ts';
import { outputFile } from './output-file.ts';
import { serviceFile } from './service-file.ts';

let fluxd: InstalledFluxd;
beforeEach(async () => {
  fluxd = await installedFluxd();
});

const ofVersion = (version: string): string =>
  join(fluxd.program, 'versions', version, 'fluxd.mjs');

test('runs the version in force with all it was given, on the PATH it was given', async () => {
  const PATH = `.::${fluxd.node('node 24', '24.11.0')}:/usr/bin`;
  const { code, out, error } = await fluxd.run({ PATH }, 'data', 'back', 'a name', '');
  expect({ code, error }).toEqual({ code: 0, error: '' });
  expect(out).toBe(
    `${fluxd.home}/node 24/node ran: ${ofVersion('3.0.0-rc.2')} data back a name \nPATH ${PATH}\n`,
  );
});

test('finds its folder through links, also one that is not a whole path', () => {
  const PATH = fluxd.node('node', '26.0.0');
  mkdirSync(join(fluxd.home, 'bin'));
  symlinkSync('../programs/fluxd/fluxd', join(fluxd.home, 'bin/one'));
  symlinkSync(join(fluxd.home, 'bin/one'), join(fluxd.home, 'bin/fluxd'));
  const out = execFileSync(join(fluxd.home, 'bin/fluxd'), ['x'], {
    encoding: 'utf8',
    env: { HOME: fluxd.home, PATH },
  });
  expect(out).toContain(`ran: ${ofVersion('3.0.0-rc.2')} x\n`);
});

test.each(['24.11.0', '24.11.1', '24.12.0', '100.0.0', '25.0.0-nightly2027'])(
  'Node %s is new enough',
  async (version) => {
    const PATH = fluxd.node('node', version);
    const { code, out } = await fluxd.run({ PATH }, 'service', 'node');
    expect({ code, out }).toEqual({ code: 0, out: `${PATH}/node\n` });
  },
);

test.each(['24.10.9', '23.99.99', '9.11.0', '24', 'what', '24.x.0'])(
  'Node %s is not',
  async (version) => {
    const PATH = fluxd.node('node', version);
    const { code, out } = await fluxd.run({ PATH }, 'service', 'node');
    expect({ code, out }).toEqual({ code: 1, out: '' });
  },
);

test('passes over an older Node, one that does not start and one in the folder one is in', async () => {
  fluxd.node('.', '99.0.0');
  const broken = join(fluxd.home, 'broken');
  fluxd.script(join(broken, 'node'), '#!/bin/sh\nexit 1\n');
  const good = fluxd.node('good', '24.20.0');
  const PATH = ['.', '', broken, fluxd.node('old', '22.0.0'), good].join(':');
  expect(await fluxd.run({ PATH }, 'service', 'node')).toMatchObject({ out: `${good}/node\n` });
});

test.each([
  'homebrew',
  'local',
  '.volta/bin',
  '.local/share/fnm/aliases/default/bin',
  '.local/share/mise/shims',
  '.asdf/shims',
  '.nvm/versions/node/v24.20.0/bin',
])('finds a Node in ~/%s that is not on the PATH', async (place) => {
  const folder = fluxd.node(place, '24.20.0');
  const { out } = await fluxd.run({ PATH: '/none' }, 'service', 'node');
  expect(out).toBe(`${folder}/node\n`);
});

test('after an update of Node it takes the new one, though the PATH names the old', async () => {
  const PATH = fluxd.node('.nvm/versions/node/v24.11.0/bin', '24.11.0');
  expect((await fluxd.run({ PATH })).code).toBe(0);
  rmSync(PATH, { recursive: true });
  const next = fluxd.node('.nvm/versions/node/v26.1.0/bin', '26.1.0');
  expect((await fluxd.run({ PATH })).out).toContain(`${next}/node ran:`);
});

test('says plainly that Node is missing, or too old', async () => {
  const missing = await fluxd.run({ PATH: '/none' }, 'members');
  expect(missing).toMatchObject({ code: 1, out: '' });
  expect(missing.error).toMatch(
    /^fluxd: fluxd 3\.0\.0-rc\.2 needs Node 24\.11\.0 or later, and none/u,
  );
  const PATH = fluxd.node('old', '22.3.0');
  const old = await fluxd.run({ PATH }, 'members');
  expect(old).toMatchObject({ code: 1, out: '' });
  expect(old.error).toContain(`and ${PATH}/node is 22.3.0. Update Node`);
});

test.each([
  ['an empty one', '', 'does not say which version to run'],
  ['a path', 'current ../../elsewhere 24.11.0\n', 'does not say which version to run'],
  ['a dot', 'current . 24.11.0\n', 'does not say which version to run'],
  ['no Node', 'current 3.0.0-rc.2\n', 'does not say which version to run'],
  ['an odd Node', 'current 3.0.0-rc.2 24..1\n', 'does not say which version to run'],
  ['a version that is gone', 'current 3.0.0 24.11.0\n', 'versions/3.0.0/fluxd.mjs is not there'],
])('with %s in `in-force` it says so and runs nothing', async (_, text, sentence) => {
  const PATH = fluxd.node('node', '24.11.0');
  writeFileSync(join(fluxd.program, 'in-force'), text);
  const { code, out, error } = await fluxd.run({ PATH });
  expect({ code, out }).toEqual({ code: 1, out: '' });
  expect(error).toContain(sentence);
});

test('without `in-force` nothing runs, and there is nothing to go back to', async () => {
  rmSync(join(fluxd.program, 'in-force'));
  expect((await fluxd.run({})).error).toContain('does not say which version to run');
  expect((await fluxd.run({}, 'update', '--back')).error).toContain(
    'to go back to, so nothing was changed.\n',
  );
});

test('takes a file whose last line has no end', async () => {
  writeFileSync(join(fluxd.program, 'in-force'), 'current 3.0.0-rc.1 24.11.0');
  const { out } = await fluxd.run({ PATH: fluxd.node('node', '24.11.0') });
  expect(out).toContain(ofVersion('3.0.0-rc.1'));
});

test('starts Node itself and not what a tool put in its place, so signals reach fluxd', async () => {
  const real = join(fluxd.node('real node', '24.11.0'), 'node');
  const PATH = join(fluxd.home, 'shims');
  fluxd.script(
    join(PATH, 'node'),
    `#!/bin/sh\n[ "$1" = -p ] && echo '24.11.0 ${real}' && exit\nexit 9\n`,
  );
  expect((await fluxd.run({ PATH })).out).toContain(`${real} ran: `);
  expect((await fluxd.run({ PATH }, 'service', 'node')).out).toBe(`${PATH}/node\n`);
});

test('the files of the version may be gone, and it still says which Node there is', async () => {
  const PATH = fluxd.node('node', '24.11.0');
  rmSync(ofVersion('3.0.0-rc.2'));
  expect(await fluxd.run({ PATH }, 'service', 'node')).toMatchObject({ code: 0 });
  fluxd.inForce();
  expect(await fluxd.run({ PATH }, 'service', 'node')).toMatchObject({ code: 2 });
});

test('typed by a person, `service run` prints to the terminal and makes no file', async () => {
  const data = join(fluxd.home, '.flux');
  const env = { PATH: fluxd.node('node', '24.11.0'), FLUXD_DATA: data };
  expect((await fluxd.run(env, 'service', 'run')).out).toContain('service run');
  expect(existsSync(data)).toBe(false);
});

// launchd gives each service its name.
const asLaunchd = { XPC_SERVICE_NAME: serviceFile.label };

const modeOf = (path: string): number => statSync(path).mode % 0o1000;

test('as the service it puts all that is said into a file for this user only', async () => {
  const data = join(fluxd.home, 'data');
  const PATH = fluxd.node('node', '24.11.0');
  const env = { ...asLaunchd, PATH, FLUXD_DATA: data };
  expect(await fluxd.run(env, 'service', 'run')).toEqual({ code: 0, out: '', error: '' });
  await fluxd.run({ ...env, PATH: '/none' }, 'service', 'run');
  const file = join(data, outputFile.name);
  expect([modeOf(data), modeOf(file)]).toEqual([0o700, 0o600]);
  const lines = fluxd.read(file).split('\n');
  expect(lines[0]).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d starting fluxd 3\.0\.0-rc\.2$/u);
  expect(lines[1]).toContain('fluxd.mjs service run');
  expect(lines[4]).toMatch(/^fluxd: fluxd 3\.0\.0-rc\.2 needs Node/u);
});

test('without FLUXD_DATA the file is in ~/.fluxd', async () => {
  await fluxd.run({ ...asLaunchd, PATH: '/none' }, 'service', 'run');
  expect(fluxd.read(join(fluxd.home, '.fluxd', outputFile.name))).toContain('needs Node');
});

test('begins a new file once one is full, so a start that fails for ever fills no disk', async () => {
  const data = join(fluxd.home, 'data');
  const [file, before] = [join(data, outputFile.name), join(data, outputFile.beforeName)];
  mkdirSync(data);
  const run = (): Promise<unknown> =>
    fluxd.run({ ...asLaunchd, PATH: '/none', FLUXD_DATA: data }, 'service', 'run');
  writeFileSync(file, 'x'.repeat(outputFile.most), { mode: 0o644 });
  await run();
  expect(modeOf(file)).toBe(0o600);
  expect(statSync(file).size).toBeGreaterThan(outputFile.most);
  await run();
  expect(statSync(before).size).toBeGreaterThan(outputFile.most);
  expect(statSync(file).size).toBeLessThan(1000);
});

test('runs also if the file cannot be opened', async () => {
  const data = join(fluxd.home, 'data');
  mkdirSync(join(data, outputFile.name), { recursive: true });
  const env = { ...asLaunchd, PATH: fluxd.node('node', '24.11.0'), FLUXD_DATA: data };
  expect((await fluxd.run(env, 'service', 'run')).out).toContain('service run');
});

test('looks for a Node for a version that is still to come', async () => {
  const newer = join(fluxd.node('.asdf/shims', '26.1.0'), 'node');
  // Such a tool stands in for Node, and the one that would be run is asked for.
  const real = join(fluxd.node('real', '26.1.0'), 'node');
  fluxd.script(newer, `#!/bin/sh\necho "26.1.0 ${real}"\n`);
  const env = { PATH: fluxd.node('node', '24.11.0') };
  const ask = (...about: string[]): ReturnType<InstalledFluxd['run']> =>
    fluxd.run(env, 'service', 'node', ...about);
  expect((await ask('3.1.0', '26.0.0')).out).toBe(`${real}\n`);
  const none = await ask('3.1.0', '27.0.0');
  expect(none).toMatchObject({ code: 1, out: '' });
  expect(none.error).toContain('fluxd 3.1.0 needs Node 27.0.0 or later');
  expect(await ask('../x', '24.11.0')).toMatchObject({ code: 1, out: '' });
  expect(await ask('3.1.0', '24')).toMatchObject({ code: 1, out: '' });
});
