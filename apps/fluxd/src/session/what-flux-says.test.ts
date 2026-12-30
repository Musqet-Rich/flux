import type { FluxItem, QueueItem } from '@flux/protocol';
import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { clearWorld } from '../../test/clear-world.ts';
import { never, say } from '../../test/running-agent.ts';
import type { RunningBox } from '../../test/start-box.ts';

// Of what Flux itself puts into the queue, only what is about the work of the agent goes before all
// others and is dropped with that work. What a later slice or a later 3.x adds is a message.

const script = byText({ hello: [say('I begin.'), { do: 'wait', until: never }] });

type What = string | undefined;
const put = (
  box: RunningBox,
  session: string,
  what: What,
  { status = 'waiting', mode = 'queue' }: Partial<Pick<QueueItem, 'status' | 'mode'>> = {},
): string => {
  const id = crypto.randomUUID();
  const item: QueueItem = {
    id,
    from: 'flux',
    ...(what !== undefined && { what }),
    mode,
    status,
    message: { text: 'From Flux' },
  };
  box.store.append([{ kind: 'queue', session, term: 1, body: item }]);
  box.sessions.look();
  return id;
};
const begun = async (box: RunningBox): Promise<{ session: string; turn: string }> => {
  const { session } = box.open('hello');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  return { session, turn: await box.running(session) };
};
const inQueue = (box: RunningBox, session: string): unknown[] =>
  box.queue(session).map(({ id, status }) => [id, status]);

const ofItsWork: What[] = ['carry_on', 'worktree', undefined] satisfies (FluxItem | undefined)[];
const messages: string[] = ['wake', 'pull_request', 'weather'];

test.each(ofItsWork)('%s goes first, in a turn that carries on', async (what) => {
  const { box, given } = await clearWorld();
  const { session } = box.open('hi');
  await box.turns(session, 1);
  // Held, so that both wait before one can go.
  const id = put(box, session, what, { status: 'held' });
  box.send(session, 'mine');
  await box.until(() => box.state(session)?.turn?.openedBy === 'carry_on');
  await box.turns(session, 3);
  expect(given).toEqual(['hi', 'From Flux', 'mine']);
  expect(box.bodies('msg.user', session)[1]).toMatchObject({ id, from: 'flux' });
});

test.each(messages)('%s waits for its turn, which a message opens', async (what) => {
  const { box, given } = await clearWorld();
  const { session } = box.open('hi');
  await box.turns(session, 1);
  put(box, session, what);
  await box.turns(session, 2);
  expect(box.state(session)?.turn?.openedBy).toBe('message');
  const [mine, id] = [crypto.randomUUID(), crypto.randomUUID()];
  const item = { mode: 'queue', status: 'waiting', message: { text: 'x' } } as const;
  box.store.append([
    { kind: 'queue', session, term: 1, body: { id: mine, from: 'operator', ...item } },
    { kind: 'queue', session, term: 1, body: { id, from: 'flux', what, ...item } },
  ]);
  box.sessions.look();
  await box.turns(session, 4);
  expect(box.bodies('msg.user', session).map((one) => one.id)).toEqual([
    expect.any(String),
    expect.any(String),
    mine,
    id,
  ]);
  expect(given).toHaveLength(4);
});

test.each(ofItsWork)('a Stop takes %s out, and says so', async (what) => {
  const { box } = await clearWorld(script);
  const { session, turn } = await begun(box);
  put(box, session, what);
  box.command('session.stop', { turn }, { to: session });
  await box.turns(session, 1);
  expect(inQueue(box, session)).toEqual([]);
  expect(box.bodies('note', session).at(-1)?.text).toContain('is not told this any more');
});

test.each(messages)('a Stop holds %s, clearing leaves it, and then it is given', async (what) => {
  const { box, given, clear } = await clearWorld(script);
  const { session, turn } = await begun(box);
  const id = put(box, session, what);
  box.command('session.stop', { turn }, { to: session });
  await box.turns(session, 1);
  expect(inQueue(box, session)).toEqual([[id, 'held']]);
  expect(clear(session)).toBe('done');
  expect(inQueue(box, session)).toEqual([[id, 'held']]);
  box.send(session, 'mine');
  await box.turns(session, 3);
  // The operator goes before it, though it has waited longer.
  expect(given).toEqual(['hello', 'mine', 'From Flux']);
});

test.each(messages)('a steer that is %s goes into the turn that runs', async (what) => {
  const { box } = await clearWorld(script);
  const { session, turn } = await begun(box);
  const id = put(box, session, what, { mode: 'steer' });
  await box.until(() => box.bodies('msg.user', session).at(-1)?.id === id);
  expect(await box.running(session)).toBe(turn);
});

test('what fluxd itself writes says what it is', async () => {
  const { box } = await clearWorld();
  const { session } = box.open('hi');
  await box.turns(session, 1);
  box.command('session.continue', {}, { to: session });
  await box.turns(session, 2);
  const ours = box.bodies('queue', session).filter(({ from }) => from === 'flux');
  // Also once it was given.
  expect(ours.map(({ what, status }) => [what, status])).toEqual([
    ['carry_on', 'waiting'],
    ['carry_on', 'given'],
  ]);
});
