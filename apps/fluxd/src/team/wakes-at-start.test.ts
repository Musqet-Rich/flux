import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { type WakeWorld, wakeWorld } from '../../test/wake-world.ts';
import { TeamWakes } from './team-wakes.ts';

// What a fluxd that has just started says of a Lead for whom a report waits.

const minute = 60_000;

// None of the messages here has a file.
const path = (): undefined => {};

interface Started extends WakeWorld {
  readonly lead: string;
  readonly starting: TeamWakes;
}

const started = async (state: Partial<SessionState> = {}, box = BOX): Promise<Started> => {
  const world = await wakeWorld();
  const lead = world.add('its lead', 'director');
  const builder = world.add('its builder', lead);
  world.state(lead, state);
  world.state(builder);
  world.report(builder, 'one');
  // Reports that come together are told together, so it is due only a little later.
  world.pass(minute);
  const { log, now, patience } = world;
  const starting = new TeamWakes({ box, log, now, patience, attachments: { path } });
  starting.started();
  return { ...world, lead, starting };
};

test('it waits for its part of the minute, and then it is due', async () => {
  const { lead, starting, pass } = await started();
  expect(starting.of(lead).do).toBe('look');
  expect(starting.due()).toEqual([]);
  pass(minute);
  expect(starting.due()).toEqual([lead]);
});

test('a clock that is put back does not hold it for longer', async () => {
  const { lead, starting, pass } = await started();
  expect(starting.of(lead).do).toBe('look');
  pass(-60 * minute);
  expect(starting.of(lead).do).toBe('wake');
});

test('one that waits for an account is spread when that comes, and not here too', async () => {
  const { lead, starting } = await started({ run: 'waiting_for_account' });
  expect(starting.of(lead).do).toBe('wake');
});

test('one of another box is not for this one to wake', async () => {
  const { lead, starting, pass } = await started({}, 'other-box'.padEnd(22, '_'));
  expect(starting.of(lead).do).toBe('look');
  pass(minute);
  expect(starting.of(lead).do).toBe('wake');
  expect(starting.due()).toEqual([]);
});
