// @full-writes
import { expect, test } from 'vitest';

import { bell } from '../../test/bell.ts';
import { byText } from '../../test/by-text.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { never, say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { watchedAgent, withHistory } from '../../test/watched-agent.ts';
import type { AgentEvent } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const WORK = '00000000-0000-4000-8000-000000000001';
const opened: AgentEvent = { kind: 'turn-opened', by: 'message' };
const none = async (): Promise<undefined> => {};
const endLeftovers = (): Promise<never> => Promise.reject(new Error('It does not end.'));
const died: AgentEvent = { kind: 'exited', how: 'died', reason: 'made up' };
const slow = byText({ hello: [say('I begin.'), { do: 'wait', until: never }] });

test('a turn that a Stop was ending is written as stopped, and nothing goes on', async () => {
  const agent = scriptedAgent(slow, { stop: () => never });
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  const turn = await box.running(session);
  const second = box.send(session, 'second');
  const command = box.command('session.stop', { turn }, { to: session });
  await box.sessions.close();
  const again = await runningBox(agent, { in: box.folder });
  await again.turns(session, 1);
  expect(again.bodies('turn.ended', session)).toMatchObject([{ turn, how: 'stopped', read: [id] }]);
  expect(again.state(session)).toMatchObject({ run: 'finished', why: null });
  expect(again.queue(session)).toMatchObject([{ id: second, status: 'held' }]);
  // What it had started is not known any more, so it does not say 0.
  expect(again.bodies('turn.ended', session)[0]).not.toHaveProperty('tools');
  const results = again.bodies('command.result').filter((one) => one.id === command);
  expect(results).toMatchObject([{ state: 'started' }, { state: 'failed', code: 'interrupted' }]);
});

test.each([
  ['cannot be understood', () => Promise.resolve({ read: new Set<string>(), doubtful: true })],
  ['cannot be looked at', () => Promise.reject(new Error('made up'))],
  ['is not there, and it had said something', none],
])('if the history %s after that, nothing is given again', async (_, history) => {
  const agent = scriptedAgent(slow);
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  await box.sessions.close();
  const hand = handAgent();
  const again = await runningBox({ ...hand.agent, history }, { in: box.folder });
  await again.turns(session, 1);
  expect(again.bodies('turn.ended', session)).toMatchObject([
    { how: 'cut', read: [], unsure: [id] },
  ]);
  expect(again.state(session)).toMatchObject({ run: 'needs_you', why: 'cut' });
  await again.sessions.close();
  // It is settled for good, so the next fluxd does not close it once more.
  const third = await runningBox(hand.agent, { in: box.folder });
  const more = third.send(session, 'more');
  await hand.gave(1);
  expect(hand.given.map((one) => one.id)).toEqual([more]);
  expect(third.bodies('turn.ended', session)).toHaveLength(1);
});

test('a history that is gone, though a turn had ended in it, says nothing of the message', async () => {
  const hand = handAgent();
  const box = await runningBox(hand.agent);
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell(opened, ended([id]));
  const second = box.send(session, 'second');
  await hand.gave(2);
  await box.sessions.close();
  const next = handAgent();
  const again = await runningBox(withHistory(next.agent, none), { in: box.folder });
  await again.turns(session, 2);
  expect(again.bodies('turn.ended', session)[1]).toMatchObject({ how: 'cut', unsure: [second] });
});

test('a message that the agent held between two turns is given again', async () => {
  const hand = handAgent();
  const box = await runningBox(hand.agent);
  const { session, id } = box.open('hello');
  await hand.gave(1);
  // It came too late for that turn.
  hand.tell({ kind: 'turn-opened', by: 'agent' }, ended([]));
  await box.sessions.close();
  expect(box.state(session)?.doing).toBe('none');
  const next = handAgent();
  await runningBox(next.agent, { in: box.folder });
  await next.gave(1);
  expect(next.given).toEqual([{ id, text: 'hello', pictures: [] }]);
});

