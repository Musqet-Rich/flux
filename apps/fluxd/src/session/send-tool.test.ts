import { afterEach, expect, test, vi } from 'vitest';

import { failingLog } from '../../test/failing-log.ts';
import type { Role } from '../../test/open-world.ts';
import { givenTo, orderWorld } from '../../test/order-world.ts';
import type { Draft } from '../log/log-store.ts';

afterEach(() => {
  vi.useRealTimers();
});

const go = { message: 'Do this.' };
const refused = (text: string): object => ({
  failed: true,
  text: expect.stringContaining(`Nothing was sent. ${text}`) as unknown,
});

test('an order is a command of the manager, and begins a turn', async () => {
  const { box, manager, send, under } = await orderWorld();
  const web = under('web');
  expect(await send({ to: web, ...go })).toEqual({
    failed: false,
    text: `"web", id ${web}: delivered. It begins a turn with it.`,
  });
  expect(box.bodies('command').at(-1)).toMatchObject({
    to: web,
    name: 'session.send',
    args: { message: { text: 'Do this.' }, mode: 'steer' },
    by: `session:${manager}`,
    term: 1,
    until: 1000 + 24 * 60 * 60_000,
  });
  await box.turns(web, 1);
  expect(box.bodies('msg.user', web)).toMatchObject([
    { text: 'Do this.', from: `session:${manager}` },
  ]);
});

test('one at work reads it in its turn, or after it if the manager says so', async () => {
  const { box, send, busy } = await orderWorld();
  const web = await busy('web');
  const later = { to: web, mode: 'queue' };
  expect((await send({ ...later, message: 'One.' })).text).toContain(
    'It gets it after the turn that runs.',
  );
  expect((await send({ ...later, message: 'Two.' })).text).toMatch(
    /after the turn that runs\. One other message goes first\. Until then you can withdraw it as \S+\.$/u,
  );
  expect((await send({ ...later, message: 'Three.' })).text).toContain(' 2 others go first. Until');
  expect((await send({ to: web, ...go })).text).toContain(
    'It reads it in the turn that runs, or right after that.',
  );
  expect(givenTo(box, web)).toEqual(['go', 'Do this.']);
});

test('one that waits for an account, or that is busy with something else, gets it then', async () => {
  const { box, send, under } = await orderWorld();
  const [web, api] = [under('web'), under('api')];
  const state = (session: string, body: object): void => {
    box.store.append([{ kind: 'session.state', session, term: 1, body }]);
  };
  state(web, { run: 'waiting_for_account', doing: 'none' });
  state(api, { run: 'working', doing: 'compact' });
  const { text } = await send({ to: [web, api], ...go });
  expect(text).toContain('"web", id '.concat(web, ': delivered. It waits for an account'));
  expect(text).toContain(
    '"api", id '.concat(api, ': delivered. It gets it as soon as it is ready'),
  );
});

test.each([
  ['needs_you', 'sign_in', 'only once the operator has put its account or its agent right'],
  ['needs_you', 'unusable_agent', 'only once the operator has put its account or its agent right'],
  ['waiting_for_account', 'service', 'The service could not be reached for it'],
  ['needs_you', 'service', 'The service could not be reached for it'],
  ['needs_you', 'failed', 'It begins a turn with it.'],
])('when one gets it that stands at %s, %s', async (run, why, words) => {
  const { box, send, under } = await orderWorld();
  const web = under('web');
  const body = { run, why, doing: 'none' };
  box.store.append([{ kind: 'session.state', session: web, term: 1, body }]);
  expect((await send({ to: web, ...go })).text).toContain(words);
});

test('a text in place of an id is not said back whole', async () => {
  const { send } = await orderWorld();
  const { text } = await send({ to: 'x'.repeat(300_000), ...go });
  expect(text).toBe(
    `Nothing was sent. "${'x'.repeat(80)}…": not sent. No session of your team has that id.`,
  );
});

test('several get one command each, and each hears that others have it too', async () => {
  const { box, send, under, orders } = await orderWorld();
  const [web, api, other] = [under('web'), under('api'), under('other')];
  const { text } = await send({ to: [web, api, web], ...go });
  expect(text.split('\n')).toEqual([
    `"web", id ${web}: delivered. It begins a turn with it.`,
    `"api", id ${api}: delivered. It begins a turn with it.`,
    'An id that was there more than once counts once.',
  ]);
  expect(orders()).toEqual([web, api]);
  expect(box.bodies('queue', web).at(-1)?.sentTo).toBe(2);
  expect(givenTo(box, other)).toEqual([]);
});

