import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeAll, expect, test, vi } from 'vitest';

import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { removeWorld } from '../../test/remove-world.ts';
import { serviceLeft } from '../../test/service-left.ts';
import type { ToRemove } from './to-remove.ts';

// Where `fluxd remove` could take too much, or too little, by a hair.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

// So that there is a question.
const atWork = (): Promise<string[]> => Promise.resolve(['"Mend the door"']);

test('a link in place of the folder of the versions is in the way, and is not followed', async () => {
  const world = await removeWorld(installer);
  const { versions } = world.places;
  const elsewhere = join(world.home, 'elsewhere');
  renameSync(versions, elsewhere);
  symlinkSync(elsewhere, versions);
  const before = world.made();
  await expect(world.remove()).rejects.toThrow('was not put there by an installer');
  expect(world.made()).toEqual(before);
});

test('a link in place of a file of a version stays and is named', async () => {
  const world = await removeWorld(installer);
  const file = join(world.places.versions, version, 'licences.txt');
  const elsewhere = join(world.home, 'elsewhere');
  renameSync(file, elsewhere);
  symlinkSync(elsewhere, file);
  const { code, screen } = await world.remove();
  expect(code).toBe(1);
  expect(screen).toContain(`\n  ${file}\n`);
  expect(existsSync(file)).toBe(true);
});

test('a folder that is only nearly called like a leftover stays with what is in it', async () => {
  const world = await removeWorld(installer);
  const mine = join(world.places.versions, '.new-ideas-of-mine');
  mkdirSync(mine);
  writeFileSync(join(mine, 'note'), 'mine');
  const { code, screen } = await world.remove();
  expect(code).toBe(1);
  expect(screen).toContain(`\n  ${mine}\n`);
  expect(readFileSync(join(mine, 'note'), 'utf8')).toBe('mine');
});

test('data in the folder of the versions is in the way through a link further up too', async () => {
  const world = await removeWorld(installer);
  const { program, versions } = world.places;
  const share = dirname(program);
  const data = join(versions, '.new-abcdef');
  renameSync(world.data, data);
  renameSync(share, join(world.home, 'elsewhere'));
  symlinkSync(join(world.home, 'elsewhere'), share);
  const before = world.made();
  await expect(world.remove({ env: { FLUXD_DATA: data } })).rejects.toThrow(
    'is in the folder of the versions, which goes. Nothing was changed.',
  );
  expect(world.made()).toEqual(before);
});

test('data in a folder whose name only begins like that of the versions is not in the way', async () => {
  const world = await removeWorld(installer);
  const data = `${world.places.versions}-mine`;
  renameSync(world.data, data);
  const { code, screen } = await world.remove({ env: { FLUXD_DATA: data } });
  expect(code).toBe(0);
  expect(screen).toContain(`The box is still in ${data},`);
  expect(existsSync(join(data, 'key'))).toBe(true);
});

test('data in the very folder of the program stays, and is not called a stranger', async () => {
  const world = await removeWorld(installer);
  const { program } = world.places;
  for (const name of readdirSync(world.data)) {
    renameSync(join(world.data, name), join(program, name));
  }
  const { code, screen } = await world.remove({ env: { FLUXD_DATA: program } });
  expect(code).toBe(0);
  expect(screen).toContain(`The box is still in ${program},`);
  expect(screen).not.toContain('not from the installer');
  expect(existsSync(join(program, 'key'))).toBe(true);
});

test('what a system puts into a folder goes from those of fluxd only, unsaid', async () => {
  const world = await removeWorld(installer);
  const { program, versions, bin } = world.places;
  for (const folder of [program, versions, bin]) writeFileSync(join(folder, '.DS_Store'), 'x');
  const { code, screen } = await world.remove();
  expect(code).toBe(0);
  expect(screen).not.toContain('.DS_Store');
  expect(existsSync(program)).toBe(false);
  expect(readdirSync(bin)).toEqual(['.DS_Store']);
});

