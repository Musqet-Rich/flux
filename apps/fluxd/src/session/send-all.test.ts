import { expect, test } from 'vitest';

import type { Role } from '../../test/open-world.ts';
import { givenTo, type OrderWorld, orderWorld } from '../../test/order-world.ts';

const toAll = { to: 'all', message: 'Do this.' };

const leftOut = (name: string, id: string): string =>
  `"${name}", id ${id}: not sent. The operator stopped it. If the operator asked for it to go on, name it by its id.`;
const starts = (name: string, id: string): string =>
  `"${name}", id ${id}: delivered. It begins a turn with it.`;

// Stops the turn of a session, as the operator if nobody is named, and waits until it is over.
const stop = async ({ box }: OrderWorld, session: string, by?: string): Promise<void> => {
  const as = by === undefined ? {} : { by: `session:${by}`, term: 1 };
  box.command('session.stop', { turn: await box.running(session) }, { to: session, ...as });
  await box.turns(session, 1);
};

test.each<[Role]>([['director'], ['lead']])(
  '"all" of a %s leaves out what the operator stopped',
  async (role) => {
    const world = await orderWorld(role);
    const { box, send, under, busy, orders } = world;
    const [web, api] = [await busy('web'), under('api')];
    await stop(world, web);
    expect(await send(toAll)).toEqual({
      failed: false,
      text: `${starts('api', api)}\n${leftOut('web', web)}`,
    });
    expect(orders()).toEqual([api]);
    // Only one got it, so it is not told of others.
    expect(box.bodies('queue', api).at(-1)?.sentTo).toBeUndefined();
    expect(givenTo(box, web)).toEqual(['go']);
  },
);

test('if that is everybody, nothing was sent', async () => {
  const world = await orderWorld();
  const web = await world.busy('web');
  await stop(world, web);
  expect(await world.send(toAll)).toEqual({
    failed: true,
    text: `Nothing was sent. ${leftOut('web', web)}`,
  });
  expect(world.orders()).toEqual([]);
});

test('one that is named beside "all" is meant, and starts again', async () => {
  const world = await orderWorld();
  const web = await world.busy('web');
  await stop(world, web);
  const { text } = await world.send({ ...toAll, to: ['all', web] });
  expect(text).toBe(`${starts('web', web)} The operator stopped it. This starts it again.`);
});

test('"all" has what its manager stopped, and what went on since the operator stopped it', async () => {
  const world = await orderWorld();
  const { box, manager, send, busy, orders } = world;
  const [web, api] = [await busy('web'), await busy('api')];
  await Promise.all([stop(world, web, manager), stop(world, api)]);
  box.command('session.continue', {}, { to: api });
  await box.turns(api, 2);
  expect((await send(toAll)).text).not.toContain('not sent');
  // Before these two it only had the one stopped.
  expect(new Set(orders().slice(1))).toEqual(new Set([web, api]));
});
