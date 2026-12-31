import { chmodSync, readdirSync, renameSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import type { UpdatableFluxd } from '../../test/updatable-fluxd.ts';
import { updatableFluxd } from '../../test/updatable-fluxd.ts';
import { isPlaced } from './is-placed.ts';
import type { PlacedRelease } from './place-release.ts';
import { placeRelease } from './place-release.ts';

// Whoever can write in the folder of a version, or into a file of it, can change it after it was checked.

const [rc2, rc3] = ['3.0.0-rc.2', '3.0.0-rc.3'] as const;

let fluxd: UpdatableFluxd;
let folder = '';
let old = '';
beforeEach(async () => {
  fluxd = await updatableFluxd();
  fluxd.publish(rc3);
  folder = join(fluxd.versions, rc3);
  old = fluxd.inForce();
});

const placed = async (): Promise<PlacedRelease> => {
  const placing = await placeRelease(await fluxd.order());
  expect.assert(placing.ok);
  return placing.placed;
};
const timesLoaded = (): number => fluxd.github.asked.filter((path) => path.endsWith('.mjs')).length;
const modeOf = (path: string): number => statSync(path).mode & 0o777;
const modes = (): Set<number> =>
  new Set(readdirSync(folder).map((name) => modeOf(join(folder, name))));

test.each([
  ['everybody may write in the folder', '', 0o777],
  ['a group may write in the folder', '', 0o770],
  ['everybody may write into the program', 'fluxd.mjs', 0o666],
  ['a group may write into another file', 'licences.txt', 0o620],
  ['everybody may write into the signature', 'manifest.json.sig', 0o602],
])('a version is made anew if %s', async (_, name, mode) => {
  const { switchTo } = await placed();
  chmodSync(join(folder, name), mode);
  expect(await switchTo()).toMatchObject({ ok: false, why: 'changed' });
  expect(fluxd.inForce()).toBe(old);
  expect(await (await placed()).switchTo()).toEqual({ ok: true });
  expect(timesLoaded()).toBe(2);
  expect(modeOf(folder)).toBe(0o700);
  expect(modes()).toEqual(new Set([0o600]));
});

test('others may read it', async () => {
  await placed();
  chmodSync(folder, 0o755);
  chmodSync(join(folder, 'fluxd.mjs'), 0o644);
  chmodSync(fluxd.versions, 0o755);
  expect(await (await placed()).switchTo()).toEqual({ ok: true });
  expect(timesLoaded()).toBe(1);
});

test.each([
  ['program', (): string => fluxd.installed.program],
  ['versions', (): string => fluxd.versions],
])('does not switch if others may write in `%s` by then', async (_, of) => {
  const { switchTo } = await placed();
  chmodSync(of(), 0o777);
  expect(await switchTo()).toMatchObject({ ok: false, why: 'not_usable' });
  expect(fluxd.inForce()).toBe(old);
});

test('a program folder of another user is not usable', async () => {
  const order = await fluxd.order();
  const { uid } = statSync(fluxd.versions);
  const getuid = vi.spyOn(process, 'getuid').mockReturnValue(uid + 1);
  onTestFinished(() => {
    getuid.mockRestore();
  });
  expect(await placeRelease(order)).toMatchObject({ ok: false, why: 'not_usable' });
});

test('a version folder of another user does not count, nor a file of one', async () => {
  const { release, keys = [] } = await fluxd.order();
  await placed();
  expect(isPlaced(folder, release, keys)).toBe(true);
  const { uid } = statSync(folder);
  const getuid = vi.spyOn(process, 'getuid');
  onTestFinished(() => {
    getuid.mockRestore();
  });
  // The folder is looked at first, and then the files.
  getuid.mockReturnValue(uid).mockReturnValueOnce(uid + 1);
  expect(isPlaced(folder, release, keys)).toBe(false);
  getuid.mockReturnValue(uid + 1).mockReturnValueOnce(uid);
  expect(isPlaced(folder, release, keys)).toBe(false);
});

test('a link to a whole version is not one, and is not followed', async () => {
  const { switchTo } = await placed();
  const elsewhere = join(fluxd.installed.home, 'elsewhere');
  renameSync(folder, elsewhere);
  symlinkSync(elsewhere, folder);
  expect(await switchTo()).toMatchObject({ ok: false, why: 'changed' });
  const placing = await placeRelease(await fluxd.order());
  expect(placing).toEqual({
    ok: false,
    why: 'not_usable',
    says: `What is on this box as fluxd ${rc3} is not what was signed, or others can write in it, and it cannot be replaced now. Install fluxd again.`,
  });
  expect(readdirSync(elsewhere)).toHaveLength(5);
  expect(fluxd.inForce()).toBe(old);
});

test('a program folder that is a link is not usable', async () => {
  const order = await fluxd.order();
  const { program } = fluxd.installed;
  renameSync(program, `${program}-2`);
  symlinkSync(`${program}-2`, program);
  expect(await placeRelease(order)).toMatchObject({ ok: false, why: 'not_usable' });
});

test('what the Finder leaves in it does not count', async () => {
  const { switchTo } = await placed();
  writeFileSync(join(folder, '.DS_Store'), '');
  expect(await switchTo()).toEqual({ ok: true });
  expect(fluxd.inForce()).toContain(`current ${rc3} 24.11.0\nbefore ${rc2} `);
});
