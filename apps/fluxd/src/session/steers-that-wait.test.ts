import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { payingBox } from '../../test/paying-box.ts';
import { person } from '../../test/people.ts';
import { never, say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import { logs } from '../log/test/logs.ts';

test('an agent that reads nothing during a turn gets a steer after it, before the queue', async () => {
  const go = Promise.withResolvers<void>();
  const script = byText({ hello: [say('I begin.'), { do: 'wait', until: go.promise }] });
  const box = await runningBox(scriptedAgent(script, { features: { steer: false } }));
  const { session, id } = box.open('hello');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  const queued = box.send(session, 'queued');
  const steer = box.send(session, 'steer', 'steer');
  expect(box.queue(session).map((item) => item.id)).toEqual([steer, queued]);
  go.resolve();
  await box.turns(session, 3);
  expect(box.bodies('turn.ended', session).map(({ read }) => read)).toEqual([
    [id],
    [steer],
    [queued],
  ]);
});

test('once somebody else is to pay, a steer waits for a turn that they pay for', async () => {
  const { subscription, pick } = signIns;
  const script = byText({ hello: [say('I begin.'), { do: 'wait', until: never }] });
  const { box } = await payingBox(subscription, script);
  const { session } = box.open('hello');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  pick(box, 'org/other/subscription');
  const steer = box.send(session, 'steer', 'steer');
  expect(box.queue(session)).toMatchObject([{ id: steer, status: 'waiting' }]);
});

test('a session that another box has taken over gets nothing more from this one', async () => {
  const hand = handAgent();
  const box = await runningBox(hand.agent);
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell({ kind: 'turn-opened', by: 'message' });
  const { id: other } = await person();
  const position = { log: box.store.log, seq: 1 };
  const steer = {
    id: '00000000-0000-4000-8000-000000000001',
    from: 'operator',
    mode: 'steer',
    status: 'waiting',
    turn: null,
    reports: null,
    message: { text: 'steer' },
  } as const;
  box.store.append([
    {
      kind: 'session.owner',
      session,
      term: 2,
      body: { box: other, how: 'taken', position },
    },
  ]);
  box.sessions.look();
  const { store } = box;
  logs.give(store, logs.writer(other).text('queue', steer, { session, term: 2, time: 1000 }));
  expect(box.queue(session)).toHaveLength(1);
  // The agent does not know of that yet.
  hand.tell(ended([id]), { kind: 'turn-opened', by: 'agent' });
  expect(hand.given).toHaveLength(1);
});

test('while its turn is being stopped, a steer waits for the next one', async () => {
  const stopped = Promise.withResolvers<void>();
  const hand = handAgent({ stop: () => stopped.promise });
  const box = await runningBox(hand.agent);
  const { session } = box.open('hello');
  await hand.gave(1);
  hand.tell({ kind: 'turn-opened', by: 'message' });
  box.command('session.stop', { turn: await box.running(session) }, { to: session });
  const steer = box.send(session, 'steer', 'steer');
  expect(box.queue(session)).toMatchObject([{ id: steer, status: 'waiting' }]);
  expect(hand.given).toHaveLength(1);
  stopped.resolve();
});