test('work that was left running is told as ended, though no turn was cut', async () => {
  const agent = scriptedAgent(
    byText({ hello: [{ do: 'background', id: WORK, until: never, reply: [] }] }),
  );
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  await box.sessions.close();
  const asked: string[] = [];
  const again = await runningBox(agent, {
    in: box.folder,
    endLeftovers: (one) => {
      asked.push(one);
      return Promise.resolve();
    },
  });
  await again.until(() => again.state(session)?.background === null);
  expect(again.bodies('note', session)).toMatchObject([{ text: expect.stringContaining(WORK) }]);
  expect(again.bodies('turn.ended', session)).toHaveLength(1);
  expect(asked).toEqual([session]);
});

test('the history is looked at, and an agent started, only once all of before is ended', async () => {
  const agent = scriptedAgent(slow);
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  await box.sessions.close();
  const gone = Promise.withResolvers<void>();
  const steps: string[] = [];
  const hand = handAgent();
  const again = await runningBox(
    {
      ...hand.agent,
      history: (place) => {
        steps.push('looked');
        return agent.history(place);
      },
    },
    {
      in: box.folder,
      endLeftovers: async () => {
        await gone.promise;
        steps.push('gone');
      },
    },
  );
  again.sessions.look();
  gone.resolve();
  await hand.gave(1);
  expect(steps.slice(0, 2)).toEqual(['gone', 'looked']);
  expect(hand.given[0]?.text).toContain('fluxd was ended');
});

test('while something of before cannot be ended, no agent is started and the person hears why', async () => {
  const hand = handAgent();
  const box = await runningBox(hand.agent, { endLeftovers });
  const { session, id } = box.open('hello');
  await box.turns(session, 1);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'failed' });
  expect(box.bodies('note', session)).toEqual([{ text: 'It does not end.' }]);
  expect(box.queue(session)).toMatchObject([{ id, status: 'held' }]);
  expect(hand.given).toEqual([]);
});

test('what an agent leaves behind is ended as soon as it is gone, each time', async () => {
  let looks = 0;
  const { ring, until } = bell();
  const hand = handAgent();
  const box = await runningBox(hand.agent, {
    endLeftovers: () => {
      looks += 1;
      ring();
      return Promise.resolve();
    },
  });
  const { session, id } = box.open('hello');
  await hand.gave(1);
  expect(looks).toBe(1);
  hand.tell(opened, ended([id]), died);
  await until(() => looks === 2);
  box.send(session, 'more');
  await hand.gave(2);
  hand.tell(died);
  await until(() => looks === 3);
});

test('nor does the history count while an agent of before may still write in it', async () => {
  const box = await runningBox(scriptedAgent(slow));
  const { session, id } = box.open('hello');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  await box.sessions.close();
  const nothing = { read: new Set<string>(), doubtful: false };
  const agent = { ...handAgent().agent, history: () => Promise.resolve(nothing) };
  const again = await runningBox(agent, { in: box.folder, endLeftovers });
  await again.turns(session, 1);
  expect(again.bodies('turn.ended', session)).toMatchObject([{ how: 'cut', unsure: [id] }]);
});

test('every agent has the mark of its session, by which it is found again', async () => {
  const { watched, starts } = watchedAgent(scriptedAgent(() => []));
  const box = await runningBox(watched);
  const { session } = box.open('hello');
  await box.turns(session, 1);
  expect(starts[0]?.env).toEqual({ FLUXD_SESSION: session, XPC_SERVICE_NAME: '0' });
});

test('on a full disk it is put right once there is room', async () => {
  const agent = scriptedAgent(slow);
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  await box.sessions.close();
  const disk = fullDisk((kinds) => kinds.includes('turn.ended'));
  const again = await runningBox(agent, { in: box.folder, around: disk.around });
  await again.until(() => again.troubles.length > 0);
  expect(again.state(session)?.doing).toBe('turn');
  disk.full = false;
  again.sessions.look();
  await again.turns(session, 2);
  expect(again.bodies('turn.ended', session)).toMatchObject([{ how: 'cut' }, { how: 'finished' }]);
});

test('a session deleted with its turn open is stopped, and does not go on', async () => {
  const agent = scriptedAgent(slow);
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  await box.sessions.close();
  box.store.append([{ kind: 'session.deleted', session, body: { deleted: true } }]);
  const again = await runningBox(agent, { in: box.folder });
  await again.turns(session, 1);
  expect(again.bodies('turn.ended', session)).toMatchObject([{ how: 'stopped' }]);
  await again.sessions.close();
  expect(again.bodies('msg.user', session)).toHaveLength(1);
});
