import { join } from 'node:path';
import { beforeEach, expect, test } from 'vitest';

import { type UpdatableFluxd, updatableFluxd } from '../../test/updatable-fluxd.ts';
import { placeRelease } from './place-release.ts';
import { wentBack } from './went-back.ts';

let fluxd: UpdatableFluxd;
beforeEach(async () => {
  fluxd = await updatableFluxd();
});

const of = (version: string): string | undefined =>
  wentBack(join(fluxd.versions, version, 'fluxd.mjs'))?.from;

test('only `fluxd update --back` counts, only for that version, and only until the next update', async () => {
  expect([of('3.0.0-rc.1'), of('3.0.0-rc.2')]).toEqual([undefined, undefined]);
  // Somebody put the older one in force in another way.
  fluxd.installed.inForce('current 3.0.0-rc.1 24.11.0', 'highest 3.0.0-rc.2');
  expect(of('3.0.0-rc.1')).toBeUndefined();

  fluxd.installed.inForce('current 3.0.0-rc.2 24.11.0', 'before 3.0.0-rc.1 24.11.0');
  expect((await fluxd.installed.run({}, 'update', '--back')).code).toBe(0);
  expect([of('3.0.0-rc.1'), of('3.0.0-rc.2')]).toEqual(['3.0.0-rc.2', undefined]);

  fluxd.publish('3.0.0-rc.3');
  const placing = await placeRelease(await fluxd.order({ running: '3.0.0-rc.1' }));
  expect.assert(placing.ok);
  expect(of('3.0.0-rc.1')).toBe('3.0.0-rc.2');
  expect(await placing.placed.switchTo()).toEqual({ ok: true });
  expect(fluxd.inForce()).not.toContain('back');
  expect([of('3.0.0-rc.1'), of('3.0.0-rc.3')]).toEqual([undefined, undefined]);
});

test('a build from a checkout never went back', () => {
  expect(wentBack()).toBeUndefined();
});
