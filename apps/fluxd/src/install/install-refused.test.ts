import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { refused } from '../../test/install-refused.ts';
import { bundled } from '../../test/install-script.ts';
import { installWorld, version } from '../../test/install-world.ts';

// For whom and where nothing is installed.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

test.each([
  [['--set-aside', '--keep-box'], {}, 'This takes --keep-box or --set-aside'],
  [['--version'], {}, 'This takes --keep-box or --set-aside'],
  [[], { env: { FLUXD_SESSION: 'x' } }, 'this is a session of an agent'],
  [[], { env: { FLUX_SESSION: 'x' } }, 'this is a session of an agent'],
  [[], { platform: 'win32' as const }, 'macOS and on Linux only'],
  [[], { uid: 0 }, 'Type the same line without sudo'],
  [[], { env: { HOME: 'here' } }, 'HOME is not a folder'],
  [['--keep-box'], {}, 'There is no box in'],
])('%j with %j is refused', async (args, how, says) => {
  const world = await installWorld(installer);
  expect(await refused(world, { args, ...how })).toContain(says);
  expect(world.github.asked).toEqual([]);
});

test.each(['3.0.0-dev', '3.0.0-dev.0'])(
  'a development build (%s) installs nothing',
  async (one) => {
    const world = await installWorld(installer);
    world.publish('3.0.0-rc.1');
    expect(await refused(world, { version: one })).toContain('is a development build');
  },
);

test('without a Node it says what to do', async () => {
  const world = await installWorld(installer);
  rmSync(join(world.path, 'node'));
  expect(await refused(world)).toContain('fluxd 3.0.0-rc.1 needs Node 24.11.0 or later, and none');
  writeFileSync(
    join(world.path, 'node'),
    '#!/bin/sh\n[ "$1" = -p ] && echo "22.1.0 $0" && exit\n',
    { mode: 0o755 },
  );
  expect(await refused(world)).toContain('Update Node, then try again.');
});
