import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { wakeWorld } from '../../test/wake-world.ts';
import type { WhichWake } from '../team/which-wake.ts';
import { sessionLog } from './session-log.ts';
import { WakeStep } from './wake-step.ts';

const saying = (text: string): WhichWake => ({
  do: 'wake',
  holds: { text, reports: [text], orders: [], stuck: [] },
});

// There is no order here that something could go along with.
const along = (): undefined => {};

// The one that is due by the answer that was kept, and what it is once its turn starts.
const filled = async (kept: WhichWake, now: WhichWake): Promise<unknown> => {
  const { add, log, now: clock } = await wakeWorld();
  const session = sessionLog({ box: BOX, log, now: clock }, add('its lead', 'director'));
  const wakes = { of: () => kept, now: () => now, along };
  const step = new WakeStep(session, wakes, () => 'its-wake');
  return [step.due()].map((item) => item && step.filled(item));
};

test('it says what holds when its turn starts, and not when it was found due', async () => {
  expect(await filled(saying('before'), saying('by now'))).toMatchObject([
    { item: { id: 'its-wake', message: { text: 'by now' }, reports: [{ id: 'by now' }] } },
  ]);
});

test('it is not given if nothing is left to be said by then', async () => {
  expect(await filled(saying('before'), { do: 'nothing' })).toEqual([undefined]);
});
