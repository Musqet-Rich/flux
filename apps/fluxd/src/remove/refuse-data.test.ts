import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, onTestFinished, test, vi } from 'vitest';

import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { onlyTemp } from '../../test/only-temp.ts';
import { type RemoveWorld, removeWorld } from '../../test/remove-world.ts';
import { serviceLeft } from '../../test/service-left.ts';
import { holdFolder } from '../hold-folder.ts';

// Where `fluxd remove --with-data` stops before it asks, and changes nothing.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const askForGood = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
// What it says. Nobody was asked, and nothing is changed.
const refusal = async (
  world: RemoveWorld,
  env: Readonly<Record<string, string>> = {},
): Promise<string> => {
  const before = world.made();
  const said = await world
    .remove({ isWithData: true, askForGood, env })
    .catch((error: unknown) => error);
  expect(askForGood).not.toHaveBeenCalled();
  expect(world.made()).toEqual(before);
  expect.assert(said instanceof Error);
  return said.message;
};

const plain = 'Nothing was changed. To take away only fluxd itself, type: fluxd remove';

test('a folder of the person, also one with what fluxd calls its own in it', async () => {
  const world = await removeWorld(installer);
  const folder = join(world.home, 'Documents');
  mkdirSync(join(folder, 'notes'), { recursive: true });
  writeFileSync(join(folder, 'letter'), 'mine');
  const why = `there is no box of fluxd's in ${folder}, so nothing in it is deleted. ${plain}`;
  expect(await refusal(world, { FLUXD_DATA: folder })).toContain(why);
  // A name alone says nothing.
  writeFileSync(join(folder, 'key'), 'of my door');
  expect(await refusal(world, { FLUXD_DATA: folder })).toContain(why);
});

test('a folder with nothing in it, and one that is not there', async () => {
  const world = await removeWorld(installer);
  const folder = join(world.home, 'x');
  expect(await refusal(world, { FLUXD_DATA: folder })).toContain(
    `the data folder ${folder} is not there`,
  );
  mkdirSync(folder);
  expect(await refusal(world, { FLUXD_DATA: folder })).toContain("there is no box of fluxd's");
});

test('a data folder with the home folder in it', async () => {
  const world = await removeWorld(installer);
  const { home, data } = world;
  writeFileSync(join(home, 'key'), readFileSync(join(data, 'key')));
  expect(
    await refusal(world, {
      FLUXD_DATA: home,
    }),
  ).toContain(`${home} has your home folder or the program of fluxd in it. ${plain}`);
});

test('a data folder with the program in it', async () => {
  const world = await removeWorld(installer);
  const { data, places } = world;
  writeFileSync(join(places.program, 'key'), readFileSync(join(data, 'key')));
  expect(await refusal(world, { FLUXD_DATA: places.program })).toContain(
    'the program of fluxd in it',
  );
});

test('a fluxd that somebody runs on the data, or on a box that was set aside', async () => {
  const world = await removeWorld(installer);
  const aside = `${world.data}.aside-1`;
  mkdirSync(aside);
  writeFileSync(join(aside, 'key'), `{"id":"${'b'.repeat(22)}"}`);
  const letGo = holdFolder(aside);
  expect(await refusal(world)).toContain(`another fluxd is running on ${aside}`);
  letGo();
  onTestFinished(holdFolder(world.data));
  expect(await refusal(world)).toContain('another fluxd is running');
});

test('a service with other data than this terminal, and the words say what was typed', async () => {
  const world = await removeWorld(installer);
  const data = join(world.home, 'my data');
  renameSync(world.data, data);
  serviceLeft(world, { FLUXD_DATA: data });
  const other = join(world.home, 'other');
  expect(await refusal(world, { FLUXD_DATA: other })).toContain(
    'type: env -u FLUXD_DATA fluxd remove --with-data\n',
  );
});

test('data outside the temp folder ends a test before anything is changed', async () => {
  const world = await removeWorld(installer);
  serviceLeft(world, { FLUXD_DATA: '/flux-no-such-folder' });
  expect(await refusal(world)).toContain(`/flux-no-such-folder ${onlyTemp.sorry}`);
  expect(readFileSync(join(world.launchctl, '../asked'), 'utf8')).not.toContain('bootout');
});

test('another box in that folder than when it asked', async () => {
  const world = await removeWorld(installer);
  const swap = (): Promise<boolean> => {
    writeFileSync(join(world.data, 'key'), `{"id":"${'c'.repeat(22)}"}`);
    return Promise.resolve(true);
  };
  await expect(world.remove({ isWithData: true, askForGood: swap })).rejects.toThrow(
    `the boxes in ${world.data} and beside it are others by now`,
  );
  rmSync(join(world.data, 'fluxd.lock'), { force: true });
  expect(readdirSync(world.data).toSorted()).toEqual(['data-format', 'key', 'members.db']);
});
