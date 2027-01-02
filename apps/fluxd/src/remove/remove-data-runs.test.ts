import { existsSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, test } from 'vitest';

import { dataWorld, type DataWorld } from '../../test/data-world.ts';
import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { serviceLeft } from '../../test/service-left.ts';
import { ignoring, put, triedData } from '../../test/tried-data.ts';
import type { EndedAgents } from './end-agents.ts';
import type { ToRemove } from './to-remove.ts';

// `fluxd remove --with-data` after fluxd itself has ended: as long as something of an agent may still run, or
// files are not as the person was shown them, nothing is deleted, and the same command goes on later.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const leaving = (left: Partial<EndedAgents>): Pick<ToRemove, 'endAgents'> => ({
  endAgents: async (_, endFluxd) => {
    await endFluxd();
    return { ended: 0, running: [], others: [], ...left };
  },
});

const filesOf = ({ made }: DataWorld): string[] =>
  made().filter((name) => name.startsWith('.fluxd') && !name.includes('fluxd.lock'));

const gone = 'fluxd itself has ended, and its service is gone.';
const goesOn = (world: DataWorld, typed: string): string =>
  `To go on, type this. It shows the whole list once more and asks again:\n  ${typed}`;

test.each([
  'process 4711 (node) still runs. To end it: kill 4711',
  'Whether something of it still runs could not be found out.',
])('"%s": nothing of the data goes, and the same again goes on', async (running) => {
  const world = await dataWorld(installer);
  serviceLeft(world);
  const { folder } = await world.worktree();
  put(join(`${world.data}.aside-1`, 'key'), `{"id":"${'b'.repeat(22)}"}`);
  const before = filesOf(world);
  const { said } = await triedData(world, undefined, leaving({ running: [running] }));
  expect(said).toContain(`all of the data is still in ${world.data}. ${gone}`);
  expect(said).toContain(`  ${running}\n`);
  expect(said).toContain(goesOn(world, 'fluxd remove --with-data'));
  expect(filesOf(world)).toEqual(before);
  expect(world.known()).toEqual([world.main, folder]);
  expect(existsSync(world.places.inForce)).toBe(true);
  expect(await triedData(world)).toMatchObject({ code: 0 });
  expect(existsSync(world.data)).toBe(false);
});

test('what runs for another box is in the way only where a box here has lost its key', async () => {
  const world = await dataWorld(installer);
  const aside = `${world.data}.aside-1`;
  put(join(aside, 'members.db'), `SQLite format 3\0${'\0'.repeat(52)}FLXM`);
  const other = 'process 4711 is of an agent of another box, so it was left alone.';
  const others = [other];
  const { said } = await triedData(world, undefined, leaving({ others }));
  expect(said).toContain(`  ${other}\n  It may be of this box all the same`);
  expect(existsSync(aside)).toBe(true);
  put(join(aside, 'key'), `{"id":"${'b'.repeat(22)}"}`);
  expect(await triedData(world, undefined, leaving({ others }))).toMatchObject({ code: 0 });
});

test('the line to go on has the data folder, if only the service knew it', async () => {
  const world = await dataWorld(installer);
  const data = join(world.home, 'my data');
  renameSync(world.data, data);
  serviceLeft(world, { FLUXD_DATA: data });
  const { said } = await triedData(world, undefined, leaving({ running: ['it'] }));
  expect(said).toContain(goesOn(world, `env FLUXD_DATA='${data}' fluxd remove --with-data`));
});

test.each<[string, (folder: string) => void]>([
  [
    'comes',
    (folder) => {
      put(join(folder, 'out/deep/new'));
    },
  ],
  [
    'is changed',
    (folder) => {
      put(join(folder, 'out/one'), 'y');
    },
  ],
  [
    'goes',
    (folder) => {
      rmSync(join(folder, 'out/one'));
    },
  ],
  [
    'comes under a name of its own',
    (folder) => {
      put(join(folder, '.env'));
    },
  ],
])('a file that git ignores and that %s while it asks stops it', async (_, change) => {
  const world = await dataWorld(installer);
  ignoring(world, 'out/', '.env');
  const { folder } = await world.worktree();
  put(join(folder, 'out/one'));
  const { said } = await triedData(world, () => {
    change(folder);
    return true;
  });
  expect(said).toContain(
    `What git ignores is not as it was in:\n  ${folder}\nIf it says this again, a program of yours writes there. End that first.\n`,
  );
  expect(existsSync(join(folder, 'out'))).toBe(true);
  const { code, screen } = await triedData(world);
  expect(screen).toContain(`the worktree ${folder}, with what git ignores in it: `);
  expect(code).toBe(0);
  expect(existsSync(folder)).toBe(false);
});

test('one that comes while others already go keeps its worktree', async () => {
  const world = await dataWorld(installer);
  ignoring(world, 'out/');
  await Promise.all(['a', 'b', 'c', 'd', 'e'].map((letter) => world.worktree(letter)));
  const { folder } = await world.worktree('f');
  put(join(folder, 'out/one'));
  const { code, screen } = await triedData(world, () => {
    world.given.before(
      `case "$*" in *"worktree remove"*) echo x > '${join(folder, 'out/new')}';; esac`,
    );
    return true;
  });
  expect(code).toBe(0);
  expect(screen).toContain(`${folder}: What git ignores in it was changed after you were asked.`);
  expect(existsSync(join(folder, 'out/new'))).toBe(true);
}, 20_000);
