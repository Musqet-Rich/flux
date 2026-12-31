import type { SessionState } from '@flux/protocol';
import { afterEach, expect, test, vi } from 'vitest';

import { drafts } from '../../test/drafts.ts';
import { requestOf } from '../../test/fresh-world.ts';
import { type HandGithub, handGithub, seenAs } from '../../test/hand-github.ts';
import { type HandRepos, handRepos } from '../../test/hand-repos.ts';
import { givenTo, type OrderWorld, orderWorld } from '../../test/order-world.ts';
import { readWorld } from '../../test/read-world.ts';

interface World extends OrderWorld {
  readonly hand: HandRepos;
  readonly github: HandGithub;
  // One that has had a turn, and stands like this now.
  readonly worked: (name: string, more?: Partial<SessionState>) => string;
  readonly change: (session: string, more: Partial<SessionState>) => void;
  // How many of them had their context cleared.
  readonly cleared: (...sessions: string[]) => number;
}

afterEach(() => {
  vi.useRealTimers();
});

const world = async (): Promise<World> => {
  const [hand, github] = [handRepos(), handGithub()];
  const orders = await orderWorld('lead', { repos: hand.repos, github });
  const { box, under } = orders;
  const change: World['change'] = (session, body) => {
    box.store.append([{ kind: 'session.state', session, term: 1, body }]);
  };
  return {
    ...orders,
    hand,
    github,
    change,
    worked: (name, more = {}) => {
      const session = under(name);
      change(session, { turn: { id: 'before', openedBy: 'message', how: 'finished' }, ...more });
      return session;
    },
    cleared: (...sessions) =>
      sessions.filter((session) => typeof box.state(session)?.history?.id === 'string').length,
  };
};

const own = { folder: '/worktrees/web', branch: 'topic' };
const anew = { message: 'New work.', fresh: true };

test('the context is cleared with the order, and the answer says so', async () => {
  const { box, manager, send, worked, cleared } = await world();
  const web = worked('web', own);
  expect(await send({ to: web, ...anew })).toEqual({
    failed: false,
    text: `"web", id ${web}: delivered. It begins a turn with it. Its context was cleared, so of all before it knows nothing.`,
  });
  expect(box.bodies('command').at(-1)).toMatchObject({
    args: { message: { text: 'New work.' }, fresh: true },
    by: `session:${manager}`,
    needs: ['fresh'],
  });
  expect(cleared(web)).toBe(1);
  await box.turns(web, 1);
  expect(box.bodies('msg.user', web)).toMatchObject([{ from: `session:${manager}` }]);
});

test('one without a worktree of its own is cleared, and that nobody looked is said', async () => {
  const { send, worked, hand } = await world();
  expect((await send({ to: worked('web'), ...anew })).text).toMatch(
    /knows nothing\. It has no worktree of its own, so nobody looked for changes without a commit\.$/u,
  );
  expect(hand.askedClean).toEqual([]);
});

test('with nothing to clear it is an order like any other, and the answer says so', async () => {
  const { send, under } = await world();
  const { text, failed } = await send({ to: under('web'), ...anew });
  expect(failed).toBe(false);
  expect(text).toMatch(
    /: delivered\. It begins a turn with it\. There was nothing to clear, as it had read nothing yet\.$/u,
  );
});

test('an order that is not fresh clears nothing, and nothing is said of it', async () => {
  const { box, send, worked, cleared } = await world();
  const web = worked('web', own);
  const { text } = await send({ to: web, ...anew, fresh: false });
  expect(text).toMatch(/: delivered\. It begins a turn with it\.$/u);
  expect(box.bodies('command').at(-1)?.args).not.toHaveProperty('fresh');
  expect(cleared(web)).toBe(0);
});

