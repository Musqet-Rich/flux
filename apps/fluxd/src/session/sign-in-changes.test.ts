// @full-writes
import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { changingAgent, payingBox, waits } from '../../test/paying-box.ts';
import { never, say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import { watchedAgent } from '../../test/watched-agent.ts';
import type { SignInFound } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const { subscription, key, managed, and, answer, pick } = signIns;
const MINUTE = 60_000;

const limit = { how: 'out', why: 'limit', reason: 'No more.' } as const;

test.each([
  [
    'at the time the agent gave',
    { ...limit, resetsAt: 1000 + 60 * MINUTE },
    60,
    1000 + 60 * MINUTE,
  ],
  ['not too soon', { ...limit, resetsAt: 0 }, 5, null],
  ['after half an hour if it gave none', limit, 30, null],
  ['also if its payment was refused', { ...limit, why: 'billing' }, 30, null],
] as const)('an account that ran out is tried again %s', async (_, as, minutes, resets) => {
  const ends = [{ do: 'end-turn', as } as const];
  const { box, pass, looks } = await payingBox(subscription, () => ends.splice(0));
  const { session } = box.open('one');
  await box.turns(session, 1);
  expect(box.store.values('account.state')[0]?.body).toMatchObject({
    outUntil: 1000 + minutes * MINUTE,
    out: { why: as.why, resets },
  });
  // Other sessions do not try it either.
  const other = box.open('other').session;
  await waits(box, other, 'no_account');
  box.send(session, 'two');
  await box.until(() => looks() === 3);
  pass(minutes * MINUTE);
  box.sessions.look();
  await Promise.all([box.turns(session, 2), box.turns(other, 1)]);
  expect(box.store.values('account.state')[0]?.body).toMatchObject({ outUntil: null, out: null });
});

test('picking an account that ran out tries it at once', async () => {
  const ends = [{ do: 'end-turn', as: limit } as const];
  const { box } = await payingBox(subscription, () => ends.splice(0));
  const { session } = box.open('one');
  await box.turns(session, 1);
  box.send(session, 'two');
  await waits(box, session, 'no_account');
  pick(box, signIns.idOf(subscription));
  box.sessions.look();
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session)[1]?.how).toBe('finished');
});

test('a key that was refused is asked about again, although it was agreed to', async () => {
  const ends = [{ do: 'end-turn', as: { ...limit, why: 'billing' } } as const];
  const { box, starts } = await payingBox(and(key), () => ends.splice(0));
  const { session } = box.open('one');
  await waits(box, session, 'sign_in');
  const asked = box.state(session)?.foundSignIns;
  answer(box, session, 'use');
  box.sessions.look();
  await box.turns(session, 1);
  expect(box.state(session)).toMatchObject({
    run: 'needs_you',
    why: 'sign_in',
    foundSignIns: asked,
  });
  box.send(session, 'two');
  await box.sessions.close();
  expect(starts).toHaveLength(1);
  expect(box.bodies('msg.user', session)).toHaveLength(1);
});

test('answered anew, a key that was refused is used again', async () => {
  const ends = [{ do: 'end-turn', as: { ...limit, why: 'signed-out' } } as const];
  const { box } = await payingBox(and(key), () => ends.splice(0));
  const { session } = box.open('one');
  await waits(box, session, 'sign_in');
  answer(box, session, 'use');
  box.sessions.look();
  await box.turns(session, 1);
  box.send(session, 'two');
  answer(box, session, 'use');
  box.sessions.look();
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'out' }, { how: 'finished' }]);
});

test('the service is tried again only after a while, and no account is blamed', async () => {
  const ends = [{ do: 'end-turn', as: { ...limit, why: 'service' } } as const];
  const { box, looks, pass } = await payingBox(subscription, () => ends.splice(0));
  const { session } = box.open('one');
  await box.turns(session, 1);
  box.send(session, 'two');
  expect(looks()).toBe(1);
  expect(box.bodies('account.state')).toHaveLength(1);
  pass(5 * MINUTE);
  box.sessions.look();
  await box.turns(session, 2);
});

