// @full-writes
import { chmodSync, existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, onTestFinished, test } from 'vitest';

import type { DiskStep } from '../../test/disk-steps.ts';
import { diskSteps } from '../../test/disk-steps.ts';
import type { UpdatableFluxd } from '../../test/updatable-fluxd.ts';
import { updatableFluxd } from '../../test/updatable-fluxd.ts';
import { placeRelease } from './place-release.ts';

let fluxd: UpdatableFluxd;
beforeEach(async () => {
  fluxd = await updatableFluxd();
  fluxd.publish('3.0.0-rc.3');
});

// From the step with this number on, the disk says that it is full. Gives what ends that.
const fullFrom = (name: DiskStep, from: number): (() => void) => {
  let taken = 0;
  const end = diskSteps([name], () => {
    taken += 1;
    if (taken >= from) throw Object.assign(new Error('made up'), { code: 'ENOSPC' });
  });
  onTestFinished(end);
  return end;
};

test.each(['mkdtempSync', 'writeFileSync', 'renameSync'] as const)(
  'the disk is full at %s while it is placed',
  async (name) => {
    const order = await fluxd.order();
    const end = fullFrom(name, 1);
    const placing = await placeRelease(order);
    end();
    expect(placing).toEqual({
      ok: false,
      why: 'not_stored',
      says: 'The disk of this box did not take the update (ENOSPC). Nothing was changed.',
    });
    expect(await placeRelease(order)).toMatchObject({ ok: true });
    expect(fluxd.names()).toEqual(['3.0.0-rc.1', '3.0.0-rc.2', '3.0.0-rc.3']);
  },
);

test.each([
  ['writeFileSync', 1],
  ['fsyncSync', 1],
  ['renameSync', 1],
] as const)('the disk is full at %s of the switch', async (name, from) => {
  const placing = await placeRelease(await fluxd.order());
  expect.assert(placing.ok);
  const before = fluxd.inForce();
  const end = fullFrom(name, from);
  const switched = await placing.placed.switchTo();
  end();
  expect(switched).toMatchObject({ ok: false, why: 'not_stored' });
  expect(fluxd.inForce()).toBe(before);
  expect(await placing.placed.switchTo()).toEqual({ ok: true });
});

test('once it is renamed it counts, also if the drive then refuses', async () => {
  const placing = await placeRelease(await fluxd.order());
  expect.assert(placing.ok);
  const end = fullFrom('fsyncSync', 2);
  const switched = await placing.placed.switchTo();
  end();
  expect(switched).toEqual({ ok: true });
  expect(fluxd.installed.read(join(fluxd.installed.program, 'in-force'))).toContain(
    'current 3.0.0-rc.3 ',
  );
});

// Whatever is loaded so far is something else from now on.
const spoil = (): void => {
  const files = readdirSync(fluxd.versions).map((name) => join(fluxd.versions, name, 'fluxd.mjs'));
  const loaded = files.filter((file) => file.includes('.new-') && existsSync(file));
  for (const file of loaded) writeFileSync(file, 'x');
};

test('a disk that gives back something else than was written is found out', async () => {
  const order = await fluxd.order();
  const end = diskSteps(['fsyncSync'], spoil);
  onTestFinished(end);
  const placing = await placeRelease(order);
  end();
  expect(placing).toMatchObject({ ok: false, why: 'not_stored' });
  expect(fluxd.names()).not.toContain('3.0.0-rc.3');
  expect(await placeRelease(order)).toMatchObject({ ok: true });
  expect(fluxd.names()).toEqual(['3.0.0-rc.1', '3.0.0-rc.2', '3.0.0-rc.3']);
});

// Gives the steps of an update as they are taken.
const stepsOf = async (names: readonly DiskStep[]): Promise<DiskStep[]> => {
  const order = await fluxd.order();
  const taken: DiskStep[] = [];
  const end = diskSteps(names, (name) => {
    taken.push(name);
  });
  onTestFinished(end);
  await placeRelease(order);
  end();
  return taken;
};

test('the name of the new folder is on the drive before anything relies on it', async () => {
  expect((await stepsOf(['renameSync', 'fsyncSync'])).slice(-2)).toEqual([
    'renameSync',
    'fsyncSync',
  ]);
});

test('the name of one that was there already is on the drive too', async () => {
  await placeRelease(await fluxd.order());
  // Nothing else is written then: a lock is only a name.
  expect(await stepsOf(['fsyncSync'])).toEqual(['fsyncSync']);
});

test('nothing at all is written in a program folder that others may write in', async () => {
  chmodSync(fluxd.installed.program, 0o775);
  expect(await stepsOf(['openSync', 'writeFileSync', 'mkdtempSync', 'rmSync'])).toEqual([]);
});

test('what cannot be cleared away stops no update, and is cleared the next time', async () => {
  fluxd.installed.script(join(fluxd.versions, '.new-abcdef/a'), '');
  fluxd.installed.script(join(fluxd.versions, '3.0.0-rc.99/a'), '');
  const order = await fluxd.order();
  const end = fullFrom('rmSync', 1);
  const first = await placeRelease(order);
  end();
  expect(first).toMatchObject({ ok: true });
  const placing = await placeRelease(order);
  expect.assert(placing.ok);
  expect(await placing.placed.switchTo()).toEqual({ ok: true });
  expect(fluxd.names()).toEqual(['3.0.0-rc.1', '3.0.0-rc.2', '3.0.0-rc.3']);
});
