// @full-writes
import { chmodSync } from 'node:fs';
import { beforeEach, expect, onTestFinished, test } from 'vitest';

import { diskSteps } from '../../test/disk-steps.ts';
import type { UpdatableFluxd } from '../../test/updatable-fluxd.ts';
import { updatableFluxd } from '../../test/updatable-fluxd.ts';
import type { PlacedRelease, ToPlace } from './place-release.ts';
import { placeRelease } from './place-release.ts';

const [rc1, rc2, rc3] = ['3.0.0-rc.1', '3.0.0-rc.2', '3.0.0-rc.3'] as const;
const next = `current ${rc3} 24.11.0\nbefore ${rc2} 24.11.0\nhighest ${rc3}\n`;

let fluxd: UpdatableFluxd;
beforeEach(async () => {
  fluxd = await updatableFluxd();
  fluxd.publish(rc3);
});

const placed = async (about?: Partial<ToPlace>): Promise<PlacedRelease> => {
  const placing = await placeRelease(await fluxd.order(about));
  expect.assert(placing.ok);
  return placing.placed;
};

test('if the one that runs is not known there, the one before is what was in force', async () => {
  fluxd.installed.inForce(`current ${rc2} 24.11.0`);
  const { switchTo } = await placed({ running: rc1 });
  expect(await switchTo()).toEqual({ ok: true });
  expect(fluxd.inForce()).toBe(next);
});

test('a second switch to the same version is done already, whoever did the first', async () => {
  fluxd.installed.inForce(`current ${rc2} 24.11.0`);
  const [one, other] = [await placed({ running: rc1 }), await placed({ running: rc1 })];
  expect(await one.switchTo()).toEqual({ ok: true });
  expect(await one.switchTo()).toEqual({ ok: true });
  expect(await other.switchTo()).toEqual({ ok: true });
  expect(fluxd.inForce()).toBe(next);
});

test('what is changed until it has the lock is seen', async () => {
  const order = await fluxd.order();
  // The first file that it opens is the one of the lock.
  const end = diskSteps(['openSync'], () => {
    chmodSync(fluxd.versions, 0o777);
  });
  onTestFinished(end);
  expect(await placeRelease(order)).toMatchObject({ ok: false, why: 'not_usable' });
  end();
  expect(fluxd.names()).toEqual([rc1, rc2]);
});
