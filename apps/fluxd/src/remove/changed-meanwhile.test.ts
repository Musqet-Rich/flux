import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { type RemoveWorld, removeWorld } from '../../test/remove-world.ts';
import { isAlive } from '../../test/open-app.ts';
import { runsWith } from '../../test/runs-with.ts';
import { serviceLeft } from '../../test/service-left.ts';
import { serviceFile } from '../service/service-file.ts';

// Something becomes another one while the question is open, and then the person says yes.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

// So that there is a question.
const atWork = (): Promise<string[]> => Promise.resolve(['"Mend the door"']);

const askedOf = ({ launchctl }: RemoveWorld): string =>
  readFileSync(join(dirname(launchctl), 'asked'), 'utf8');

test.each<[string, (world: RemoveWorld) => void, string]>([
  [
    'of another fluxd',
    (world) => {
      serviceLeft(world, {}, '/nowhere/fluxd');
    },
    'is of another fluxd by now, unlike when this began. Nothing was removed.',
  ],
  [
    'on another data folder',
    (world) => {
      const data = join(world.home, 'other');
      mkdirSync(data);
      serviceLeft(world, { FLUXD_DATA: data });
    },
    '/other by now, unlike when this began. Nothing was removed.',
  ],
  [
    'gone',
    (world) => {
      serviceLeft(world).end();
      rmSync(serviceFile.pathIn(world.home));
    },
    'this fluxd has no service any more, unlike when this began. Nothing was removed.',
  ],
  [
    'one that nobody can say of whose it is',
    ({ home }) => {
      rmSync(serviceFile.pathIn(home));
    },
    'Nothing was changed.',
  ],
])('the service is %s: nothing is ended or removed', async (_, change, says) => {
  const world = await removeWorld(installer);
  serviceLeft(world);
  let after: string[] = [];
  const ask = (): Promise<boolean> => {
    change(world);
    after = world.made();
    return Promise.resolve(true);
  };
  await expect(world.remove({ ask, atWork })).rejects.toThrow(says);
  expect(after).not.toEqual([]);
  expect(world.made()).toEqual(after);
  expect(existsSync(world.places.inForce)).toBe(true);
  expect(askedOf(world)).not.toContain('bootout');
});

test('one that only started anew meanwhile is still the same', async () => {
  const world = await removeWorld(installer);
  serviceLeft(world);
  const ask = (): Promise<boolean> => {
    serviceLeft(world);
    return Promise.resolve(true);
  };
  expect(await world.remove({ ask, atWork })).toMatchObject({ code: 0 });
  expect(askedOf(world)).toContain('bootout');
});

test('a program that uses the folder only since then is in the way', async () => {
  const world = await removeWorld(installer);
  serviceLeft(world);
  let pid = 0;
  const ask = async (): Promise<boolean> => {
    pid = await runsWith(join(world.places.versions, version, 'fluxd.mjs'));
    return true;
  };
  await expect(world.remove({ ask, atWork })).rejects.toThrow(
    /outside of its service: process \d/u,
  );
  expect(isAlive(pid)).toBe(true);
  expect(existsSync(world.places.inForce)).toBe(true);
  expect(askedOf(world)).not.toContain('bootout');
});

test('after an update meanwhile, the line is that of the version in force by then', async () => {
  const world = await removeWorld(installer);
  serviceLeft(world);
  const { inForce } = world.places;
  const ask = (): Promise<boolean> => {
    writeFileSync(inForce, readFileSync(inForce, 'utf8').replaceAll(version, '3.0.0-rc.2'));
    return Promise.resolve(true);
  };
  const { screen } = await world.remove({ ask, atWork });
  expect(screen).toContain('/download/v3.0.0-rc.2/install.sh');
  expect(screen).not.toContain(`/download/v${version}/`);
});
