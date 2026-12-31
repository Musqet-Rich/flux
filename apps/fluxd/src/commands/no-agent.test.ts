// @full-writes
import { setImmediate as round } from 'node:timers/promises';
import { expect, test, vi } from 'vitest';

import { drafts } from '../../test/drafts.ts';
import { say } from '../../test/running-agent.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { runningBox } from '../../test/running-box.ts';
import { watchedAgent } from '../../test/watched-agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import type { Draft } from '../log/log-store.ts';

const agent = scriptedAgent((messages) => messages.map(({ text }) => say(`re: ${text}`)));
const without = (options: object = {}): Promise<RunningBox> =>
  runningBox(agent, { agents: new Map([['claude', undefined]]), ...options });

test('with nothing to run it a message waits, and its session says why, once', async () => {
  const box = await without();
  const { session, id } = box.open('one');
  expect(box.result(id)).toMatchObject({ state: 'done' });
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'no_agent' });
  box.send(session, 'two');
  box.sessions.look();
  const said = box.bodies('session.state', session).filter(({ why }) => why === 'no_agent');
  expect(said).toHaveLength(1);
  expect(box.store.queue(session).map(({ body }) => body.status)).toEqual(['waiting', 'waiting']);
  expect(box.bodies('turn.ended')).toEqual([]);
  expect(box.troubles).toEqual([]);
});

test('what waited runs exactly once when fluxd next starts with an agent', async () => {
  const before = await without();
  const { session } = before.open('one');
  before.send(session, 'two');
  await before.sessions.close();
  // Once more without one changes nothing.
  const between = await without({ in: before.folder });
  await between.sessions.close();

  const { watched, starts } = watchedAgent(agent);
  const box = await runningBox(watched, { in: before.folder });
  await box.turns(session, 2);
  const answers = (): string[] => box.bodies('msg.agent', session).map(({ text }) => text);
  expect(answers()).toEqual(['re: one', 're: two']);
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
  expect(box.store.queue(session)).toEqual([]);
  expect(starts).toHaveLength(1);
  await box.sessions.close();

  const later = await runningBox(watched, { in: before.folder });
  later.sessions.look();
  later.send(session, 'three');
  await later.turns(session, 3);
  expect(answers()).toEqual(['re: one', 're: two', 're: three']);
});

// Starts without an agent, with this in the log about a session with one message that waits.
const againWith = async (
  about: (session: string, id: string) => Draft | Draft[],
): Promise<{ box: RunningBox; session: string; count: number; ended: string[] }> => {
  const before = await without();
  const { session } = before.open('one');
  const [first] = before.store.queue(session);
  const state = { run: 'finished', why: null };
  before.store.append([
    { kind: 'session.state', session, term: 1, body: state },
    ...[about(session, first?.body.id ?? '')].flat(),
  ]);
  const count = before.written(session).length;
  await before.sessions.close();
  const ended: string[] = [];
  const endLeftovers = (of: string): Promise<void> => {
    ended.push(of);
    return Promise.resolve();
  };
  return { box: await without({ in: before.folder, endLeftovers }), session, count, ended };
};

const state = (session: string, body: object): Draft => ({
  kind: 'session.state',
  session,
  term: 1,
  body: { why: null, ...body },
});

const another = 'A'.repeat(22);
const background = [{ id: another, title: 'a server', since: 1 }];

// With how often what is left of it is ended: that of another box's is not this one's to end.
test.each<[string, number, Parameters<typeof againWith>[0]]>([
  ['deleted', 1, (session) => ({ kind: 'session.deleted', session, body: { deleted: true } })],
  [
    'of another box',
    0,
    (session) => ({
      kind: 'session.owner',
      session,
      term: 2,
      body: { box: another, how: 'handed', position: { log: `${another}.one`, seq: 1 } },
    }),
  ],
  ['held', 1, (session, id) => drafts.queued(session, id, { status: 'held' })],
])('a session that is %s is left as it is', async (_, ends, about) => {
  const { box, session, count, ended } = await againWith(about);
  box.sessions.look();
  expect(ended).toHaveLength(ends);
  expect(box.written(session)).toHaveLength(count);
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
});

