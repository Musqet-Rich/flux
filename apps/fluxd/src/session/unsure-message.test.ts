// @full-writes
import { expect, test } from 'vitest';

import { handAgent } from '../../test/hand-agent.ts';
import { never, say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import type { AgentHistory } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

type Writes = (box: RunningBox, session: string) => void;
const writes: Writes = (box, session) => {
  box.send(session, 'are you there?');
};
const nothing: Writes = () => {};
const doubtful: AgentHistory = { read: new Set<string>(), doubtful: true };
const known = (): Promise<AgentHistory> => Promise.resolve(doubtful);

test.each<[string, Writes, Writes]>([
  ['nobody wrote', nothing, nothing],
  ['somebody wrote while fluxd was away', writes, nothing],
  ['somebody writes while it is closed', nothing, writes],
])('a message that may not have been read is not passed over: %s', async (_, away, during) => {
  const box = await runningBox(
    scriptedAgent(() => [say('I begin.'), { do: 'wait', until: never }]),
  );
  const { session, id } = box.open('hello');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  await box.sessions.close();
  away(box, session);
  const hand = handAgent();
  const again = await runningBox({ ...hand.agent, history: known }, { in: box.folder });
  during(again, session);
  again.sessions.look();
  await again.turns(session, 1);
  expect(again.bodies('turn.ended', session)).toMatchObject([{ how: 'cut', unsure: [id] }]);
  expect(again.state(session)).toMatchObject({ run: 'needs_you', why: 'cut' });
  expect(again.queue(session).every(({ status }) => status === 'held')).toBe(true);
  await again.sessions.close();
  expect(hand.given).toEqual([]);
});

// The first is asked for before the agent starts.
const knownThen = (next: Promise<AgentHistory>): (() => Promise<AgentHistory>) => {
  const answers = [known()];
  return () => answers.shift() ?? next;
};

test('nor is one that the agent did not take, if its history does not say', async () => {
  const sent = Promise.withResolvers<void>();
  const hand = handAgent({
    send: () => {
      sent.resolve();
      return 'repeat';
    },
  });
  const read = Promise.withResolvers<AgentHistory>();
  const history = knownThen(read.promise);
  const box = await runningBox({ ...hand.agent, history });
  const { session, id } = box.open('hello');
  await sent.promise;
  const second = box.send(session, 'are you there?');
  read.resolve(doubtful);
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'failed', unsure: [id] }]);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'failed' });
  expect(box.queue(session)).toMatchObject([{ id: second, status: 'held' }]);
});

test('after a Stop a new message goes on, as whoever stopped it knows', async () => {
  const stopped = Promise.withResolvers<void>();
  const hand = handAgent({ stop: () => stopped.promise });
  const box = await runningBox({ ...hand.agent, history: known });
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell({ kind: 'turn-opened', by: 'message' });
  box.command('session.stop', { turn: await box.running(session) }, { to: session });
  const second = box.send(session, 'do this');
  hand.tell({ kind: 'exited', how: 'died', reason: 'made up' });
  await hand.gave(2);
  stopped.resolve();
  expect(hand.given[1]).toMatchObject({ id: second });
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'stopped', unsure: [id] }]);
});
