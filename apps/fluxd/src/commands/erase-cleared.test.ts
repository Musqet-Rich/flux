import { expect, test } from 'vitest';

import { clearWorld } from '../../test/clear-world.ts';
import { rounds } from '../../test/rounds.ts';

const hour = 60 * 60 * 1000;

test('of a session that was cleared twice all three histories are erased', async () => {
  let time = 1000;
  const erased: string[] = [];
  const { box, starts, clear } = await clearWorld(undefined, {
    now: () => time,
    eraseHistory: (id) => {
      erased.push(id);
      return Promise.resolve();
    },
  });
  const { session } = box.open('hello');
  await box.turns(session, 1);
  expect(clear(session)).toBe('done');
  box.send(session, 'more');
  await box.turns(session, 2);
  // The agent has never begun this one.
  expect(clear(session)).toBe('done');
  const last = box.state(session)?.history?.id;
  box.store.append([{ kind: 'session.deleted', session, body: { deleted: true } }]);
  const pass = async (more: number): Promise<void> => {
    time += more;
    box.sessions.look();
    await rounds();
  };
  await pass(hour);
  await pass(7 * 24 * hour);
  expect(erased).toEqual([]);
  await pass(hour);
  expect(erased).toEqual([...starts.map((start) => start.session), last]);
  expect(new Set(erased).size).toBe(3);
  expect(box.store.values('session.created', session)).toEqual([]);
});
