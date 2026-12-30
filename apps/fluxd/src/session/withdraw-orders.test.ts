import { afterEach, expect, test, vi } from 'vitest';

import { failingLog } from '../../test/failing-log.ts';
import { givenTo, type OrderWorld, orderWorld } from '../../test/order-world.ts';
import { askedBefore } from './asked-before.ts';

afterEach(() => {
  vi.useRealTimers();
});

const newest = ({ box }: OrderWorld): string =>
  box.bodies('command').findLast(({ name }) => name === 'session.send')?.id ?? '';

const never = 'withdrawn. Its agent never got it.';
const unknown = 'not withdrawn. No order to a session of your team has that id.';

test('an order is withdrawn by the id that its answer named', async () => {
  const world = await orderWorld();
  const { box, send, busy } = world;
  const web = await busy('web');
  const { text } = await send({ to: web, message: 'Do this.', mode: 'queue' });
  const id = newest(world);
  expect(text).toMatch(new RegExp(`Until then you can withdraw it as ${id}\\.$`, 'u'));
  expect(await send({ withdraw: id })).toEqual({
    failed: false,
    text: `${id}, to "web", id ${web}: ${never}`,
  });
  expect(box.queue(web)).toEqual([]);
});

test('after its turn was cut the manager is not told that such an order was given', async () => {
  const world = await orderWorld();
  const { box, manager, send, busy } = world;
  const web = await busy('web');
  await send({ to: web, message: 'Do this.', mode: 'queue' });
  await send({ withdraw: newest(world) }, 'another call');
  await send({ to: web, message: 'Do that.', mode: 'queue' }, 'a third call');
  const told = askedBefore(box.store, manager, await box.running(manager));
  expect(told).toBe(
    `In that turn you had given these orders already, so do not give them a second time: "Do that" to "web" id ${web} (delivered). These orders of that turn were withdrawn or taken out of the queue, and never got to their agents: "Do this" to "web" id ${web}.`,
  );
});

test('of several each has a line, and one that is too late says what to do', async () => {
  const world = await orderWorld();
  const { box, send, busy } = world;
  const web = await busy('web');
  await send({ to: web, message: 'Now.' });
  const now = newest(world);
  await send({ to: web, message: 'Note.', onlyToKnow: true });
  const note = newest(world);
  const { text, failed } = await send({ withdraw: [now, note, 'x"\ny', now] });
  expect(failed).toBe(false);
  expect(text.split('\n')).toEqual([
    `${now}, to "web", id ${web}: too late, its agent was given it already. If something else is wanted now, send that as another order.`,
    `${note}, to "web", id ${web}: ${never}`,
    String.raw`"x\"\ny": ${unknown}`,
  ]);
  expect(givenTo(box, web)).toEqual(['go', 'Now.']);
});

test('what is no order to its team is not found, whatever it is', async () => {
  const world = await orderWorld();
  const { box, team, send, busy, manager } = world;
  const web = await busy('web');
  const other = team.add('other lead', 'director');
  const theirs = team.add('theirs', other);
  const mine = box.send(web, 'from the operator');
  const by = { by: `session:${other}`, term: 1 };
  const args = { message: { text: 'x' }, mode: 'queue', onlyToKnow: true } as const;
  const foreign = box.command('session.send', args, { to: theirs, ...by });
  const own = { to: web, by: `session:${manager}`, term: 1 };
  const model = box.command('session.model', { model: 'small' }, own);
  const { text, failed } = await send({ withdraw: [mine, foreign, model] });
  expect(failed).toBe(true);
  expect(text.split('\n')).toEqual([mine, foreign, model].map((id) => `"${id}": ${unknown}`));
  expect(box.bodies('command').some(({ name }) => name === 'cancel')).toBe(false);
});

test.each([
  [{ withdraw: [] }],
  [{ withdraw: '  ' }],
  [{ withdraw: 5 }],
  [{ withdraw: Array.from({ length: 101 }, (_, at) => `a${String(at)}`) }],
  [{ withdraw: 'a', to: 'all' }],
  [{ withdraw: 'a', message: 'Do that.' }],
])('%j is refused in words', async (input) => {
  const { send } = await orderWorld();
  const { text, failed } = await send(input);
  expect(failed).toBe(true);
  expect(text).toMatch(/^Nothing was withdrawn\. Say in "withdraw" which order/u);
});

test('what is left out may be there as nothing', async () => {
  const { send } = await orderWorld();
  expect((await send({ withdraw: ' a ', to: null, message: null })).text).toBe(`"a": ${unknown}`);
});

test.each<['builder' | 'ordinary']>([['builder'], ['ordinary']])(
  'one that is %s withdraws nothing',
  async (role) => {
    const { send } = await orderWorld(role);
    expect((await send({ withdraw: 'a' })).text).toContain('Only the Director and its Leads');
  },
);

test('one that loses its role before the box does it hears so', async () => {
  const world = await orderWorld('director');
  const { box, team, send, busy } = world;
  const web = await busy('web');
  await send({ to: web, message: 'Do this.', mode: 'queue' });
  const other = team.add('other');
  const unwatch = box.store.watch(() => {
    unwatch();
    team.direct(other);
  });
  expect((await send({ withdraw: newest(world) })).text).toContain(
    'not withdrawn. You do not lead that session any more.',
  );
  expect(box.queue(web)).toHaveLength(1);
});

test('one that cannot be written down now is done later, and the answer says so', async () => {
  const around = failingLog.without(
    (drafts) => JSON.stringify(drafts).includes('"inTime"'),
    new TypeError('not now'),
  );
  const world = await orderWorld('lead', { around });
  const web = await world.busy('web');
  await world.send({ to: web, message: 'Do this.', mode: 'queue' });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const answer = world.send({ withdraw: newest(world) });
  await vi.advanceTimersByTimeAsync(5000);
  expect((await answer).text).toContain(
    'it is taken back as soon as this box can, if its agent was not given it by then.',
  );
});
