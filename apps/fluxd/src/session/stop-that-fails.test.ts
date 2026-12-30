// @full-writes
import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { never, say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import { SignInChangedError } from '../agent/sign-in-changed-error.ts';

test.each([
  ['the sign-in has changed', new SignInChangedError('A_KEY')],
  ['the agent is not there', new Error('made up')],
])('a turn stopped during a start that fails, as %s, stays stopped', async (_, error) => {
  const starting = Promise.withResolvers<void>();
  const start = Promise.withResolvers<never>();
  let starts = 0;
  const agent = {
    ...scriptedAgent(() => []),
    start: () => {
      starts += 1;
      starting.resolve();
      return start.promise;
    },
  };
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  const turn = await box.running(session);
  const command = box.command('session.stop', { turn }, { to: session });
  await starting.promise;
  start.reject(error);
  await box.turns(session, 1);
  await box.sessions.close();
  expect(box.bodies('turn.ended', session)).toMatchObject([{ turn, how: 'stopped', read: [] }]);
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
  expect(box.queue(session)).toMatchObject([{ id, status: 'held' }]);
  const results = box.bodies('command.result').filter((one) => one.id === command);
  expect(results.map(({ state }) => state)).toEqual(['started', 'done']);
  expect(starts).toBe(1);
});

test('what is written after a Stop goes on, also if its end cannot be stored at first', async () => {
  const stopped = Promise.withResolvers<'stopped'>();
  const disk = fullDisk((kinds) => kinds.includes('turn.ended'));
  const agent = scriptedAgent(byText({ hello: [say('I begin.'), { do: 'wait', until: never }] }), {
    stop: () => stopped.promise,
  });
  const box = await runningBox(agent, { around: disk.around });
  const { session, id } = box.open('hello');
  await box.until(() => box.bodies('msg.agent', session).length > 0);
  const turn = await box.running(session);
  const before = box.send(session, 'before');
  box.command('session.stop', { turn }, { to: session });
  const after = box.send(session, 'after');
  stopped.resolve('stopped');
  await box.until(() => box.troubles.length > 0);
  disk.full = false;
  box.sessions.look();
  await box.turns(session, 3);
  expect(box.bodies('turn.ended', session)).toMatchObject([
    { how: 'stopped', read: [id] },
    { read: [before] },
    { read: [after] },
  ]);
});
