import { expect, test } from 'vitest';

import { answersOperator } from './answers-operator.ts';
import type { SessionSupervisor } from './supervisor-types.ts';

// ADR 0049: the notifier's read of a turn, from the pool's supervisors, never creating one.

const supervisor = (sources: string[], interrupted = false) =>
  ({ provenance: () => sources, interrupted: () => interrupted }) as unknown as SessionSupervisor;

test("a turn answers the operator when its live sources name them and they didn't interrupt it", () => {
  const pool = new Map([
    ['op', supervisor(['operator'])],
    ['joined', supervisor(['operator', 'wake'])],
    ['stopped', supervisor(['operator'], true)],
    ['wake', supervisor(['wake'])],
  ]);
  const peeked: string[] = [];
  const answering = answersOperator(() => ({
    peek: (session) => {
      peeked.push(session);
      return pool.get(session);
    },
  }));
  const sessions = ['op', 'joined', 'stopped', 'wake', 'none'];
  expect(sessions.map((s) => answering(s))).toEqual([true, true, false, false, false]);
  expect(peeked).toEqual(sessions);
});
