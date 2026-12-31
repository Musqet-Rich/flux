import { join } from 'node:path';
import { beforeEach, expect, test, vi } from 'vitest';

import { type InstalledFluxd, installedFluxd } from '../../test/installed-fluxd.ts';
import { type StandInReleases, standInReleases } from '../../test/stand-in-releases.ts';
import type { FoundRelease } from './find-release.ts';
import type { placeRelease } from './place-release.ts';
import { type HereOptions, updateHere } from './update-here.ts';

const running = '3.0.0-rc.2';
const { signal } = new AbortController();
const env = { PATH: '/a/path' };
const place = vi.fn<typeof placeRelease>();

let fluxd: InstalledFluxd;
let releases: StandInReleases;
let elsewhere: Pick<StandInReleases, 'source' | 'keys'>;
beforeEach(async () => {
  [fluxd, releases] = await Promise.all([installedFluxd(), standInReleases()]);
  const { source, keys } = releases;
  elsewhere = { source, keys };
  place.mockReset().mockResolvedValue({ ok: false, why: 'not_stored', says: 'No room.' });
});

const here = (more: Partial<HereOptions> = {}): ReturnType<typeof updateHere> =>
  updateHere({
    env,
    isService: true,
    restart: () => {},
    file: join(fluxd.program, 'versions', running, 'fluxd.mjs'),
    running,
    elsewhere,
    place,
    ...more,
  });
const released = async (): Promise<FoundRelease> => {
  releases.publish('3.0.0-rc.3');
  const { find } = here();
  const finding = await find(signal);
  expect.assert(finding.ok);
  return finding.release;
};

test('it finds the newest one, and has it placed beside the version that runs', async () => {
  const release = await released();
  expect(release.manifest.version).toBe('3.0.0-rc.3');
  expect(await here().place(release, signal)).toMatchObject({ ok: false, says: 'No room.' });
  expect(place.mock.lastCall).toEqual([
    { ...elsewhere, program: fluxd.program, running, env, release, signal },
  ]);
});

test('it does not go below the highest one that this box has had', async () => {
  fluxd.inForce('current 3.0.0-rc.2 24.11.0', 'highest 3.0.0-rc.4');
  releases.publish('3.0.0-rc.3');
  const { find } = here();
  expect(await find(signal)).toEqual({ ok: false, why: 'none' });
});

test('after going back it still offers that version, and knows it for the one', async () => {
  releases.publish('3.0.0-rc.3');
  fluxd.inForce('current 3.0.0-rc.2 24.11.0', 'back 3.0.0-rc.3', 'highest 3.0.0-rc.3');
  const { find, wentBack } = here();
  expect(await find(signal)).toMatchObject({
    ok: true,
    release: { manifest: { version: '3.0.0-rc.3' } },
  });
  expect(wentBack()?.from).toBe('3.0.0-rc.3');
});

test('one that no installer put here says so, and asks for nothing', async () => {
  const release = await released();
  releases.asked.length = 0;
  const { find, place: put } = here({ file: join(fluxd.home, 'dist', 'fluxd.mjs') });
  const says = expect.stringContaining('is not installed as its installer does it');
  expect(await find(signal)).toMatchObject({ why: 'not_for_this_box', says });
  expect(await put(release, signal)).toMatchObject({ why: 'not_usable', says });
  expect([releases.asked, place.mock.calls]).toEqual([[], []]);
});

test('a build from a checkout says that it is one', async () => {
  const file = join(fluxd.home, 'dist', 'fluxd.mjs');
  const { find } = here({ file, running: '0.0.0-dev' });
  const finding = await find(signal);
  expect(finding).toMatchObject({ why: 'not_for_this_box' });
  expect(finding).not.toMatchObject({ says: expect.stringContaining('installer') });
  expect(releases.asked).toEqual([]);
});
