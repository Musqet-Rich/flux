import { expect, test } from 'vitest';

import { type WakeWorld, wakeWorld } from '../../test/wake-world.ts';
import type { LogStore } from '../log/log-store.ts';
import type { Known } from './manager-stands.ts';
import { oneLook } from './one-look.ts';
import { wakeOf } from './wake-of.ts';

const kinds = ['session.created', 'session.state', 'session.mark', 'session.deleted'] as const;

const teamOf = async (
  builders: number,
): Promise<WakeWorld & { lead: string; director: string }> => {
  const world = await wakeWorld();
  const director = world.add('director');
  world.direct(director);
  const lead = world.add('lead', 'director');
  const names = Array.from({ length: builders }, (_, at) => `b${'x'.repeat(at)}`);
  world.addAll(names, lead);
  const builder = world.add('one more', lead);
  world.settle(builder);
  world.erase(world.add('gone', lead));
  world.report(world.add('last', lead), 'a-report');
  return { ...world, lead, director };
};

test('it reads as the log does, of all sessions and of one, also when asked again', async () => {
  const { log, lead } = await teamOf(3);
  const look = oneLook(log);
  for (const kind of [...kinds, ...kinds]) {
    expect(look.values(kind)).toEqual(log.values(kind));
    expect(look.values(kind, lead)).toEqual(log.values(kind, lead));
  }
  // What was found is nobody's to change.
  look.values('session.created').length = 0;
  expect(look.values('session.created')).toEqual(log.values('session.created'));
});

// How often all sessions that ever were are read for it.
const readFor = ({ log, patience }: WakeWorld, act: (known: Known) => unknown): number => {
  let count = 0;
  const values: LogStore['values'] = (kind, session) => {
    if (kind === 'session.created' && session === undefined) count += 1;
    return log.values(kind, session);
  };
  act({ log: { ...log, values }, attachments: { path: () => 'a file' }, patience });
  return count;
};

test('what wakes a Director is found with one reading of all sessions', async () => {
  const world = await teamOf(20);
  const { director, state, now } = world;
  state(director);
  expect(readFor(world, (known) => wakeOf.now(known, director, now()))).toBe(1);
  expect(readFor(world, (known) => wakeOf.along(known, director, now()))).toBe(1);
});