test.each<[string, Partial<SessionState>, (world: World) => void, RegExp]>([
  [
    'changes without a commit',
    own,
    ({ hand }) => {
      hand.answerClean(() => Promise.resolve(false));
    },
    /Its worktree has changes or new files without a commit, .* Have it commit them first\.$/u,
  ],
  [
    'git that cannot say',
    own,
    ({ hand }) => {
      hand.answerClean(() => Promise.reject(new TypeError('a secret path')));
    },
    /: not sent\. This box could not do it\. Try it once more, and if that fails too, tell the operator\.$/u,
  ],
  [
    'open pull requests',
    { pullRequests: [requestOf(7), requestOf(8, 'merged'), requestOf(9)] },
    ({ github }) => {
      const seen = seenAs({ title: 'A title from GitHub' });
      github.answers = { seen: new Map([7, 9].map((one) => [requestOf(one).id, seen])) };
    },
    /: not sent\. Nothing was cleared\. A pull request of it is still open: #7, #9\. Wait until/u,
  ],
  [
    'a GitHub that does not answer',
    { pullRequests: [requestOf(7), requestOf(8, 'closed')] },
    ({ github }) => {
      github.answers = 'signed_out';
    },
    /GitHub did not say whether a pull request of it is still open: #7\. Try it once more/u,
  ],
  [
    'work in the background',
    { background: [{ id: 'b', title: 'a server', since: 1 }] },
    () => {},
    /Nothing was cleared\. It is at work, or something that it left running still is\./u,
  ],
])('%s: refused in words, and nothing is cleared or sent', async (_, state, set, words) => {
  const here = await world();
  const { box, send, worked, cleared } = here;
  const web = worked('web', state);
  set(here);
  const { text, failed } = await send({ to: web, ...anew });
  expect(failed).toBe(true);
  expect(text).toMatch(words);
  expect(text).not.toMatch(/from GitHub|secret/u);
  expect(cleared(web)).toBe(0);
  // Flux may tell it something of its own.
  expect(JSON.stringify([givenTo(box, web), box.queue(web)])).not.toContain('New work.');
});

test('one in the middle of a turn goes on with all that it knows', async () => {
  const { box, send, busy, cleared } = await world();
  const web = await busy('web');
  expect((await send({ to: web, ...anew })).text).toContain('It is at work, or something');
  expect(cleared(web)).toBe(0);
  expect(givenTo(box, web)).toEqual(['go']);
});

test('messages that wait keep the context, and only orders can be taken back', async () => {
  const { box, manager, send, worked, cleared } = await world();
  const [web, api] = [worked('web'), worked('api')];
  const isHeld = { status: 'held' };
  box.store.append([
    drafts.queued(web, 'mine', { ...isHeld, from: `session:${manager}` }),
    drafts.queued(api, 'theirs', isHeld),
  ]);
  const { text } = await send({ to: [web, api], ...anew });
  expect(text.split('\n')).toEqual([
    `"web", id ${web}: not sent. Nothing was cleared. Messages wait for it. Of its managers: mine. Withdraw them with flux_send, or let it work on them first.`,
    `"api", id ${api}: not sent. Nothing was cleared. Messages wait for it. Of the operator or of Flux: 1. You cannot withdraw these, so leave them, and try again once it has worked on them.`,
  ]);
  expect(cleared(web, api)).toBe(0);
});

test('one that the operator stopped is not to work on what waits for it', async () => {
  const { box, manager, send, busy, cleared } = await world();
  const web = await busy('web');
  box.command('session.stop', { turn: await box.running(web) }, { to: web });
  await box.turns(web, 1);
  box.store.append([drafts.queued(web, 'mine', { status: 'held', from: `session:${manager}` })]);
  expect((await send({ to: web, ...anew })).text).toMatch(
    /: mine\. Withdraw them with flux_send\.$/u,
  );
  expect(cleared(web)).toBe(0);
});

test('of several each is judged by itself', async () => {
  const { box, send, worked, busy, cleared } = await world();
  const [web, api] = [worked('web'), await busy('api')];
  const { text, failed } = await send({ to: [web, api], ...anew });
  expect(failed).toBe(false);
  expect(text.split('\n')).toEqual([
    expect.stringContaining('Its context was cleared') as unknown,
    expect.stringContaining('It is at work') as unknown,
  ]);
  expect([cleared(web), cleared(api)]).toEqual([1, 0]);
  expect(givenTo(box, api)).toEqual(['go']);
});

test('one that the operator settled is refused as for any order, before anything is looked at', async () => {
  const { send, team, worked, hand, github, cleared } = await world();
  const web = worked('web', { ...own, pullRequests: [requestOf(7)] });
  team.settle(web);
  const usual = await send({ to: web, message: 'New work.' });
  expect(usual.failed).toBe(true);
  expect(await send({ to: web, ...anew })).toEqual(usual);
  expect([hand.askedClean, github.asked]).toEqual([[], []]);
  expect(cleared(web)).toBe(0);
});

test('one that the operator stopped is left out of "all", and by its id the answer says whose stop it was', async () => {
  const { box, send, busy, change, hand, cleared } = await world();
  const web = await busy('web');
  box.command('session.stop', { turn: await box.running(web) }, { to: web });
  await box.turns(web, 1);
  change(web, own);
  expect((await send({ to: 'all', ...anew })).text).toContain('not sent. The operator stopped it.');
  expect(hand.askedClean).toEqual([]);
  expect(cleared(web)).toBe(0);
  expect((await send({ to: web, ...anew })).text).toMatch(
    /knows nothing\. The operator stopped it\. This starts it again\.$/u,
  );
  expect(cleared(web)).toBe(1);
});

