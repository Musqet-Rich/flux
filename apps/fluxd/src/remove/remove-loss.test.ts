import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeAll, expect, onTestFinished, test } from 'vitest';

import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { type RemoveWorld, removeWorld } from '../../test/remove-world.ts';
import { toRemoveThere } from '../../test/to-remove-there.ts';
import { serviceLeft } from '../../test/service-left.ts';
import { serviceCommand } from '../service/service-command.ts';
import { serviceFile } from '../service/service-file.ts';

// What a person would miss if `fluxd remove` took it, or did not say a word about it.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const askedOf = ({ launchctl }: RemoveWorld): string =>
  readFileSync(join(dirname(launchctl), 'asked'), 'utf8');

const moveData = ({ data }: RemoveWorld, to: string): string => {
  mkdirSync(dirname(to), { recursive: true });
  renameSync(data, to);
  return to;
};

test('a file of the service that somebody changed is in the way, and the way on that is named works', async () => {
  const world = await removeWorld(installer);
  const data = moveData(world, join(world.home, 'my data'));
  const repos = join(world.home, 'code');
  serviceLeft(world, { FLUXD_DATA: data, FLUXD_REPOS: repos });
  const file = serviceFile.pathIn(world.home);
  const nice = '<key>Nice</key>\n  <integer>5</integer>\n  <key>RunAtLoad</key>';
  writeFileSync(file, readFileSync(file, 'utf8').replace('<key>RunAtLoad</key>', nice));
  const before = world.made();
  await expect(world.remove()).rejects.toThrow(
    `${file} was changed since fluxd wrote it, and that would be lost. Nothing was changed. Keep a copy if you need it. Then type these, one after the other, of which the first ends fluxd and the turns in it:
  fluxd service remove
  env FLUXD_DATA='${data}' FLUXD_REPOS='${repos}' fluxd remove`,
  );
  expect(world.made()).toEqual(before);
  expect(readFileSync(file, 'utf8')).toContain('<key>Nice</key>');
  expect(askedOf(world)).not.toContain('bootout');

  const { home, launchd, print, program } = toRemoveThere(world, () => {});
  expect.assert(launchd !== undefined);
  const at = { env: {}, home, launchd, print, warn: print };
  expect(await serviceCommand.run('remove', program(), at)).toBe(0);
  expect(existsSync(file)).toBe(false);
  const { code, screen } = await world.remove({ env: { FLUXD_DATA: data, FLUXD_REPOS: repos } });
  expect(code).toBe(0);
  expect(screen).toContain(`  export FLUXD_DATA='${data}'\n  export FLUXD_REPOS='${repos}'\n`);
});

test('where the repos of the service are is in the way back', async () => {
  const world = await removeWorld(installer);
  serviceLeft(world, { FLUXD_REPOS: join(world.home, 'code') });
  // That of the terminal is of another box, as the data is that of the service too.
  const { screen } = await world.remove({ env: { FLUXD_REPOS: '/other' } });
  expect(screen).toContain(`  export FLUXD_REPOS='${join(world.home, 'code')}'\n  curl `);
  expect(screen).not.toContain('/other');
});

test('data in the folder of the versions is in the way, whatever it is called', async () => {
  const world = await removeWorld(installer);
  const data = moveData(world, join(world.places.versions, '.new-abcdef'));
  const env = { FLUXD_DATA: data };
  await expect(world.remove({ env })).rejects.toThrow('keep your data, move that folder');
  expect(existsSync(join(data, 'key'))).toBe(true);
  serviceLeft(world, { ...env, FLUXD_REPOS: '/my code' });
  await expect(world.remove()).rejects.toThrow(
    "type `fluxd service remove`, then move that folder to another place, and then type, with that place: env FLUXD_DATA=<place> FLUXD_REPOS='/my code' fluxd remove",
  );
  expect(existsSync(join(data, 'key'))).toBe(true);
});

test('data elsewhere in the folder of the program stays, and is not called a stranger', async () => {
  const world = await removeWorld(installer);
  const data = moveData(world, join(world.places.program, 'data'));
  const { code, screen } = await world.remove({ env: { FLUXD_DATA: data } });
  expect(code).toBe(0);
  expect(screen).toContain(`The box is still in ${data},`);
  expect(screen).not.toContain('not from the installer');
  expect(existsSync(join(data, 'key'))).toBe(true);
});

