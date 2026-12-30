import { expect, test } from 'vitest';

import { cardWorld } from '../../test/card-world.ts';
import { ended } from '../../test/hand-agent.ts';
import { letKnow } from '../../test/let-know.ts';
import { givenTo, type OrderWorld, orderWorld } from '../../test/order-world.ts';
import type { RunningBox } from '../../test/start-box.ts';

interface World extends OrderWorld {
  readonly order: (to: string, mode?: 'steer' | 'queue') => string;
  // Takes it back as the manager, or as this session. Gives what came of it.
  readonly withdraw: (to: string, command: string, by?: string) => unknown;
}

const cameOf = (box: RunningBox, id: string): unknown => {
  const { state, code, answer } = box.result(id) ?? {};
  return code ?? answer ?? state;
};

const as = (by: string): object => ({ by: `session:${by}`, term: 1 });

const world = async (role: 'director' | 'lead' = 'lead'): Promise<World> => {
  const orders = await orderWorld(role);
  const { box, manager } = orders;
  return {
    ...orders,
    order: (to, mode = 'queue') =>
      box.command('session.send', { message: { text: 'Do this.' }, mode }, { to, ...as(manager) }),
    withdraw: (to, command, by = manager) =>
      cameOf(box, box.command('cancel', { command }, { to, ...as(by) })),
  };
};

const inTime = { inTime: true };
const late = { inTime: false };

test('an order that waits is taken out of the queue, and its agent never gets it', async () => {
  const { box, busy, order, withdraw } = await world();
  const web = await busy('web');
  const [one, two] = [order(web), order(web)];
  expect(withdraw(web, one)).toEqual(inTime);
  expect(box.queue(web).map(({ id }) => id)).toEqual([two]);
  expect(box.bodies('queue', web).at(-1)).toMatchObject({ id: one, status: 'removed' });
  // Again, it is as before, and nothing more is written.
  const count = box.bodies('queue', web).length;
  expect(withdraw(web, one)).toEqual(inTime);
  expect(box.bodies('queue', web)).toHaveLength(count);
});

test('so is one that is only to be known', async () => {
  const { box, manager, under, withdraw } = await world();
  const web = under('web');
  const id = letKnow(box, web, 'Note.', { by: manager });
  expect(withdraw(web, id)).toEqual(inTime);
  expect(box.store.toKnow(web)).toEqual([]);
  box.send(web, 'two');
  await box.turns(web, 1);
  expect(givenTo(box, web)).toEqual(['two']);
});

test('one that its agent was given is too late, also a steer that it may not have read', async () => {
  const { box, busy, under, order, withdraw } = await world();
  const [web, api] = [await busy('web'), under('api')];
  expect(withdraw(web, order(web, 'steer'))).toEqual(late);
  const id = order(api);
  await box.turns(api, 1);
  expect(withdraw(api, id)).toEqual(late);
});

test('one that came back unread is in time', async () => {
  const { box, hand, session, begin, end } = await cardWorld((team) =>
    team.add('its lead', 'director'),
  );
  const lead = `${session.slice(0, -'mine'.length)}its-lead`;
  await begin('one');
  const from = { to: session, by: `session:${lead}`, term: 1 };
  const id = box.command('session.send', { message: { text: 'x' }, mode: 'steer' }, from);
  await hand.gave(2);
  const cancel = (): unknown => cameOf(box, box.command('cancel', { command: id }, from));
  expect(cancel()).toEqual(late);
  hand.tell({ kind: 'message', id, state: 'dropped' });
  expect(cancel()).toEqual(inTime);
  end();
  hand.tell(ended([]));
  expect(box.queue(session)).toEqual([]);
});

test('what the operator sent is not a manager’s to take back', async () => {
  const { box, busy, withdraw } = await world();
  const web = await busy('web');
  const id = box.send(web, 'mine');
  expect(withdraw(web, id)).toBe('not_allowed');
  expect(box.queue(web)).toHaveLength(1);
});

test('nor is one to a session of another team, and one of another session is not found', async () => {
  const { box, team, busy, under, order, withdraw } = await world();
  const [web, api] = [await busy('web'), under('api')];
  const id = order(web);
  const other = team.add('other lead', 'director');
  expect(withdraw(web, id, other)).toBe('not_allowed');
  expect(withdraw(api, id)).toBe('not_possible');
  expect(withdraw(web, 'nothing')).toBe('not_possible');
  expect(box.queue(web)).toHaveLength(1);
});

test('a Director takes back what the one before it ordered', async () => {
  const { box, team, busy, order, withdraw } = await world('director');
  const web = await busy('web');
  const id = order(web);
  const next = team.add('next');
  team.direct(next);
  expect(withdraw(web, id)).toBe('not_allowed');
  expect(withdraw(web, id, next)).toEqual(inTime);
  expect(box.queue(web)).toEqual([]);
});

test('only an order can be taken back like that', async () => {
  const { box, manager, busy, withdraw } = await world();
  const web = await busy('web');
  const from = { to: web, ...as(manager) };
  const model = box.command('session.model', { model: 'small' }, from);
  expect(withdraw(web, model)).toBe('not_possible');
});

test('one that the box has not come to yet is never done', async () => {
  const { box, manager, under, withdraw } = await world();
  const web = under('web');
  const id = '00000000-0000-4000-8000-00000000000a';
  const from = { to: web, ...as(manager) };
  const args = { message: { text: 'Do this.' }, mode: 'queue' };
  const cancel = { ...from, id: 'c', name: 'cancel', args: { command: id }, until: 9000 };
  box.store.append([
    { kind: 'command', body: cancel },
    { kind: 'command', body: { ...from, id, name: 'session.send', args, until: 9000 } },
  ]);
  box.sessions.look();
  expect(box.result('c')?.answer).toEqual(inTime);
  expect(box.result(id)?.code).toBe('cancelled');
  // One that was refused was never given either.
  expect(withdraw(web, id)).toEqual(inTime);
  expect(givenTo(box, web)).toEqual([]);
});
