// @full-writes
import { beforeAll, expect, test, vi } from 'vitest';

import type { CheckApp } from '../../../packages/pretend-fluxd/src/checks/check-app.ts';
import type { BenchBox } from '../test/bench-box.ts';
import { boxesBench } from '../test/boxes-bench.ts';
import { bundledFluxd } from '../test/bundled-fluxd.ts';
import { untilBox } from '../test/until-box.ts';

let program = '';
beforeAll(async () => {
  program = await bundledFluxd();
});

const isAwake = ({ awake }: { awake: boolean }): boolean => awake;

const write = async (app: CheckApp, name: string, value: string): Promise<void> => {
  await app.ask('value.set', { kind: 'setting', body: { name, value }, stamp: null });
};
// Until this value is in force at the box of this app.
const untilThere = (app: CheckApp, value: string): Promise<void> =>
  vi.waitFor(
    async () => {
      const [all] = await app.ask('values.list', {});
      expect(all?.entries.join()).toContain(JSON.stringify(value));
    },
    { interval: 50, timeout: 9000 },
  );

test('what an app writes at one box is at the other, live and after one was killed', async () => {
  const { boxes } = await boxesBench([program, program]);
  const [low, high] = boxes as [BenchBox, BenchBox];
  await Promise.all([low.start(), high.start()]);
  const [atLow, atHigh] = await Promise.all([low.app(), high.app()]);
  await untilBox(atLow, high, isAwake);
  await untilBox(atHigh, low, isAwake);
  await write(atLow, `box/${low.id}/name`, 'harbour');
  await untilThere(atHigh, 'harbour');
  // The app at the other box was told of it, without asking.
  expect(JSON.stringify(atHigh.live('entries'))).toContain('harbour');
  await write(atHigh, `box/${high.id}/name`, 'attic');
  await untilThere(atLow, 'attic');

  await high.kill();
  await write(atLow, 'send', 'steer');
  await high.start();
  await untilThere(await high.app(), 'steer');
  expect(low.errors() + high.errors()).toBe('');
}, 45_000);

test('a third box gets from the second what the first wrote before it went away', async () => {
  const { boxes } = await boxesBench([program, program, program]);
  const [first, second, third] = boxes as [BenchBox, BenchBox, BenchBox];
  await Promise.all([first.start(), second.start()]);
  const atFirst = await first.app();
  await untilBox(atFirst, second, isAwake);
  await write(atFirst, `box/${first.id}/name`, 'harbour');
  await untilThere(await second.app(), 'harbour');
  await first.kill();
  await third.start();
  const atThird = await third.app();
  await untilThere(atThird, 'harbour');
  expect(await untilBox(atThird, first, () => true)).not.toMatchObject({ awake: true });
  expect(second.errors() + third.errors()).toBe('');
}, 45_000);
