import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import { filesIn } from '../../test/temp-folder.ts';
import { type InstalledFluxd, installedFluxd } from '../../test/installed-fluxd.ts';
import { person } from '../../test/people.ts';
import { aside } from '../aside/aside.ts';
import { openBox } from '../open-box.ts';
import { serviceFile } from '../service/service-file.ts';
import { aboutBack } from './about-back.ts';

// What the version before says of the data ahead of `fluxd update --back`.

let fluxd: InstalledFluxd;
let folder: string;
beforeEach(async () => {
  fluxd = await installedFluxd();
  folder = join(fluxd.home, '.fluxd');
  mkdirSync(folder, { mode: 0o700 });
});

const about = (env: NodeJS.ProcessEnv = {}): Promise<string> =>
  aboutBack({ env, home: fluxd.home, file: join(fluxd.program, 'versions/3.0.0-rc.1/fluxd.mjs') });

// A box with one phone, which was set aside when the later version made its own.
const update = async (): Promise<string> => {
  const [box, phone] = [await openBox(folder), await person()];
  await box.members.add({ key: phone.pair.publicKey, type: 'app', name: 'Old phone' });
  box.close();
  aside.set(folder);
  for (const [name, text] of [
    ['key', 'later'],
    ['data-format', '2\n'],
  ] as const) {
    writeFileSync(join(folder, name), text);
  }
  return phone.id;
};

test('says nothing if the data is for this version too, or there is none', async () => {
  expect(await about()).toBe('');
  (await openBox(folder)).close();
  expect(await about()).toBe('');
  rmSync(folder, { recursive: true });
  expect(await about()).toBe('');
  expect(await aboutBack({ env: {}, home: fluxd.home })).toBe('');
});

test('names the box that comes back and all its members, and changes nothing', async () => {
  const phone = await update();
  const before = await filesIn(fluxd.home);
  const said = await about();
  expect(said).toContain(`puts back the box that is set aside in ${folder}.aside-1.`);
  expect(said).toContain('none of it is deleted');
  expect(said).toContain('one that was removed since may be in again');
  expect(said).toMatch(/^this box, full box, /mu);
  expect(said).toMatch(new RegExp(`^"Old phone", app, .*\\n {4}id ${phone}$`, 'mu'));
  const left = (await filesIn(fluxd.home)).filter((name) => !name.includes('fluxd.lock'));
  expect(left).toEqual(before.filter((name) => !name.includes('fluxd.lock')));
});

test('says so if the list of members cannot be read', async () => {
  await update();
  writeFileSync(`${folder}.aside-1/members.db`, 'what');
  expect(await about()).toMatch(
    /aside-1\..*\nWho its members are cannot be read now\..*may be in again/u,
  );
});

test('says ahead that it will not start if nothing comes back', async () => {
  await update();
  rmSync(`${folder}.aside-1`, { recursive: true });
  expect(await about()).toMatch(/does NOT start .*fluxd data aside\n$/u);
});

test('says that a move was cut off', async () => {
  await update();
  writeFileSync(join(folder, 'moving'), '{"out":"x.aside-2","format":2}');
  expect(await about()).toContain('was being moved when that was cut off');
});

test('looks where its own service has its data, and not where that of another has', async () => {
  await update();
  const file = serviceFile.pathIn(fluxd.home);
  const elsewhere = { FLUXD_DATA: join(fluxd.home, 'elsewhere') };
  const service = (starter: string, env: Readonly<Record<string, string>>): void => {
    fluxd.script(file, serviceFile.write({ starter, home: fluxd.home, env }));
  };
  service(fluxd.starter, {});
  expect(await about(elsewhere)).toContain('.aside-1');
  service(fluxd.starter, elsewhere);
  expect(await about()).toBe('');
  service('/other/fluxd', elsewhere);
  expect(await about()).toContain('.aside-1');
});
