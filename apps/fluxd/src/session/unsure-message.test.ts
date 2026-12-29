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
  const doubtful = { read: new Set<string>(), doubtful: true };
  const history = (): Promise<AgentHistory> => Promise.resolve(doubtful);
  const again = await runningBox({ ...hand.agent, history }, { in: box.folder });
  during(again, session);
  again.sessions.look();
  await again.turns(session, 1);
  expect(again.bodies('turn.ended', session)).toMatchObject([{ how: 'cut', unsure: [id] }]);
  expect(again.state(session)).toMatchObject({ run: 'needs_you', why: 'cut' });
  expect(again.queue(session).every(({ status }) => status === 'held')).toBe(true);
  await again.sessions.close();
  expect(hand.given).toEqual([]);
});
