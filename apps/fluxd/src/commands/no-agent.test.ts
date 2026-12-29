import { expect, test } from 'vitest';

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
  about: (session: string, id: string) => Draft,
): Promise<{ box: RunningBox; session: string; count: number }> => {
  const before = await without();
  const { session } = before.open('one');
  const [first] = before.store.queue(session);
  const state = { run: 'finished', why: null };
  before.store.append([
    { kind: 'session.state', session, term: 1, body: state },
    about(session, first?.body.id ?? ''),
  ]);
  const count = before.written(session).length;
  await before.sessions.close();
  return { box: await without({ in: before.folder }), session, count };
};

const another = 'A'.repeat(22);

test.each<[string, Parameters<typeof againWith>[0]]>([
  ['deleted', (session) => ({ kind: 'session.deleted', session, body: { deleted: true } })],
  [
    'of another box',
    (session) => ({
      kind: 'session.owner',
      session,
      term: 2,
      body: { box: another, how: 'handed', position: { log: `${another}.one`, seq: 1 } },
    }),
  ],
  ['held', (session, id) => drafts.queued(session, id, { status: 'held' })],
])('a session that is %s is left as it is', async (_, about) => {
  const { box, session, count } = await againWith(about);
  box.sessions.look();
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

const state = (session: string, body: object): Draft => ({
  kind: 'session.state',
  session,
  term: 1,
  body: { why: null, ...body },
});

test.each<[string, (session: string, id: string) => Draft[]]>([
  [
    'a turn that the agent opened by itself',
    (session, id) => [
      drafts.queued(session, id, { status: 'removed', message: null }),
      state(session, { run: 'working', doing: 'turn', turn: { id: 't', openedBy: 'agent' } }),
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
      state(session, { run: 'finished' }),
    ],
  ],
])('nor does %s, with nothing that waits', async (_, left) => {
  const before = await without();
  const { session, id } = before.open('one');
  await before.sessions.close();
  before.store.append(left(session, id));
  const box = await without({ in: before.folder });
  expect(box.queue(session)).toEqual([]);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'no_agent' });
});

test('an agent that Flux does not know is refused as before', async () => {
  const box = await without();
  const { id } = box.open('one', { agent: 'other' });
  expect(box.result(id)).toEqual({ id, state: 'refused', code: 'unsupported' });
  expect(box.store.values('session.created')).toEqual([]);
});
