import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { TeamWorld } from '../../test/team-world.ts';
import { teamWorld } from '../../test/team-world.ts';

const start = async (): Promise<TeamWorld & Record<'lead' | 'free', string>> => {
  const world = await teamWorld();
  world.direct(world.add('boss'));
  return { ...world, lead: world.add('lead', 'director'), free: world.add('free') };
};
const stands = (
  { log }: TeamWorld,
  session: string,
  run: SessionState['run'],
  turn: string,
): void => {
  const state = { run, doing: 'none', turn: { id: turn, openedBy: 'message' } } as const;
  log.append([{ kind: 'session.state', session, term: 1, body: state }]);
};
const reports = (
  { log }: TeamWorld,
  session: string,
  needs: 'none' | 'manager' | 'operator',
  turn: string | null,
): void => {
  const body = { id: `report-${needs}`, turn, kind: 'question', needs, status: 'Both?' } as const;
  log.append([{ kind: 'report', session, term: 1, body }]);
};

test('a row says whom the last report needs, while the session is in Needs you', async () => {
  const world = await start();
  const { row, lead } = world;
  reports(world, lead, 'manager', 'one');
  reports(world, lead, 'operator', 'one');
  stands(world, lead, 'needs_you', 'one');
  expect(row(lead).reportNeeds).toBe('operator');
  stands(world, lead, 'finished', 'one');
  expect(row(lead)).not.toHaveProperty('reportNeeds');
});

test('a report on an earlier turn says nothing of now, and one on no turn counts', async () => {
  const world = await start();
  const { row, lead } = world;
  reports(world, lead, 'operator', 'one');
  stands(world, lead, 'needs_you', 'two');
  expect(row(lead)).not.toHaveProperty('reportNeeds');
  reports(world, lead, 'manager', null);
  expect(row(lead).reportNeeds).toBe('manager');
});

test('a session that reports to nobody has none', async () => {
  const world = await start();
  reports(world, world.free, 'operator', 'one');
  stands(world, world.free, 'needs_you', 'one');
  expect(world.row(world.free)).not.toHaveProperty('reportNeeds');
});
