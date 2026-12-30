import type { Report } from '@flux/protocol';
import { expect, test } from 'vitest';

import { type TeamWorld, teamWorld } from '../../test/team-world.ts';
import { reportsWaiting } from './reports-waiting.ts';

interface World extends TeamWorld {
  // A session writes one, whose text is its id.
  readonly reports: (session: string, ...ids: readonly string[]) => void;
  readonly waiting: (manager: string) => string[];
}

const world = async (): Promise<World> => {
  const team = await teamWorld();
  const { log } = team;
  return {
    ...team,
    reports: (session, ...all) => {
      const bodies = all.map((id): Report => ({ id, kind: 'done', needs: 'none', status: id }));
      log.append(bodies.map((body) => ({ kind: 'report', session, term: 1, body }) as const));
    },
    waiting: (manager) => [...reportsWaiting(log, manager).all()].map(({ body }) => body.id),
  };
};

test('a Lead has those of its Builders, the Director those of the Leads, nobody else any', async () => {
  const { add, direct, reports, waiting } = await world();
  const [boss, alone] = [add('boss'), add('alone')];
  direct(boss);
  const [lead, other] = [add('lead', 'director'), add('other', 'director')];
  const builder = add('builder', lead);
  reports(builder, 'of-the-builder');
  reports(add('of the other', other), 'elsewhere');
  reports(lead, 'of-the-lead');
  // Under a Builder, so nobody hears of it here.
  reports(add('fourth tier', builder), 'too-deep');
  expect(waiting(lead)).toEqual(['of-the-builder']);
  expect(waiting(boss)).toEqual(['of-the-lead']);
  expect([alone, builder, `${lead}-nobody`].map((one) => waiting(one))).toEqual([[], [], []]);
  // A new Director hears of all that it was not given itself.
  direct(alone);
  expect(waiting(alone)).toEqual(['of-the-lead']);
  expect(waiting(boss)).toEqual([]);
});

test('a session that is settled still has something to say, and a deleted one has not', async () => {
  const { log, add, settle, erase, reports, waiting } = await world();
  const lead = add('lead', 'director');
  const [settled, deleted] = [add('settled', lead), add('deleted', lead)];
  reports(settled, 'one');
  reports(deleted, 'two');
  settle(settled);
  erase(deleted);
  expect(waiting(lead)).toEqual(['one']);
  log.append([{ kind: 'session.deleted', session: deleted, body: { deleted: false } }]);
  expect(waiting(lead)).toEqual(['one', 'two']);
});
