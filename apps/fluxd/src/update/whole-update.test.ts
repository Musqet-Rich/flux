// @full-writes
import { utimesSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { wholeUpdate } from '../../test/whole-update.ts';

// From the command of the app to the version that starts next, with nothing by hand but GitHub.

const old = '3.0.0-rc.2';
const next = '3.0.0-rc.3';

test('the box goes on to the newest release, and says so once that runs', async () => {
  const { box, fluxd, here } = await wholeUpdate();
  fluxd.publish(next);
  const end = await box.start(old, here);
  const id = box.update();
  await expect.poll(() => box.said()?.state, { timeout: 4000 }).toBe('restarting');
  await expect.poll(() => box.result(id)?.state).toBe('done');
  expect(box.mark()).toBe(`${next}\n`);
  await end();
  expect((await fluxd.start()).out).toContain(`fluxd ${next}`);
  await box.start(next, here);
  expect(box.said()).toMatchObject({ state: 'updated', version: next });
  expect(box.faults).toEqual([]);
});

test('one that does not start is not put in force, and the box says why', async () => {
  const { box, fluxd, here } = await wholeUpdate();
  fluxd.publish(next, { program: 'throw new Error("no");\n' });
  const before = fluxd.inForce();
  await box.start(old, here);
  const id = box.update();
  await expect.poll(() => box.result(id)?.state, { timeout: 4000 }).toBe('failed');
  expect(box.said()?.why).toContain(`fluxd ${next} does not start on this box.`);
  expect([fluxd.inForce(), box.mark(), box.updates()?.isPaused]).toEqual([
    before,
    undefined,
    false,
  ]);
});

test('not a service: it says that it waits for the next start until that came', async () => {
  const { box, fluxd, here } = await wholeUpdate(false);
  fluxd.publish(next);
  const end = await box.start(old, here);
  box.update();
  await expect.poll(() => box.said()?.state, { timeout: 4000 }).toBe('placed');
  const look = box.update({ look: true });
  await expect.poll(() => box.result(look)?.state).toBe('done');
  expect(box.said()).toMatchObject({ state: 'placed', version: next });
  await end();
  await box.start(next, here);
  expect(box.said()).toMatchObject({ state: 'updated', version: next });
});

test('the operator goes back from it: the box says so, asks nothing, and offers it only as that', async () => {
  const { box, fluxd, here } = await wholeUpdate();
  fluxd.publish(next);
  const end = await box.start(old, here);
  box.update();
  await expect.poll(() => box.said()?.state, { timeout: 4000 }).toBe('restarting');
  await end();
  expect((await fluxd.installed.run({}, 'update', '--back')).code).toBe(0);
  // By the clock of this box, which is not that of the disk.
  utimesSync(join(fluxd.installed.program, 'in-force'), 1_800_000_000, 1_800_000_000);
  await box.start(old, here, here.wentBack());
  expect(box.said()).toMatchObject({ state: 'taken_back', version: next });
  box.update({ look: true });
  await expect.poll(() => box.said()?.state).toBe('found');
  expect(box.said()).toMatchObject({ version: next, takenBack: true });
  expect(box.faults).toEqual([]);
});