test('a session of an agent that Flux does not know any more says so too', async () => {
  const before = await againWith((of) => drafts.titled(of, 'A title'));
  before.box.store.append([
    {
      kind: 'session.state',
      session: before.session,
      term: 1,
      body: { run: 'finished', why: null },
    },
  ]);
  await before.box.sessions.close();
  const box = await without({ in: before.box.folder, agents: new Map() });
  expect(box.state(before.session)).toMatchObject({ run: 'needs_you', why: 'no_agent' });
});

test('a turn that was open when fluxd was killed does not look as if it went on', async () => {
  const slow = scriptedAgent(() => [{ do: 'wait', until: new Promise(() => {}) }]);
  const before = await runningBox(slow);
  const { session, id } = before.open('one');
  await before.running(session);
  await before.sessions.close();
  const between = await without({ in: before.folder });
  expect(between.state(session)).toMatchObject({ run: 'needs_you', why: 'no_agent' });
  await between.sessions.close();

  const box = await runningBox(agent, { in: before.folder });
  await box.until(() => box.bodies('turn.ended', session).some(({ how }) => how === 'finished'));
  expect(box.bodies('turn.ended', session).filter(({ read }) => read.includes(id))).toHaveLength(1);
});

test('what an earlier fluxd left running of it is ended all the same, once', async () => {
  const slow = scriptedAgent(() => [{ do: 'wait', until: new Promise(() => {}) }]);
  const before = await runningBox(slow);
  const { session } = before.open('one');
  await before.running(session);
  await before.sessions.close();
  const ended: string[] = [];
  const { promise, resolve } = Promise.withResolvers<void>();
  const endLeftovers = (of: string): Promise<void> => {
    ended.push(of);
    return promise;
  };
  const box = await without({ in: before.folder, endLeftovers });
  box.send(session, 'two');
  box.sessions.look();
  expect(ended).toEqual([session]);
  // Fluxd does not end in the middle of it.
  let isOver = false;
  const closing = (async (): Promise<void> => {
    await box.sessions.close();
    isOver = true;
  })();
  await round();
  expect(isOver).toBe(false);
  resolve();
  await closing;
  expect(box.troubles).toEqual([]);
});

test('if that does not work it is said, and the session still says why it waits', async () => {
  const error = new Error('made up');
  const box = await without({ endLeftovers: () => Promise.reject(error) });
  const { session } = box.open('one');
  await box.until(() => box.troubles.length > 0);
  expect(box.troubles).toEqual([error]);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'no_agent' });
});

test('it is then tried again until it works, but not more often than every 30 seconds', async () => {
  const endLeftovers = vi.fn<(session: string) => Promise<void>>(() => Promise.resolve());
  endLeftovers.mockRejectedValueOnce(new Error('made up'));
  endLeftovers.mockRejectedValueOnce(new Error('made up'));
  let time = 1000;
  const box = await without({ endLeftovers, now: () => time });
  const { session } = box.open('one');
  // How often it was tried in all, once this much more time has gone by.
  const triesAfter = async (more: number): Promise<number> => {
    time += more;
    box.sessions.look();
    await round();
    return endLeftovers.mock.calls.length;
  };
  expect(await triesAfter(0)).toBe(1);
  // Every entry brings a look, and each try reads all processes of the box.
  expect(await triesAfter(29_999)).toBe(1);
  expect(await triesAfter(1)).toBe(2);
  expect(await triesAfter(29_999)).toBe(2);
  // A clock that was set back holds nothing up.
  expect(await triesAfter(-40_000)).toBe(3);
  expect(await triesAfter(60_000)).toBe(3);
  expect(endLeftovers).toHaveBeenLastCalledWith(session);
  expect(box.troubles).toHaveLength(2);
});

