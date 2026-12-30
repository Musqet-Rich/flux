import { expect, test } from 'vitest';

import { givenTo, orderWorld } from '../../test/order-world.ts';

const note = { message: 'The port is 1.', onlyToKnow: true };
const saved = (name: string, session: string, id = ''): string =>
  `"${name}", id ${session}: saved. It gets it with the next message that begins a turn, and does nothing for it before. Until then you can withdraw it as ${id}.`;

test('what a session is only to know begins no turn, and the answer names its id', async () => {
  const { box, manager, send, under } = await orderWorld();
  const web = under('web');
  const answer = await send({ to: web, ...note });
  const order = box.bodies('command').at(-1);
  expect(order).toMatchObject({
    to: web,
    args: { message: { text: note.message }, mode: 'queue', onlyToKnow: true },
    by: `session:${manager}`,
    needs: ['only-to-know'],
  });
  expect(answer).toEqual({ failed: false, text: saved('web', web, order?.id) });
  expect(box.queue(web)).toEqual([]);
  box.send(web, 'on');
  await box.turns(web, 1);
  expect(givenTo(box, web)).toEqual([note.message, 'on']);
});

test('"all" has what the operator stopped too, and that stays stopped', async () => {
  const { box, send, under, busy, orders } = await orderWorld();
  const [web, api] = [await busy('web'), under('api')];
  const waits = box.send(web, 'waits');
  box.command('session.stop', { turn: await box.running(web) }, { to: web });
  await box.turns(web, 1);
  const before = box.state(web)?.turn;
  const { text, failed } = await send({ to: 'all', ...note });
  expect(failed).toBe(false);
  expect(text.split('\n')).toHaveLength(2);
  expect(text).not.toContain('operator stopped it');
  expect(new Set(orders())).toEqual(new Set([web, api]));
  box.sessions.look();
  expect(box.state(web)).toMatchObject({ run: 'finished', doing: 'none', turn: before });
  expect(box.queue(web)).toMatchObject([{ id: waits, status: 'held' }]);
  expect(givenTo(box, web)).toEqual(['go']);
  // It counts as stopped by the operator still, so an order for all leaves it out.
  expect((await send({ to: 'all', message: 'Do this.' })).text).toContain(
    `"web", id ${web}: not sent. The operator stopped it.`,
  );
});

test.each<[object, string]>([
  [{ ...note, onlyToKnow: 'yes' }, '"onlyToKnow" could not be read'],
  [{ ...note, mode: 'steer' }, 'What is only to be known is never read in the middle of a turn'],
])('%j is refused in words', async (input, words) => {
  const { send, under, orders } = await orderWorld();
  expect(await send({ to: under('web'), ...input })).toMatchObject({
    failed: true,
    text: expect.stringContaining(`Nothing was sent. ${words}`) as unknown,
  });
  expect(orders()).toEqual([]);
});

test('"queue" and false are taken as what they say', async () => {
  const { box, send, under } = await orderWorld();
  const [web, api] = [under('web'), under('api')];
  await send({ to: web, ...note, mode: 'queue' });
  await send({ to: api, ...note, onlyToKnow: false });
  await box.turns(api, 1);
  expect(box.store.toKnow(web)).toHaveLength(1);
  expect(givenTo(box, api)).toEqual([note.message]);
});
