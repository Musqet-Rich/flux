import { expect, test } from 'vitest';

import { say } from '../../test/running-agent.ts';
import { waits } from '../../test/paying-box.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { watchedAgent } from '../../test/watched-agent.ts';
import type { Agent, AgentStart, SignInFound } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const { subscription, api, key, and, answer, pick, idOf } = signIns;
const none = { beside: [] };

// Its first start waits for `go`.
const slowStart = (agent: Agent): { agent: Agent; begun: Promise<void>; go: () => void } => {
  const [begun, go] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const start: Agent['start'] = async (options) => {
    begun.resolve();
    await go.promise;
    return agent.start(options);
  };
  return { agent: { ...agent, start }, begun: begun.promise, go: go.resolve };
};

test('a yes taken back while the agent starts: that one gets no message', async () => {
  const { watched, starts, running } = watchedAgent(
    scriptedAgent(() => [say('Done.')], { signIn: () => and(key) }),
  );
  const { agent, begun, go } = slowStart(watched);
  const box = await runningBox(agent);
  const { session, id } = box.open('one');
  await waits(box, session, 'sign_in');
  const asked = answer(box, session, 'use');
  box.sessions.look();
  await begun;
  answer(box, session, 'picked', asked);
  box.sessions.look();
  go();
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session)).toMatchObject([
    { how: 'failed', read: [] },
    { how: 'finished', read: [id], account: idOf(subscription) },
  ]);
  expect(box.bodies('msg.agent', session)).toHaveLength(1);
  expect(starts.map(({ agreed }) => agreed)).toEqual([{ pays: key, beside: [] }, none]);
  expect(running()).toBe(1);
  expect(box.bodies('note', session)[0]?.text).toContain('Who pays was changed');
});

test('so it is for an account that costs money for each turn, and is not picked any more', async () => {
  const { watched, running } = watchedAgent(
    scriptedAgent(() => [say('Done.')], { signIn: () => api }),
  );
  const { agent, begun, go } = slowStart(watched);
  const box = await runningBox(agent);
  pick(box, idOf(api));
  const { session } = box.open('one');
  await begun;
  pick(box, null);
  box.sessions.look();
  go();
  await waits(box, session, 'no_account');
  expect(box.bodies('msg.agent', session)).toEqual([]);
  expect(running()).toBe(0);
});

test('a Stop meanwhile is a Stop, and the message is held', async () => {
  const { agent, begun, go } = slowStart(scriptedAgent(() => [], { signIn: () => and(key) }));
  const box = await runningBox(agent);
  const { session } = box.open('one');
  await waits(box, session, 'sign_in');
  const asked = answer(box, session, 'use');
  box.sessions.look();
  await begun;
  answer(box, session, 'picked', asked);
  box.command('session.stop', { turn: await box.running(session) }, { to: session });
  go();
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'stopped' }]);
  expect(box.queue(session)).toMatchObject([{ status: 'held' }]);
});

// The end of its first process waits for `gone`.
const slowEnd = (agent: Agent): { agent: Agent; ending: Promise<void>; gone: () => void } => {
  const [ending, gone] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const waiting = [gone.promise].values();
  const start: Agent['start'] = async (options) => {
    const session = await agent.start(options);
    const inner = session.end.bind(session);
    return Object.assign(session, {
      end: async (): Promise<void> => {
        ending.resolve();
        await waiting.next().value;
        await inner();
      },
    });
  };
  return { agent: { ...agent, start }, ending: ending.promise, gone: gone.resolve };
};

// The second turn has to start an agent anew, with a yes that is taken back by then.
const takenBack = async (): Promise<{
  box: RunningBox;
  session: string;
  starts: readonly AgentStart[];
  gone: () => void;
}> => {
  let found: SignInFound = subscription;
  const { watched, starts } = watchedAgent(
    scriptedAgent(() => [say('Done.')], { signIn: () => found }),
  );
  const { agent, ending, gone } = slowEnd(watched);
  const box = await runningBox(agent);
  const { session } = box.open('one');
  await box.turns(session, 1);
  found = and(key);
  box.send(session, 'two');
  await waits(box, session, 'sign_in');
  const asked = answer(box, session, 'use');
  box.sessions.look();
  await ending;
  answer(box, session, 'picked', asked);
  box.sessions.look();
  return { box, session, starts, gone };
};

test('taken back while the process before it ends, none is started with that yes', async () => {
  const { box, session, starts, gone } = await takenBack();
  gone();
  await box.turns(session, 3);
  expect(starts.map(({ agreed }) => agreed)).toEqual([none, none]);
  expect(box.bodies('turn.ended', session)[2]).toMatchObject({
    how: 'finished',
    account: idOf(subscription),
  });
});

test('with a Stop as well, none is started at all', async () => {
  const { box, session, starts, gone } = await takenBack();
  box.command('session.stop', { turn: await box.running(session) }, { to: session });
  gone();
  await box.turns(session, 2);
  expect(starts).toHaveLength(1);
  expect(box.bodies('turn.ended', session)[1]).toMatchObject({ how: 'stopped' });
  expect(box.queue(session)).toMatchObject([{ status: 'held' }]);
});

test('taken back while something of before still ends, none is started with that yes', async () => {
  const [ending, gone] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const { watched, starts } = watchedAgent(scriptedAgent(() => [], { signIn: () => and(key) }));
  const box = await runningBox(watched, {
    endLeftovers: () => {
      ending.resolve();
      return gone.promise;
    },
  });
  const { session } = box.open('one');
  await waits(box, session, 'sign_in');
  const asked = answer(box, session, 'use');
  box.sessions.look();
  await ending.promise;
  answer(box, session, 'picked', asked);
  gone.resolve();
  await box.turns(session, 2);
  expect(starts.map(({ agreed }) => agreed)).toEqual([none]);
});