test('a data folder that is not there now is named, with the way back', async () => {
  const world = await removeWorld(installer);
  const data = moveData(world, join(world.home, 'disk', 'data'));
  serviceLeft(world, { FLUXD_DATA: data });
  renameSync(dirname(data), join(world.home, 'gone'));
  const { code, screen } = await world.remove();
  expect(code).toBe(0);
  expect(screen).toContain(`The data folder ${data} is not there now, so nothing was done to it.`);
  expect(screen).toContain(`  export FLUXD_DATA='${data}'\n  curl `);
});

test('a folder of the person is not taken for a box, and nothing is put into it', async () => {
  const world = await removeWorld(installer);
  const folder = join(world.home, 'Documents');
  mkdirSync(folder);
  writeFileSync(join(folder, 'letter'), 'mine');
  const { screen } = await world.remove({ env: { FLUXD_DATA: folder } });
  expect(screen).toContain(`There is no box in ${folder}, but the folder is still there.`);
  expect(readdirSync(folder)).toEqual(['letter']);
});

test('worktrees of a box that has lost its key and its list are named, and a box set aside too', async () => {
  const world = await removeWorld(installer);
  const { data } = world;
  mkdirSync(`${data}.aside-1`);
  mkdirSync(`${data}.aside-2`);
  renameSync(join(data, 'key'), join(`${data}.aside-1`, 'key'));
  writeFileSync(join(`${data}.aside-2`, 'letter'), 'mine');
  renameSync(join(data, 'members.db'), join(data, 'letter'));
  mkdirSync(join(data, 'worktrees', 'one'), { recursive: true });
  const { screen } = await world.remove();
  expect(screen).toContain(`There is no box in ${data},`);
  expect(screen).toContain(`The worktrees are in ${join(data, 'worktrees')}.`);
  expect(screen).toContain(`are still there:\n  ${data}.aside-1\n`);
  expect(screen).not.toContain('aside-2');
});

test.each<[string, (world: RemoveWorld) => [closed: string, mode: number]]>([
  [
    'the folder that the data is in',
    (world) => {
      const data = moveData(world, join(world.home, 'closed', 'data'));
      serviceLeft(world, { FLUXD_DATA: data });
      return [dirname(data), 0o300];
    },
  ],
  [
    'a box that was set aside',
    (world) => {
      const aside = `${world.data}.aside-1`;
      mkdirSync(aside);
      serviceLeft(world);
      return [aside, 0];
    },
  ],
])('%s cannot be read: it is named, and nothing is changed', async (_, close) => {
  const world = await removeWorld(installer);
  const [closed, mode] = close(world);
  const before = world.made();
  chmodSync(closed, mode);
  onTestFinished(() => {
    chmodSync(closed, 0o700);
  });
  const removal = world.remove();
  await expect(removal).rejects.toThrow(
    `${closed} could not be read (EACCES). Nothing was changed.`,
  );
  chmodSync(closed, 0o700);
  expect(world.made()).toEqual(before);
  expect(askedOf(world)).not.toContain('bootout');
});

test('what else is in the folder of the program stays and is named', async () => {
  const world = await removeWorld(installer);
  const { program, list } = world.places;
  mkdirSync(join(program, 'keep'));
  for (const name of ['notes.txt', '.lock-mine']) writeFileSync(join(program, name), 'mine');
  const { code, screen } = await world.remove();
  expect(code).toBe(1);
  expect(screen).toContain('Move them away before you install again:');
  for (const name of ['keep', 'notes.txt', '.lock-mine']) {
    expect(screen).toContain(`\n  ${join(program, name)}\n`);
  }
  expect(readdirSync(program).toSorted()).toEqual([
    '.lock-mine',
    'install-list',
    'keep',
    'notes.txt',
  ]);
  expect(screen).not.toContain(list);
});

test('what a way back that was cut off left goes too', async () => {
  const world = await removeWorld(installer);
  writeFileSync(join(world.places.program, 'about-back.new'), 'x');
  const { code } = await world.remove();
  expect(code).toBe(0);
  expect(existsSync(world.places.program)).toBe(false);
});

test('a program that was moved away earlier is named and stays', async () => {
  const world = await removeWorld(installer);
  const away = ['.damaged', '.damaged-2'].map((end) => `${world.places.program}${end}`);
  for (const folder of away) mkdirSync(folder);
  const { code, screen } = await world.remove();
  expect(code).toBe(0);
  expect(screen).toContain(`moved aside earlier and is still there:\n  ${away.join('\n  ')}\n`);
  expect(away.map((folder) => existsSync(folder))).toEqual([true, true]);
});
