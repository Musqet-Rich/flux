import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { beforeAll, expect, onTestFinished, test, vi } from 'vitest';

import { bundled } from '../../test/install-script.ts';
import { version } from '../../test/install-world.ts';
import { type RemoveWorld, removeWorld } from '../../test/remove-world.ts';
import { serviceLeft } from '../../test/service-left.ts';
import { holdFolder } from '../hold-folder.ts';
import { serviceFile } from '../service/service-file.ts';
import { programLock } from '../update/program-lock.ts';

// `fluxd remove`. launchctl is a stand-in in all of these.

let installer = '';
beforeAll(async () => {
  installer = await bundled('test/install-entry.ts', version);
});

const noProgram = (): undefined => {};
const changedNothing = 'Nothing was changed.';

test('all that the installation made is gone, and the box is as it was', async () => {
  const world = await removeWorld(installer);
  serviceLeft(world);
  const key = readFileSync(join(world.data, 'key'), 'utf8');
  const { code, screen } = await world.remove();
  expect(code).toBe(0);
  expect(screen).toBe(`fluxd is removed.
The box is still in ${world.data}, with its worktrees and shared files. A new installation goes on with it:
  curl -fsSL --proto '=https' https://github.com/Musqet-Rich/flux/releases/download/v${version}/install.sh | sh -s -- --keep-box
`);
  expect(readFileSync(join(world.data, 'key'), 'utf8')).toBe(key);
  expect(world.made().filter((name) => !name.startsWith('.fluxd'))).toEqual([
    'Library',
    'Library/LaunchAgents',
  ]);
  expect(readFileSync(join(world.launchctl, '../asked'), 'utf8')).toContain('bootout gui/501/');
});

test('folders that were there before stay, and so do those with something in them', async () => {
  const world = await removeWorld(installer);
  writeFileSync(join(world.places.bin, 'mine'), 'x');
  const { code } = await world.remove();
  expect(code).toBe(0);
  expect(world.made().filter((name) => name.startsWith('.local'))).toEqual([
    '.local',
    '.local/bin',
    '.local/bin/mine',
  ]);
});

test('an empty folder that is not in the list is named', async () => {
  const world = await removeWorld(installer);
  const { list, bin } = world.places;
  writeFileSync(list, readFileSync(list, 'utf8').replace(`folder ${bin}\n`, ''));
  const { code, screen } = await world.remove();
  expect(code).toBe(0);
  expect(screen).toContain(`Delete them if you do not need them:\n  ${bin}\n`);
  expect(readdirSync(bin)).toEqual([]);
});

test('what is not from the installer or was changed stays and is named', async () => {
  const world = await removeWorld(installer);
  const { versions, starter, link, program, list } = world.places;
  const its = join(versions, version);
  writeFileSync(join(its, 'mine'), 'x');
  appendFileSync(join(its, 'licences.txt'), 'x');
  writeFileSync(join(versions, 'letter'), 'x');
  mkdirSync(join(versions, '3.0.0-rc.9'));
  appendFileSync(starter, '# mine\n');
  rmSync(link);
  symlinkSync('/nowhere', link);
  const { code, screen } = await world.remove();
  expect(code).toBe(1);
  const kept = [
    join(versions, '3.0.0-rc.9'),
    join(its, 'licences.txt'),
    join(its, 'mine'),
    join(versions, 'letter'),
    starter,
    link,
  ];
  for (const path of kept) expect(screen).toContain(`\n  ${path}\n`);
  // Its list has the hash of the starter, so it is known to be another one.
  expect(screen).not.toContain('does not say');
  expect(readdirSync(its).toSorted()).toEqual(['licences.txt', 'mine']);
  expect(readdirSync(program).toSorted()).toEqual(['fluxd', 'install-list', 'versions']);
  expect(existsSync(list)).toBe(true);
});

test('a link in place of a version is not followed', async () => {
  const world = await removeWorld(installer);
  const its = join(world.places.versions, version);
  const elsewhere = join(world.home, 'elsewhere');
  renameSync(its, elsewhere);
  symlinkSync(elsewhere, its);
  const { code, screen } = await world.remove();
  expect(code).toBe(1);
  expect(screen).toContain(`  ${its}\n`);
  expect(readdirSync(elsewhere)).toContain('fluxd.mjs');
});

test('the starter of a version that is gone by now is known by the list', async () => {
  const world = await removeWorld(installer);
  const { versions, starter } = world.places;
  // Another version has another starter.
  const path = join(versions, version, 'starter.sh');
  writeFileSync(path, 'x');
  const { screen } = await world.remove();
  expect(screen).toContain(`  ${path}\n`);
  expect(existsSync(starter)).toBe(false);
});

const withoutHash = async (): Promise<RemoveWorld> => {
  const world = await removeWorld(installer);
  const { list } = world.places;
  writeFileSync(list, readFileSync(list, 'utf8').replace(/^starter .*\n/mu, ''));
  return world;
};

test('a list without a hash of the starter says nothing against it', async () => {
  // The version that it came with is still there.
  const known = await withoutHash();
  expect(await known.remove()).toMatchObject({ code: 0 });
  expect(existsSync(known.places.starter)).toBe(false);

  const { places, remove } = await withoutHash();
  appendFileSync(places.starter, '# from another version\n');
  const { code, screen } = await remove();
  expect(code).toBe(1);
  expect(screen).toContain(`does not say whether it is as it was:\n  ${places.starter}\n`);
  expect(screen).not.toContain('not from the installer');
  expect(existsSync(places.starter)).toBe(true);
});

