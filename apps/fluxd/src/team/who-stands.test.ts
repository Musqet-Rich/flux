import { expect, test } from 'vitest';

import { teamWorld } from '../../test/team-world.ts';
import type { LogStore } from '../log/log-store.ts';
import { whoStands } from './who-stands.ts';

// How a session stands is the same, whether each is asked for by itself or all are read at once.

test.each([
  ['a few of many', 1000],
  ['all', 5],
])('of %s: open, settled, deleted, and settled but in need of somebody since', async (_, ofAll) => {
  const { log, add, settle, erase } = await teamWorld();
  const [open, settled, deleted, both, back] = ['a', 'b', 'c', 'd', 'e'].map((name) => add(name));
  const all = [open, settled, deleted, both, back].map(String);
  const [, second, third, fourth, fifth] = all as [string, string, string, string, string];
  for (const one of [second, fourth, fifth]) settle(one);
  for (const one of [third, fourth]) erase(one);
  const body = { run: 'needs_you', why: 'failed', doing: 'none', since: 2000 } as const;
  log.append([{ kind: 'session.state', session: fifth, term: 1, body }]);
  const standOf = whoStands(log, all, ofAll);
  expect(all.map((one) => standOf(one))).toEqual(['open', 'settled', 'deleted', 'deleted', 'open']);
});

// The Director has a Lead with some Builders among thousands of others: to read all of those for each Lead
// takes longer than to ask for its own.
test.each([
  ['a few of many are asked for by themselves', 25, 1000, 75],
  ['most of all are read at once', 25, 40, 3],
])('%s', async (_, count, ofAll, questions) => {
  const { log } = await teamWorld();
  const asked: unknown[] = [];
  const values: LogStore['values'] = (kind, session) => {
    asked.push(session);
    return log.values(kind, session);
  };
  whoStands(
    { values },
    Array.from({ length: count }, (__, at) => `one-${String(at)}`),
    ofAll,
  );
  expect(asked).toHaveLength(questions);
});

test('one that was deleted and brought back is open again', async () => {
  const { log, add, erase } = await teamWorld();
  const one = add('one');
  erase(one);
  log.append([{ kind: 'session.deleted', session: one, body: { deleted: false } }]);
  expect(whoStands(log, [one], 1)(one)).toBe('open');
});
