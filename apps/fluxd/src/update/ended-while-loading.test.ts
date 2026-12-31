// @full-writes
import { readdirSync } from 'node:fs';
import { setImmediate as round } from 'node:timers/promises';
import { expect, test } from 'vitest';

import { rounds } from '../../test/rounds.ts';
import { type WholeUpdate, wholeUpdate } from '../../test/whole-update.ts';

// Loading can take 15 minutes, and somebody may stop fluxd in it, such as to go back.

const [before, old, next] = ['3.0.0-rc.1', '3.0.0-rc.2', '3.0.0-rc.3'] as const;
const file = `/files/v${next}/fluxd.mjs`;

// Until the box waits for a file that comes slowly and never whole.
const loading = async (): Promise<WholeUpdate & { end: () => Promise<void> }> => {
  const world = await wholeUpdate();
  const { box, fluxd, here } = world;
  fluxd.publish(next);
  fluxd.github.answer(file, (answer) => {
    answer.write('c');
  });
  const end = await box.start(old, here);
  box.update();
  await expect.poll(() => fluxd.github.asked, { timeout: 4000 }).toContain(file);
  return { ...world, end };
};
const locks = ({ fluxd }: WholeUpdate): string[] =>
  readdirSync(fluxd.installed.program).filter((name) => name.startsWith('.lock'));

test('fluxd ends at once, and leaves no lock and nothing of the new version', async () => {
  const world = await loading();
  const { box, fluxd, end } = world;
  const inForce = fluxd.inForce();
  expect(locks(world)).toHaveLength(1);
  expect(fluxd.names()).toHaveLength(3);
  const ended = end().then(() => 'ended');
  // Far less than the file may take, which is five minutes.
  await expect(ended).resolves.toBe('ended');
  expect([locks(world), fluxd.names()]).toEqual([[], [before, old]]);
  expect([fluxd.inForce(), box.mark(), box.faults]).toEqual([inForce, undefined, []]);
});

test('the next fluxd does not take it up by itself, and says that it was cut off', async () => {
  const { box, fluxd, here, end } = await loading();
  await end();
  fluxd.github.asked.length = 0;
  await box.start(old, here);
  await rounds();
  await round();
  expect(box.said()).toMatchObject({ state: 'failed', version: next });
  expect(box.said()?.why).toContain('Try again.');
  expect([fluxd.github.asked, box.updates()?.underWay]).toEqual([[], undefined]);
});
