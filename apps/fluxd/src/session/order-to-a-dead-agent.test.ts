import { expect, test } from 'vitest';

import { drafts } from '../../test/drafts.ts';
import { type ManagedIn, managedIn, obeys } from '../../test/managed-in.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import type { Agent } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import { whoStopped } from '../team/who-stopped.ts';

// An agent that does not even begin, so it reads nothing of what it is sent. Whoever sent that is to hear of it
// (6-director, 2).

const cannot = new Error('It cannot be started.');
const dead = { ...scriptedAgent(obeys), start: () => Promise.reject(cannot) };
const again = 'failed_again operator';

interface Failing extends ManagedIn {
  readonly box: RunningBox;
  // What Flux has it go on with by itself, until that has failed as well.
  readonly byFlux: (id: string, box?: RunningBox) => Promise<void>;
  // What was told since three of its turns had failed.
  readonly since: (box?: RunningBox) => string[];
}

const failing = async (agent: Agent = dead): Promise<Failing> => {
  const box = await runningBox(agent);
  const its = managedIn(box);
  const { session, orderAll, told } = its;
  await orderAll('one', 'two', 'three');
  expect(told()).toEqual(['failed manager', 'failed manager', again]);
  const byFlux = async (id: string, at = box): Promise<void> => {
    const { length } = at.bodies('turn.ended', session);
    const item = { from: 'flux', what: 'carry_on', mode: 'steer', message: { text: id } };
    at.store.append([drafts.queued(session, id, item)]);
    at.sessions.poke(session);
    await at.turns(session, length + 1);
  };
  return { ...its, box, byFlux, since: (at) => told(at).slice(3) };
};

type Send = (its: Failing) => string;
const byApp: Send = ({ box, session }) => box.send(session, 'from the operator');
const byLead: Send = ({ order }) => order('from its Lead');

test.each([
  ['the operator', byApp],
  ['another session', byLead],
])('what %s sends then fails unread, and is told once', async (_, send) => {
  const its = await failing();
  const { box, session, since, byFlux } = its;
  const id = send(its);
  await box.turns(session, 4);
  expect(box.bodies('turn.ended', session).at(-1)).toMatchObject({ how: 'failed', read: [] });
  expect(box.queue(session).find((one) => one.id === id)?.status).toBe('held');
  expect(since()).toEqual([again]);
  await byFlux('once-more');
  await byFlux('and-again');
  expect(since()).toEqual([again]);
  send(its);
  await box.turns(session, 7);
  expect(since()).toEqual([again, again]);
});

test('what is held and then sent once more by "Send now" is told of as well', async () => {
  const { box, session, order, since, byFlux } = await failing();
  const message = order('four');
  await box.turns(session, 4);
  box.command('queue.now', { message }, { to: session });
  await box.turns(session, 5);
  expect(since()).toEqual([again, again]);
  await byFlux('go-on');
  expect(since()).toEqual([again, again]);
});

test('nobody is told while nobody sends it anything to do', async () => {
  const { box, session, lead, since, byFlux } = await failing();
  await byFlux('go-on');
  const message = { text: 'only to know' };
  const args = { message, mode: 'queue', onlyToKnow: true } as const;
  box.command('session.send', args, { to: session, by: `session:${lead}`, term: 1 });
  await byFlux('go-on-again');
  expect(since()).toEqual([]);
});

// It takes its time over the fourth start, and then that fails as well.
const slow = (): { agent: Agent; fail: () => void } => {
  const { promise, reject } = Promise.withResolvers<never>();
  let starts = 0;
  const start = (): Promise<never> => {
    starts += 1;
    return starts === 4 ? promise : Promise.reject(cannot);
  };
  return {
    agent: { ...dead, start },
    fail: () => {
      reject(cannot);
    },
  };
};

test("an order that was taken back in time is nobody's to hear of", async () => {
  const { agent, fail } = slow();
  const { box, session, order, since, byFlux } = await failing(agent);
  const over = byFlux('go-on');
  await box.running(session);
  const id = order('four');
  box.command('queue.remove', { message: id }, { to: session });
  expect(box.store.queueItem(session, id)?.body.status).toBe('removed');
  fail();
  await over;
  expect(since()).toEqual([]);
});

test('what the operator stopped is told as stopped, and no more after that', async () => {
  const { agent, fail } = slow();
  const { box, session, order, stops, since, byFlux } = await failing(agent);
  const id = order('four');
  await box.running(session);
  expect(stops.operator()).toBe('started');
  fail();
  await box.turns(session, 4);
  expect(since()).toEqual(['stopped none']);
  expect(box.queue(session).find((one) => one.id === id)?.status).toBe('held');
  expect(whoStopped(box.store, session)).toMatchObject({ did: 'stopped', by: 'operator' });
  await byFlux('go-on');
  expect(since()).toEqual(['stopped none']);
});

test('another fluxd tells the same, and nothing twice', async () => {
  const { box, session, lead, since, byFlux } = await failing();
  await box.sessions.close();
  const next = await runningBox(dead, { in: box.folder });
  await byFlux('go-on', next);
  expect(since(next)).toEqual([]);
  const order = { message: { text: 'four' }, mode: 'queue' } as const;
  next.command('session.send', order, { to: session, by: `session:${lead}`, term: 1 });
  await next.turns(session, 5);
  expect(since(next)).toEqual([again]);
  await next.sessions.close();
  const last = await runningBox(dead, { in: box.folder });
  await byFlux('go-on-once-more', last);
  expect(since(last)).toEqual([again]);
});