test('an agent that runs is ended before anything is sent when managed settings turn up', async () => {
  const { box, finds, running } = await payingBox(
    subscription,
    byText({ one: [{ do: 'background', id: 'work', until: never, reply: [] }] }),
  );
  const { session } = box.open('one');
  await box.turns(session, 1);
  expect(running()).toBe(1);
  finds(and(managed));
  box.send(session, 'two');
  await waits(box, session, 'sign_in');
  expect(running()).toBe(0);
  expect(box.state(session)?.background).toBeNull();
});

test('an agent goes on running while it is only asked about a key', async () => {
  const { box, finds, running } = await payingBox(subscription);
  const { session } = box.open('one');
  await box.turns(session, 1);
  finds(and(key));
  box.send(session, 'two');
  await waits(box, session, 'sign_in');
  expect(running()).toBe(1);
});

test('once something else was agreed to the agent is started again, and says what was lost', async () => {
  const { box, finds, starts, running } = await payingBox(
    subscription,
    byText({ one: [{ do: 'background', id: 'work', until: never, reply: [] }], two: [say('Hi.')] }),
  );
  const { session } = box.open('one');
  await box.turns(session, 1);
  finds(and(key));
  box.send(session, 'two');
  await waits(box, session, 'sign_in');
  answer(box, session, 'use');
  box.sessions.look();
  await box.turns(session, 2);
  expect(starts).toMatchObject([{ resume: false }, { resume: true, agreed: { pays: key } }]);
  expect(running()).toBe(1);
  expect(box.state(session)?.background).toBeNull();
  expect(box.bodies('note', session)[0]?.text).toContain('work');
});

test.each([
  ['once is looked at again', (attempt: number) => attempt === 1, 'finished', []],
  ['each time is left to the person', () => true, 'needs_you', [{ status: 'held' }]],
])('a sign-in that changes before the start %s', async (_, isChanged, run, queue) => {
  const agent = changingAgent(isChanged);
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await waits(box, session, 'sign_in');
  answer(box, session, 'use');
  box.sessions.look();
  await box.turns(session, 2);
  expect(agent.tries()).toBe(2);
  expect(box.state(session)?.run).toBe(run);
  expect(box.queue(session)).toMatchObject(queue);
  // By the name of the setting and its file.
  expect(box.bodies('note', session)[0]?.text).toBe(
    'A_KEY is not as it was agreed (/work/settings.json)',
  );
});

test('after a good start, a sign-in that changes once more is looked at again too', async () => {
  const lives = [[{ do: 'crash' } as const], []].values();
  const agent = changingAgent(
    (attempt) => attempt % 2 === 1,
    () => lives.next().value as [],
  );
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await waits(box, session, 'sign_in');
  answer(box, session, 'use');
  box.sessions.look();
  // The third start is for telling it to carry on.
  await box.turns(session, 4);
  expect(box.bodies('turn.ended', session).map(({ how }) => how)).toEqual([
    'failed',
    'cut',
    'failed',
    'finished',
  ]);
});

test('a session deleted while who pays is looked at starts nothing', async () => {
  const looking = Promise.withResolvers<SignInFound>();
  const agent = { ...scriptedAgent(() => []), signIn: () => looking.promise };
  const { watched, starts } = watchedAgent(agent);
  const box = await runningBox(watched);
  const { session } = box.open('hello');
  box.store.append([{ kind: 'session.deleted', session, body: { deleted: true } }]);
  box.sessions.look();
  looking.resolve(subscription);
  await box.sessions.close();
  expect(starts).toEqual([]);
  expect(box.queue(session)).toMatchObject([{ status: 'held' }]);
});

test('closing while who pays is looked at starts and writes nothing', async () => {
  const looking = Promise.withResolvers<SignInFound>();
  const agent = { ...scriptedAgent(() => []), signIn: () => looking.promise };
  const { watched, starts } = watchedAgent(agent);
  const box = await runningBox(watched);
  const { session } = box.open('hello');
  const before = box.written(session);
  const closed = box.sessions.close();
  looking.resolve(subscription);
  await closed;
  expect(starts).toEqual([]);
  expect(box.written(session)).toEqual(before);
});
