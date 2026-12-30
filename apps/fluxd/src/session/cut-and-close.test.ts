// @full-writes
import { stat } from 'node:fs/promises';
import { expect, test } from 'vitest';

import { fullDisk } from '../../test/full-disk.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { runningBox } from '../../test/running-box.ts';

const opened = { kind: 'turn-opened', by: 'message' } as const;
const text = { kind: 'text', text: 'Deploying.' } as const;
const died = { kind: 'exited', how: 'died', reason: 'made up' } as const;

test('the slower of two that close a turn leaves the next one alone', async () => {
  const slow = Promise.withResolvers<void>();
  const disk = fullDisk((kinds) => kinds.includes('msg.agent'));
  const answers: ('repeat' | 'given')[] = ['given', 'repeat'];
  const hand = handAgent({
    send: () => {
      hand.tell(opened, text);
      disk.full = false;
      return answers.pop() as 'given';
    },
  });
  // At its start, and by the two that then try to close the turn.
  const waits = [Promise.resolve(), slow.promise].values();
  const history: typeof hand.agent.history = async (place) => {
    await waits.next().value;
    return hand.agent.history(place);
  };
  const box = await runningBox({ ...hand.agent, history }, { around: disk.around });
  const { session } = box.open('hello');
  await box.turns(session, 1);
  box.send(session, 'more');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  slow.resolve();
  await stat('.');
  expect(box.bodies('turn.ended', session)).toHaveLength(1);
  expect(box.state(session)?.doing).toBe('turn');
});

test('a turn that comes after one that was cut can be stopped', async () => {
  const { agent, gave, tell } = handAgent({ stop: () => Promise.resolve() });
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await gave(1);
  tell(opened, text, died);
  await box.turns(session, 1);
  const more = box.send(session, 'more');
  await gave(2);
  tell(opened);
  const turn = await box.running(session);
  const stop = box.command('session.stop', { turn }, { to: session });
  tell({ ...ended([more]), how: 'stopped' } as Parameters<typeof tell>[0]);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'cut' }, { how: 'stopped' }]);
  expect(box.result(stop)?.state).toBe('started');
});

test('what is written after a stop goes on, also if the agent dies of it', async () => {
  const stopped = Promise.withResolvers<void>();
  const { agent, given, gave, tell } = handAgent({ stop: () => stopped.promise });
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await gave(1);
  tell(opened, text);
  const turn = await box.running(session);
  box.command('session.stop', { turn }, { to: session });
  const more = box.send(session, 'more');
  tell(died);
  stopped.resolve();
  await gave(2);
  expect(given[1]?.id).toBe(more);
});

test('a turn whose words could not be written cannot be stopped any more', async () => {
  const gone = Promise.withResolvers<void>();
  const { agent, gave, tell } = handAgent({ end: () => gone.promise });
  const disk = fullDisk((kinds) => kinds.includes('msg.agent'));
  const box = await runningBox(agent, { around: disk.around });
  const { session } = box.open('hello');
  await gave(1);
  const turn = await box.running(session);
  tell(opened, text);
  const stop = box.command('session.stop', { turn }, { to: session });
  expect(box.result(stop)).toMatchObject({ state: 'refused', code: 'not_possible' });
  gone.resolve();
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'cut' }]);
});

test('closing waits for an agent whose start was given up', async () => {
  const [starting, ready, ending, gone] = [
    Promise.withResolvers<void>(),
    Promise.withResolvers<void>(),
    Promise.withResolvers<void>(),
    Promise.withResolvers<void>(),
  ];
  const seen: string[] = [];
  const hand = handAgent({
    end: async () => {
      ending.resolve();
      await gone.promise;
      seen.push('gone');
    },
  });
  const start: typeof hand.agent.start = async (options) => {
    starting.resolve();
    await ready.promise;
    return hand.agent.start(options);
  };
  const box = await runningBox({ ...hand.agent, start });
  box.open('hello');
  await starting.promise;
  const close = async (): Promise<void> => {
    await box.sessions.close();
    seen.push('closed');
  };
  const closed = close();
  ready.resolve();
  await ending.promise;
  await stat('.');
  gone.resolve();
  await closed;
  expect(seen).toEqual(['gone', 'closed']);
});