test('while it is still looked at, the answer says that it is not decided, and how to withdraw it', async () => {
  const { box, send, worked, hand, cleared } = await world();
  const web = worked('web', own);
  const { promise, resolve } = Promise.withResolvers<boolean>();
  hand.answerClean(() => promise);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const came: unknown[] = [];
  const sending = (async (): Promise<void> => {
    came.push(await send({ to: web, ...anew }));
  })();
  await vi.advanceTimersByTimeAsync(39_999);
  expect(came).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  await sending;
  const [id = ''] = box
    .bodies('command')
    .slice(-1)
    .map((one) => one.id);
  expect(came).toEqual([
    {
      failed: false,
      text: `"web", id ${web}: not decided yet. Flux still looks whether its context can be cleared. If so it gets the order then, and if not nothing is done. Do not send it again. Until then you can withdraw it as ${id}.`,
    },
  ]);
  expect((await send({ withdraw: id })).text).toContain('withdrawn. Its agent never got it.');
  resolve(true);
  box.sessions.look();
  expect(cleared(web)).toBe(0);
});

test.each<[object, string]>([
  [{ fresh: 'yes' }, '"fresh" could not be read'],
  [{ fresh: true, onlyToKnow: true }, 'What is only to be known begins no turn'],
])('%j is refused in words', async (more, words) => {
  const { send, worked, orders } = await world();
  expect(await send({ to: worked('web'), message: 'New work.', ...more })).toMatchObject({
    failed: true,
    text: expect.stringContaining(`Nothing was sent. ${words}`) as unknown,
  });
  expect(orders()).toEqual([]);
});

test('a report from before the context was cleared is still given to its manager', async () => {
  const { box, manager, add, state, report, read, finish, given } = await readWorld();
  const web = add('web', manager);
  state(web, { turn: { id: 'before', openedBy: 'message', how: 'finished' } });
  report(web, 'r1');
  const args = { message: { text: 'New work.' }, mode: 'queue', fresh: true } as const;
  const id = box.command('session.send', args, { to: web, by: `session:${manager}`, term: 1 });
  expect(box.result(id)).toMatchObject({ answer: { cleared: true } });
  expect((await read()).text).toContain('Report r1, just now, new to you');
  await finish();
  expect(given()).toEqual([['r1']]);
});

test.each<[string, Partial<SessionState>]>([
  ['uncommitted', own],
  ['in_turn', { background: [{ id: 'b', title: 'a server', since: 1 }] }],
])('one that the operator stopped is not to be started to put this right: %s', async (_, state) => {
  const { box, send, busy, change, hand } = await world();
  const web = await busy('web');
  box.command('session.stop', { turn: await box.running(web) }, { to: web });
  await box.turns(web, 1);
  change(web, state);
  hand.answerClean(() => Promise.resolve(false));
  const { text } = await send({ to: web, ...anew });
  expect(text).toMatch(/\. The operator stopped it, so leave it unless they ask\.$/u);
});

test('of an agent that does not say what it published, the answer says that nobody looked', async () => {
  const { box, manager, send, team, change } = await world();
  const web = team.add('web', manager, 'pi');
  const turn = { id: 'before', openedBy: 'message', how: 'finished' } as const;
  change(web, { run: 'finished', doing: 'none', turn, ...own });
  expect((await send({ to: web, ...anew })).text).toMatch(
    /knows nothing\. Its kind of agent does not say which pull requests it opened, so nobody looked for an open one\.$/u,
  );
  await box.turns(web, 1);
});

test('one that is refused after the answer is told with the next wake', async () => {
  const { box, manager, send, worked, hand, cleared } = await world();
  const web = worked('web', own);
  const { promise, resolve } = Promise.withResolvers<boolean>();
  hand.answerClean(() => promise);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const sending = send({ to: web, ...anew });
  await vi.advanceTimersByTimeAsync(40_000);
  expect((await sending).text).toContain('not decided yet');
  const id = box.bodies('command').at(-1)?.id;
  expect(box.store.ordersNotTold(manager)).toEqual([]);
  resolve(false);
  await vi.advanceTimersByTimeAsync(0);
  expect(cleared(web)).toBe(0);
  expect(box.store.ordersNotTold(manager)).toMatchObject([
    { command: { body: { id } }, result: { body: { state: 'refused', code: 'uncommitted' } } },
  ]);
});