test('what was ended that way is not listed as running any more, and a note says so', async () => {
  const before = await without();
  const { session, id } = before.open('one');
  await before.sessions.close();
  before.store.append([
    drafts.queued(session, id, { status: 'removed', message: null }),
    state(session, { run: 'finished', background }),
  ]);
  const { promise, resolve } = Promise.withResolvers<void>();
  const box = await without({ in: before.folder, endLeftovers: () => promise });
  // It runs until it is ended.
  expect(box.state(session)?.background).toHaveLength(1);
  resolve();
  await round();
  // Its agent is to hear of that, and nothing here runs it.
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'no_agent', background: null });
  expect(box.queue(session)).toMatchObject([{ from: 'flux', status: 'waiting' }]);
  expect(box.bodies('note', session)).toMatchObject([
    { text: expect.stringContaining('a server') },
  ]);
});

test('nor is anything written if the session went to another box meanwhile', async () => {
  const before = await without();
  const { session } = before.open('one');
  await before.sessions.close();
  before.store.append([state(session, { run: 'needs_you', why: 'no_agent', background })]);
  const { promise, resolve } = Promise.withResolvers<void>();
  const box = await without({ in: before.folder, endLeftovers: () => promise });
  const position = { log: `${another}.one`, seq: 1 };
  const body = { box: another, how: 'handed', position };
  box.store.append([{ kind: 'session.owner', session, term: 2, body }]);
  const count = box.written(session).length;
  resolve();
  await round();
  expect(box.written(session)).toHaveLength(count);
});

test('with a turn left open the list stays, so that the agent is told what it lost', async () => {
  const slow = scriptedAgent(() => [say('starting'), { do: 'wait', until: new Promise(() => {}) }]);
  const before = await runningBox(slow);
  const { session, id } = before.open('one');
  await before.until(() => before.bodies('msg.agent', session).length > 0);
  before.store.append([state(session, { ...before.state(session), background })]);
  await before.sessions.close();
  const between = await without({ in: before.folder });
  await round();
  expect(between.state(session)?.background).toHaveLength(1);
  await between.sessions.close();

  const read = { read: new Set([id]), doubtful: false };
  const box = await runningBox(
    { ...agent, history: () => Promise.resolve(read) },
    { in: before.folder },
  );
  const told = (): string[] =>
    box
      .bodies('msg.user', session)
      .filter(({ from }) => from === 'flux')
      .map(({ text }) => text);
  await box.until(() => told().length > 0);
  expect(told()).toEqual([expect.stringContaining('ended with it: a server')]);
  expect(box.state(session)?.background).toBeNull();
});

test('of a deleted session nothing more is written then', async () => {
  const { box, session, count } = await againWith((of) => [
    state(of, { run: 'finished', background }),
    { kind: 'session.deleted', session: of, body: { deleted: true } },
  ]);
  await round();
  expect(box.written(session)).toHaveLength(count);
});

test.each<[string, (session: string, id: string) => Draft[]]>([
  [
    'a turn that the agent opened by itself',
    (session, id) => [
      drafts.queued(session, id, { status: 'removed', message: null }),
      state(session, {
        background,
        run: 'working',
        doing: 'turn',
        turn: { id: 't', openedBy: 'agent' },
      }),
    ],
  ],
  [
    'a message that the agent still had',
    (session, id) => [
      drafts.queued(session, id, { status: 'given', turn: 't', message: null }),
      {
        kind: 'msg.user',
        session,
        term: 1,
        body: { id, text: 'one', from: 'operator', turn: 't' },
      },
      state(session, { background, run: 'finished' }),
    ],
  ],
])('nor does %s, with nothing that waits', async (_, left) => {
  const before = await without();
  const { session, id } = before.open('one');
  await before.sessions.close();
  before.store.append(left(session, id));
  const box = await without({ in: before.folder });
  await round();
  expect(box.queue(session)).toEqual([]);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'no_agent' });
  // Whoever closes it names to the agent what is gone.
  expect(box.state(session)?.background).toEqual(background);
});

test('an agent that Flux does not know is refused as before', async () => {
  const box = await without();
  const { id } = box.open('one', { agent: 'other' });
  expect(box.result(id)).toEqual({ id, state: 'refused', code: 'unsupported' });
  expect(box.store.values('session.created')).toEqual([]);
});