test('what lies beside something that a system put there stays', async () => {
  const world = await removeWorld(installer);
  const { program, versions } = world.places;
  const mine = [join(program, 'notes'), join(versions, 'notes')];
  for (const folder of mine) {
    mkdirSync(folder);
    writeFileSync(join(folder, 'letter'), 'mine');
    writeFileSync(join(folder, '../.DS_Store'), 'x');
  }
  const { code, screen } = await world.remove();
  expect(code).toBe(1);
  expect(screen).not.toContain('.DS_Store');
  for (const folder of mine) {
    expect(screen).toContain(`\n  ${folder}\n`);
    expect(readFileSync(join(folder, 'letter'), 'utf8')).toBe('mine');
  }
});

test('what was cut off while it was written goes, but no folder of that name', async () => {
  const world = await removeWorld(installer);
  const { inForce, list, program } = world.places;
  writeFileSync(`${inForce}.new`, 'x');
  writeFileSync(`${list}.new`, 'x');
  expect(await world.remove()).toMatchObject({ code: 0 });
  expect(existsSync(program)).toBe(false);

  const other = await removeWorld(installer);
  const folder = `${other.places.inForce}.new`;
  mkdirSync(folder);
  const { code, screen } = await other.remove();
  expect(code).toBe(1);
  expect(screen).toContain(`\n  ${folder}\n`);
  expect(existsSync(folder)).toBe(true);
});

test.each<[string, (path: string) => void]>([
  [
    'note',
    (path) => {
      writeFileSync(path, 'boxes to buy');
    },
  ],
  [
    'folder',
    (path) => {
      mkdirSync(path);
    },
  ],
])('a %s of the person that is called `moving` says nothing of a box', async (_, make) => {
  const world = await removeWorld(installer);
  const folder = join(world.home, 'Documents');
  mkdirSync(folder);
  writeFileSync(join(folder, 'letter'), 'mine');
  make(join(folder, 'moving'));
  const { code, screen } = await world.remove({ env: { FLUXD_DATA: folder } });
  expect(code).toBe(0);
  expect(screen).toContain(`There is no box in ${folder}, but the folder is still there.`);
  expect(screen).not.toContain('cut off');
  expect(readdirSync(folder).toSorted()).toEqual(['letter', 'moving']);
});

test('a variable for the repos that is empty is not in the way back', async () => {
  const world = await removeWorld(installer);
  const { screen } = await world.remove({ env: { FLUXD_REPOS: '' } });
  expect(screen).toContain('fluxd is removed.');
  expect(screen).not.toContain('FLUXD_REPOS');
});

test('boxes that were set aside are named where the data folder is gone, with a key or without', async () => {
  const world = await removeWorld(installer);
  const [one, two] = [`${world.data}.aside-1`, `${world.data}.aside-2`];
  renameSync(world.data, one);
  mkdirSync(two);
  // Of this one only the list is left.
  writeFileSync(join(two, 'members.db'), 'x');
  const { screen } = await world.remove();
  expect(screen).toContain(`The data folder ${world.data} is not there now`);
  expect(screen).toContain(`are still there:\n  ${two}\n  ${one}\n`);
});

test('a box that was set aside while the question was open is one of those whose agents end', async () => {
  const world = await removeWorld(installer);
  serviceLeft(world);
  const aside = `${world.data}.aside-1`;
  const id = 'r'.repeat(22);
  const ask = (): Promise<boolean> => {
    mkdirSync(aside);
    writeFileSync(join(aside, 'key'), JSON.stringify({ id }));
    return Promise.resolve(true);
  };
  const endAgents = vi
    .fn<ToRemove['endAgents']>()
    .mockResolvedValue({ ended: 0, running: [], others: [] });
  const { screen } = await world.remove({ ask, atWork, endAgents });
  expect(screen).toContain(`are still there:\n  ${aside}\n`);
  expect(endAgents).toHaveBeenCalledWith(
    expect.toSatisfy((boxes: ReadonlySet<string>) => boxes.has(id)),
    expect.any(Function),
  );
});