test.each<[Role]>([['director'], ['lead']])(
  '"all" of a %s is those right below it',
  async (role) => {
    const { send, under, team, orders, manager } = await orderWorld(role);
    const [web, api, done] = [under('web'), under('api'), under('done')];
    under('below it', web);
    team.settle(done);
    team.erase(under('gone'));
    expect(await send({ to: 'all', ...go })).toMatchObject({ failed: false });
    expect(orders().toSorted()).toEqual([api, web]);
    expect((await send({ to: ['all', web, manager], ...go })).text).toMatch(
      /\nYour own id was left out\.$/u,
    );
    expect(orders().toSorted()).toEqual([api, api, web, web]);
  },
);

test('the Director can name a Builder of a Lead, and a Lead no other session', async () => {
  const boss = await orderWorld('director');
  const builder = boss.under('builder', boss.under('web'));
  expect(await boss.send({ to: builder, ...go })).toMatchObject({ failed: false });
  const { send, team, orders } = await orderWorld();
  const [other, plain] = [team.add('other lead', 'director'), team.add('plain')];
  const theirs = team.add('theirs', other);
  const { text } = await send({ to: [other, plain, theirs, 'nobody\n"x"'], ...go });
  expect(text.split('\n')).toEqual([
    `Nothing was sent. "${other}": not sent. No session of your team has that id.`,
    `"${plain}": not sent. No session of your team has that id.`,
    `"${theirs}": not sent. No session of your team has that id.`,
    String.raw`"nobody\n\"x\"": not sent. No session of your team has that id.`,
  ]);
  expect(orders()).toEqual([]);
});

test('one that cannot get it does not keep it from the others, and what to do is said', async () => {
  const { send, under, team, orders, manager } = await orderWorld();
  const [web, done, gone] = [under('web'), under('done'), under('gone')];
  const odd = team.add('odd', manager, 'unknown');
  team.settle(done);
  team.erase(gone);
  const { text, failed } = await send({ to: [done, gone, odd, web], ...go });
  expect(failed).toBe(false);
  expect(text.split('\n')).toEqual([
    `"web", id ${web}: delivered. It begins a turn with it.`,
    `"done", id ${done}: not sent. The operator settled it, so leave it unless they ask. If they did, bring it back with flux_update and "open".`,
    `"gone", id ${gone}: not sent. It was deleted. Open another one for the work.`,
    `"odd", id ${odd}: not sent. This box has no agent of its kind now. Tell the operator.`,
  ]);
  expect(orders()).toEqual([web]);
});

test.each<Role>(['builder', 'ordinary'])('one that is %s gives no orders', async (role) => {
  const { send, orders } = await orderWorld(role);
  expect(await send({ to: 'all', ...go })).toMatchObject(refused('Only the Director'));
  expect(orders()).toEqual([]);
});

test('a subagent gives no orders', async () => {
  const { send, under, orders } = await orderWorld();
  const answer = await send({ to: under('web'), ...go }, 'a', true);
  expect(answer).toMatchObject(refused('Only the main agent can give an order'));
  expect(orders()).toEqual([]);
});

test.each<[object, string]>([
  [{ to: 'all' }, 'The message is missing'],
  [{ to: 'all', message: ' ' }, 'The message is missing'],
  [{ to: 'all', ...go, mode: 'now' }, 'The mode could not be read'],
  [go, 'Say in "to" who gets it'],
  [{ to: [], ...go }, 'Say in "to" who gets it'],
  [{ to: ['a', 5], ...go }, 'Say in "to" who gets it'],
  [{ to: Array.from({ length: 101 }, () => 'a'), ...go }, 'Say in "to" who gets it'],
  [{ to: 'all', ...go }, 'No open session reports to you, so "all" is nobody.'],
])('%j is refused in words', async (input, words) => {
  const { send, orders } = await orderWorld();
  expect(await send(input)).toMatchObject(refused(words));
  expect(orders()).toEqual([]);
});

test('the same call twice is one order, and two calls are two', async () => {
  const { box, send, busy } = await orderWorld();
  const web = await busy('web');
  await Promise.all([send({ to: web, ...go }, 'a'), send({ to: web, ...go }, 'a')]);
  expect(givenTo(box, web)).toEqual(['go', 'Do this.']);
  await send({ to: web, ...go }, 'b');
  expect(givenTo(box, web)).toEqual(['go', 'Do this.', 'Do this.']);
});

