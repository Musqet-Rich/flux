import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { beforeAll, expect, test } from 'vitest';

import { refused } from '../../test/install-refused.ts';
import { bundled } from '../../test/install-script.ts';
import { installWorld, version } from '../../test/install-world.ts';
import { looksInstalled } from '../../test/looks-installed.ts';

// The script as a release has it, typed at a shell of this machine with a made-up home folder.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

test('all of it is there, for this user only, and named in the list', async () => {
  const world = await installWorld(installer);
  const { home, places } = world;
  expect(await world.type()).toEqual({
    code: 0,
    signal: null,
    error: '',
    out: `Loading fluxd ${version} …

fluxd ${version} is installed.
It is no service, as there is no systemd here, so it runs while its window is open.
To start it: fluxd
Then, in a second window, to let in your browser: fluxd pair
`,
  });
  looksInstalled(world);
  expect(readFileSync(places.list, 'utf8')).toBe(
    [
      'fluxd-install-list 1',
      ...places.folders.map((folder) => `folder ${folder}`),
      `file ${places.starter}`,
      `starter ${createHash('sha256').update(world.starter).digest('hex')}`,
      `link ${places.link}`,
      '',
    ].join('\n'),
  );
  // Nothing beside it, such as in a file of a shell or in the data folder.
  expect(readdirSync(home)).toEqual(['.local']);
  expect(world.left()).toEqual([]);
});

const shells = ['/bin/sh', '/bin/bash', '/bin/zsh', '/bin/dash'].filter(
  (shell) => lstatSync(shell, { throwIfNoEntry: false }) !== undefined,
);

test.each(shells)('%s: installs, and goes with the code of the installer', async (shell) => {
  const world = await installWorld(installer);
  expect(await world.type({ shell })).toMatchObject({ code: 0, error: '' });
  looksInstalled(world);
  // Installed already is as good as installed.
  expect((await world.type({ shell })).code).toBe(0);
  expect(await refused(world, { shell, args: ['--other'] })).toContain('Nothing was changed.');
});

test.each(shells)('%s: the installer can read nothing of the pipe', async (shell) => {
  const world = await installWorld(installer);
  // More than a shell reads ahead.
  const ran = await world.type({ shell, after: '#\n'.repeat(500_000), isReading: true });
  expect(ran.code).toBe(0);
  expect(ran.out).toContain('\n0 bytes read\n');
});

test('on a Mac it becomes a service, and nothing that is started can read the script', async () => {
  const world = await installWorld(installer);
  const ran = await world.type({ platform: 'darwin' });
  expect(ran).toMatchObject({ code: 0, error: '' });
  expect(ran.out).toContain(`fluxd ${version} is installed and runs as a service.\n`);
  expect(ran.out).toContain('To let in your browser: fluxd pair\n');
  expect(world.asked()).toEqual(['service install stdin:0']);
  expect(readFileSync(world.places.list, 'utf8')).toContain(
    `\nservice ${world.home}/Library/LaunchAgents/me.fluxagent.fluxd.plist\n`,
  );
});

test('a service that cannot be is said, and the program stays', async () => {
  const world = await installWorld(installer);
  world.refuse();
  const { code, out, error } = await world.type({ platform: 'darwin' });
  expect(code).toBe(1);
  expect(error).toBe('fluxd: made up\n');
  expect(out).toContain('is installed, but it does not run as a service.');
  expect(out).toContain('fluxd service install');
  looksInstalled(world);
});
