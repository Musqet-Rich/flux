// @full-writes
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeAll, expect, onTestFinished, test } from 'vitest';

import { refused } from '../../test/install-refused.ts';
import { bundled } from '../../test/install-script.ts';
import { installWorld, type InstallWorld, version } from '../../test/install-world.ts';
import { looksInstalled } from '../../test/looks-installed.ts';

// A home folder that has a fluxd or some of its folders already.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const local = (world: InstallWorld): string => join(world.home, '.local');

const installed = async (): Promise<InstallWorld> => {
  const world = await installWorld(installer);
  await world.type();
  world.github.asked.length = 0;
  return world;
};

test('installed already: it says so, and changes and loads nothing', async () => {
  const world = await installed();
  const again = await world.type();
  expect(again.code).toBe(0);
  expect(again.out).toContain(`fluxd ${version} is installed already. Nothing was changed.`);

  world.publish('3.0.0-rc.2');
  expect(await refused(world, { version: '3.0.0-rc.2' })).toContain('To change it: fluxd update');
  expect(world.github.asked).toEqual([]);
});

test('the command for it is gone, or is something else', async () => {
  const world = await installed();
  const { link, starter } = world.places;
  rmSync(link);
  expect(await refused(world)).toContain(`ln -s '${starter}' '${link}'`);
  writeFileSync(link, 'mine');
  expect(await refused(world)).toContain(`${link} is something else`);
  expect(world.github.asked).toEqual([]);
});

test('the home folder written another way is the same one', async () => {
  const world = await installed();
  const other = join(dirname(world.home), 'other');
  symlinkSync(world.home, other);
  const again = await world.type({ env: { HOME: other } });
  expect(again).toMatchObject({ code: 0, error: '' });
  expect(again.out).toContain('is installed already. Nothing was changed.');
});

test('a damaged one: what it says is a way out', async () => {
  const world = await installed();
  const { program, versions, list } = world.places;
  writeFileSync(join(versions, version, 'licences.txt'), 'changed');
  expect(await refused(world)).toContain('Try this first: fluxd update');
  // One without a list is from no installer, so none mends it.
  rmSync(list);
  const says = await refused(world);
  expect(says).toContain(`that is not older:\n  mv '${program}' '${program}.damaged'\n`);
  // There can be some from before.
  mkdirSync(`${program}.damaged`);
  mkdirSync(`${program}.damaged-2`);
  expect(await refused(world)).toContain(`mv '${program}' '${program}.damaged-3'\n`);
  renameSync(program, `${program}.damaged-3`);
  expect((await world.type()).code).toBe(0);
  looksInstalled(world);
});

test('one that cannot be read is not said to be missing', async () => {
  const world = await installed();
  chmodSync(world.places.inForce, 0);
  expect(await refused(world)).toBe(
    'fluxd is installed, but something could not be read or written (EACCES).\n',
  );
});

test.each(['linux', 'darwin'] as const)(
  'on %s a folder on the PATH that may not be looked into is passed over',
  async (platform) => {
    const world = await installWorld(installer);
    const closed = join(dirname(world.home), 'closed');
    mkdirSync(join(closed, 'bin'), { recursive: true });
    chmodSync(closed, 0);
    onTestFinished(() => {
      chmodSync(closed, 0o700);
    });
    const PATH = `${join(closed, 'bin')}:${world.path}:${world.places.bin}`;
    const ran = await world.type({ platform, env: { PATH } });
    expect(ran).toMatchObject({ code: 0, error: '' });
    expect(ran.out).toContain('let in your browser: fluxd pair\n');
    looksInstalled(world);
  },
);

test('folders that were there are not in the list', async () => {
  const world = await installWorld(installer);
  mkdirSync(world.places.bin, { recursive: true, mode: 0o755 });
  await world.type();
  const list = readFileSync(world.places.list, 'utf8');
  expect(list.match(/^folder .*/gmu)).toEqual([
    `folder ${join(local(world), 'share')}`,
    `folder ${world.places.program}`,
  ]);
  expect(readlinkSync(world.places.link)).toBe(world.places.starter);
});

test('a folder that is not on the PATH, and another fluxd that comes first, are told', async () => {
  const world = await installWorld(installer);
  const { link, bin } = world.places;
  const away = await world.type({ env: { PATH: world.path } });
  expect(away.out).toContain(`${bin} is not on your PATH.`);
  expect(away.out).toContain('\n  export PATH="$HOME/.local/bin:$PATH"\n');
  expect(away.out).toContain(`let in your browser: '${link}' pair\n`);

  const other = await installWorld(installer);
  writeFileSync(join(other.path, 'fluxd'), '');
  const { out } = await other.type();
  expect(out).toContain(`which comes first: ${other.path}/fluxd\n`);
  expect(out).toContain(`To start it: '${other.places.link}'\n`);
});
