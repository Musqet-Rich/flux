import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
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

test('with it goes what the report is and says, on one line, and both go when it goes', async () => {
  const world = await start();
  const { row, lead, log } = world;
  const says = (id: string, status: string): void => {
    const body = { id, turn: 'one', kind: 'done', needs: 'operator', status } as const;
    log.append([{ kind: 'report', session: lead, term: 1, body }]);
  };
  says('first', 'Ready.\n\n  To ship\u202E?');
  stands(world, lead, 'needs_you', 'one');
  expect(row(lead)).toMatchObject({ reportKind: 'done', reportStatus: 'Ready. To ship ?' });
  says('second', 'a'.repeat(200));
  expect(row(lead).reportStatus).toBe('a'.repeat(200));
  says('third', `${'a'.repeat(198)}👍 and more`);
  expect(row(lead).reportStatus).toBe(`${'a'.repeat(198)}…`);
  stands(world, lead, 'working', 'two');
  expect(row(lead)).not.toHaveProperty('reportKind');
  expect(row(lead)).not.toHaveProperty('reportStatus');
});

test('a session that reports to nobody has none', async () => {
  const world = await start();
  reports(world, world.free, 'operator', 'one');
  stands(world, world.free, 'needs_you', 'one');
  expect(world.row(world.free)).not.toHaveProperty('reportNeeds');
  expect(world.row(world.free)).not.toHaveProperty('reportStatus');
});

test('a report that comes by itself brings the row anew, before the state and after it', async () => {
  const { box, append, greeted } = await answersWorld();
  const session = `${box.id}-lead`;
  const body = { agent: 'claude', title: 'Lead', message: { text: 'Go' }, reportsTo: 'director' };
  append({ kind: 'session.created', session, body });
  const app = greeted();
  const needs = (): unknown[] => app.live('session').map(({ reportNeeds }) => reportNeeds);
  const say = (needed: 'manager' | 'operator', turn: string): void => {
    const said = { id: `${needed}-${turn}`, turn, kind: 'blocked', needs: needed } as const;
    append({ kind: 'report', session, term: 1, body: { ...said, status: 'No access.' } });
  };
  const ends = (id: string): void => {
    const state = { run: 'needs_you', doing: 'none', why: 'question' } as const;
    const turn = { id, openedBy: 'message' } as const;
    append({ kind: 'session.state', session, term: 1, body: { ...state, turn } });
  };
  say('operator', 'one');
  ends('one');
  expect(needs()).toEqual([undefined, 'operator']);
  ends('two');
  say('manager', 'two');
  say('operator', 'two');
  expect(needs().slice(2)).toEqual([undefined, 'manager', 'operator']);
});

test('the last reports of a session are the newest, the last one first', async () => {
  const world = await start();
  const { lead, log } = world;
  reports(world, lead, 'none', 'one');
  reports(world, lead, 'manager', 'two');
  reports(world, lead, 'operator', 'three');
  expect(log.lastReports(lead, 2).map(({ turn }) => turn)).toEqual(['three', 'two']);
  expect(log.lastReport(lead)?.turn).toBe('three');
});