test('sessions at work are named, and only a yes ends them', async () => {
  const world = await removeWorld(installer);
  serviceLeft(world);
  const atWork = vi.fn<() => Promise<string[]>>().mockResolvedValue(['"Mend the door"']);
  await expect(world.remove({ atWork })).rejects.toThrow('Only a person at a terminal can say yes');
  const ask = vi.fn<(question: string) => Promise<boolean>>().mockResolvedValue(false);
  expect(await world.remove({ atWork, ask })).toEqual({ code: 1, screen: `${changedNothing}\n` });
  expect(ask.mock.calls).toEqual([
    [
      'These sessions are at work, and their turns end with it:\n  "Mend the door"\nRemove fluxd now? Your data stays.',
    ],
  ]);
  expect(existsSync(serviceFile.pathIn(world.home))).toBe(true);
  ask.mockResolvedValue(true);
  expect((await world.remove({ atWork, ask })).code).toBe(0);
});

test('a fluxd that does not say what is at work is asked about too', async () => {
  const world = await removeWorld(installer);
  serviceLeft(world);
  const atWork = vi.fn<() => Promise<undefined>>().mockImplementation(async () => {});
  await expect(world.remove({ atWork })).rejects.toThrow('could not be found out');
});

test('where the service and this terminal have different folders, it says what to type', async () => {
  const world = await removeWorld(installer);
  const data = join(world.home, 'my data');
  renameSync(world.data, data);
  serviceLeft(world, { FLUXD_DATA: data });
  const other = join(world.home, 'other');
  await expect(world.remove({ env: { FLUXD_DATA: other } })).rejects.toThrow(
    `the service has its data in ${data}, but FLUXD_DATA is ${other} here. ${changedNothing}
For the one of the service, type: env -u FLUXD_DATA fluxd remove
For the other one, type these, one after the other: fluxd service remove; env FLUXD_DATA='${other}' fluxd remove`,
  );
  const { code, screen } = await world.remove();
  expect(code).toBe(0);
  expect(screen).toContain(`  export FLUXD_DATA='${data}'\n`);
});

test('the service of another fluxd stays, and is named', async () => {
  const world = await removeWorld(installer);
  serviceLeft(world, {}, '/nowhere/fluxd');
  const { code, screen } = await world.remove();
  const file = serviceFile.pathIn(world.home);
  expect(code).toBe(0);
  expect(screen).toContain(`The service in ${file} is of another fluxd, so it stays.`);
  expect(existsSync(file)).toBe(true);
  expect(readFileSync(join(world.launchctl, '../asked'), 'utf8')).not.toContain('bootout');
});

test('a service that may be this one, but has no file, is in the way', async () => {
  const world = await removeWorld(installer);
  serviceLeft(world);
  rmSync(serviceFile.pathIn(world.home));
  await expect(world.remove()).rejects.toThrow(/launchctl bootout.*\nNothing was changed/u);
});

test('a fluxd that somebody runs on this data is in the way', async () => {
  const world = await removeWorld(installer);
  onTestFinished(holdFolder(world.data));
  const before = world.made();
  await expect(world.remove()).rejects.toThrow('another fluxd is running');
  expect(world.made()).toEqual(before);
});

test('an update that is under way is in the way', async () => {
  const world = await removeWorld(installer);
  const letGo = programLock(world.places.program);
  expect.assert(letGo !== undefined);
  onTestFinished(letGo);
  await expect(world.remove()).rejects.toThrow('an update or an installation is under way');
});

test('refuses in a session, and what no installer put there', async () => {
  const world = await removeWorld(installer);
  await expect(world.remove({ env: { FLUXD_SESSION: 'x' } })).rejects.toThrow(
    'session of an agent',
  );
  await expect(world.remove({ uid: 0 })).rejects.toThrow('without sudo');
  await expect(world.remove({ program: noProgram })).rejects.toThrow('this one is not installed');
  rmSync(world.places.list);
  await expect(world.remove()).rejects.toThrow('was not put there by an installer');
  expect(existsSync(world.places.inForce)).toBe(true);
});

test('the worktrees are named, with a word that work may be in them that is nowhere else', async () => {
  const world = await removeWorld(installer);
  const worktrees = join(world.data, 'worktrees');
  mkdirSync(join(worktrees, 'one'), { recursive: true });
  writeFileSync(join(worktrees, 'one', 'note'), 'x');
  const { screen } = await world.remove();
  expect(screen).toContain(
    `The worktrees are in ${worktrees}. Work that is nowhere else may be in them.\n`,
  );
  expect(readFileSync(join(worktrees, 'one', 'note'), 'utf8')).toBe('x');
});

test('boxes that were set aside are named, and without a box it says so', async () => {
  const world = await removeWorld(installer);
  const aside = `${world.data}.aside-1`;
  mkdirSync(aside);
  for (const name of ['key', 'members.db', 'data-format']) {
    renameSync(join(world.data, name), join(aside, name));
  }
  const { screen } = await world.remove();
  expect(screen).toContain(`There is no box in ${world.data}, but the folder is still there.`);
  expect(screen).toContain(`are still there:\n  ${aside}\n`);
});
