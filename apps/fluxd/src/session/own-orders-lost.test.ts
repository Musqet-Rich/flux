import { expect, test } from 'vitest';

import { cardWorld } from '../../test/card-world.ts';
import type { TurnEnd } from '../agent/agent.ts';
import { whoStopped } from '../team/who-stopped.ts';

// A Builder whose turn is ended by hand.
const world = async (): Promise<
  Awaited<ReturnType<typeof cardWorld>> & {
    ends: (as: TurnEnd) => void;
    told: () => string[];
    lead: string;
    turn: string;
  }
> => {
  const all = await cardWorld(({ add }) => add('its lead', 'director'));
  const { box, hand, session } = all;
  await all.begin('one');
  return {
    ...all,
    lead: box.store.values('session.created', session)[0]?.body.reportsTo ?? '',
    turn: box.state(session)?.turn?.id ?? '',
    ends: (as) => {
      hand.tell({ kind: 'turn-ended', answered: hand.given.map(({ id }) => id), usage: [], ...as });
    },
    told: () =>
      box.bodies('report', session).map(({ code, status }) => `${String(code)}: ${status}`),
  };
};
const fails: TurnEnd = { how: 'failed', why: 'other', reason: 'x' };

test.each<[string, TurnEnd]>([
  ['finished', { how: 'finished' }],
  ['failed', fails],
])('both stop a turn that %s before that: it is the operator who did', async (_, as) => {
  const { box, session, lead, turn, ends, told } = await world();
  const args = { turn };
  const first = box.command('session.stop', args, { to: session, by: `session:${lead}`, term: 1 });
  const second = box.command('session.stop', args, { to: session });
  expect([first, second].map((id) => box.result(id)?.state)).toEqual(['started', 'refused']);
  ends(as);
  expect(told()).toEqual(['stopped: Stopped by the operator.']);
  expect(whoStopped(box.store, session)).toMatchObject({ did: 'stopped', by: 'operator' });
});

test('it failed while two waited, and both are taken out: that is told once nothing waits', async () => {
  const { box, session, turn, ends, told } = await world();
  const a = box.send(session, 'two');
  const b = box.send(session, 'three');
  const remove = (message: string): void => {
    box.command('queue.remove', { message }, { to: session });
  };
  ends(fails);
  expect(told()).toEqual([]);
  remove(a);
  expect(told()).toEqual([]);
  remove(b);
  expect(told()).toEqual(['failed: Its last turn failed. What went wrong is in its chat.']);
  expect(box.bodies('report', session)[0]?.turn).toBe(turn);
  remove(b);
  expect(told()).toHaveLength(1);
});