test('a manager that loses its role before the box does the order hears that it was not sent', async () => {
  const { box, team, send, under } = await orderWorld('director');
  const [web, other] = [under('web'), team.add('other')];
  // It is written, and right after that somebody else is the Director.
  const unwatch = box.store.watch(() => {
    unwatch();
    team.direct(other);
  });
  expect(await send({ to: web, ...go })).toEqual({
    failed: true,
    text: `"web", id ${web}: not sent. You do not lead it any more.`,
  });
  expect(box.bodies('command.result').at(-1)).toMatchObject({ code: 'not_allowed' });
  expect(givenTo(box, web)).toEqual([]);
});

test('one that is deleted before the box does the order is said to be', async () => {
  const { box, team, send, under } = await orderWorld();
  const [web, api] = [under('web'), under('api')];
  const unwatch = box.store.watch(() => {
    unwatch();
    team.erase(web);
  });
  const { text, failed } = await send({ to: [web, api], ...go });
  expect(text).toMatch(/not sent\. It was deleted\.[^\n]*\n"api", [^\n]* delivered\./u);
  expect(failed).toBe(false);
});

test('a message that no entry can hold is refused, and what to do is said', async () => {
  const { send, under, orders } = await orderWorld();
  const both = [under('web'), under('api')];
  expect(await send({ to: both, message: 'x'.repeat(300_000) })).toMatchObject(
    refused('The message is too long. Put the long part into a file'),
  );
  expect(orders()).toEqual([]);
});

test('what this box could not do is said to be so', async () => {
  const { box, send, under } = await orderWorld();
  const web = under('web');
  const unwatch = box.store.watch(() => {
    unwatch();
    const id = box.bodies('command').at(-1)?.id;
    box.store.append([
      { kind: 'command.result', body: { id, state: 'refused', code: 'unsupported' } },
    ]);
  });
  expect((await send({ to: web, ...go })).text).toContain('This box could not do it. Try it once');
});

const isDelivery = (drafts: readonly Draft[]): boolean =>
  drafts.some(({ kind }) => kind === 'command.result') &&
  drafts.some(({ kind }) => kind === 'queue') &&
  JSON.stringify(drafts).includes('Do this.');

test('one that cannot be written down now is delivered later, and is not to be sent again', async () => {
  const around = failingLog.without(isDelivery, new TypeError('not now'));
  const { box, send, under } = await orderWorld('lead', { around });
  const web = under('web');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const sending = send({ to: web, ...go });
  await vi.advanceTimersByTimeAsync(5000);
  const order = box.bodies('command').find(({ to }) => to === web);
  expect(await sending).toEqual({
    failed: false,
    text: `"web", id ${web}: saved, and it gets it as soon as this box can. Do not send it again. Until then you can withdraw it as ${order?.id}.`,
  });
});

test('one that the operator stopped is started again, and the manager is told so once', async () => {
  const { box, send, busy, manager } = await orderWorld();
  const web = await busy('web');
  const turn = await box.running(web);
  const stop = box.command('session.stop', { turn }, { to: web });
  await box.turns(web, 1);
  expect(box.result(stop)?.state).toBe('started');
  const again = 'The operator stopped it. This starts it again.';
  expect((await send({ to: web, ...go })).text).toBe(
    `"web", id ${web}: delivered. It begins a turn with it. ${again}`,
  );
  await box.turns(web, 2);
  // The history says who had it go on.
  expect(box.bodies('msg.user', web).at(-1)?.from).toBe(`session:${manager}`);
  expect((await send({ to: web, ...go })).text).not.toContain(again);
});

test('a stop of its own, or one that the operator took back, is no word to a manager', async () => {
  const { box, send, busy, manager } = await orderWorld();
  const [web, api] = [await busy('web'), await busy('api')];
  const by = { by: `session:${manager}`, term: 1 };
  box.command('session.stop', { turn: await box.running(web) }, { to: web, ...by });
  box.command('session.stop', { turn: await box.running(api) }, { to: api });
  await Promise.all([box.turns(web, 1), box.turns(api, 1)]);
  box.command('session.continue', {}, { to: api });
  await box.turns(api, 2);
  expect((await send({ to: [web, api], ...go })).text).not.toContain('The operator stopped it');
});

test('to how many a message went is kept of an order alone', async () => {
  const { box, under, manager } = await orderWorld();
  const web = under('web');
  const args = { message: { text: 'a' }, mode: 'steer', sentTo: 3 } as const;
  box.command('session.send', args, { to: web });
  box.command('session.send', args, { to: web, by: `session:${manager}`, term: 1 });
  expect(box.bodies('queue', web).map(({ sentTo }) => sentTo)).toEqual([undefined, 3]);
});
