// @full-writes
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { countedLog } from '../../test/counted-log.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { runningBox } from '../../test/running-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const agent = scriptedAgent(() => []);
const COMMAND = '00000000-0000-4000-8000-000000000002';
const started = { id: COMMAND, state: 'started', code: null };
const by = `app:${'an-app'.padEnd(22, '_')}`;
const body = { id: COMMAND, to: BOX, name: 'box.update', args: {}, by, until: 60_000 };

test('a command that was started when fluxd ended has failed, and is not done again', async () => {
  const box = await runningBox(agent);
  await box.sessions.close();
  box.store.append([
    { kind: 'command', body },
    { kind: 'command.result', body: started },
  ]);
  const disk = fullDisk((kinds) => kinds.includes('command.result'));
  const again = await runningBox(agent, { in: box.folder, around: disk.around });
  expect(again.troubles).toHaveLength(1);
  // Nothing else is done before that is written.
  const { id } = again.open('hello');
  expect(again.result(id)).toBeUndefined();
  disk.full = false;
  again.sessions.look();
  const results = again.bodies('command.result').filter((one) => one.id === COMMAND);
  expect(results).toMatchObject([{ state: 'started' }, { state: 'failed', code: 'interrupted' }]);
  expect(again.result(id)?.state).toBe('done');
  const once = await runningBox(agent, { in: box.folder });
  expect(once.bodies('command.result').filter((one) => one.id === COMMAND)).toHaveLength(2);
});

test('the histories of all sessions are renewed, one by one, also if one cannot be', async () => {
  const renewed: string[] = [];
  const answers = [() => Promise.reject(new Error('made up')), () => Promise.resolve()];
  const box = await runningBox({
    ...agent,
    renewHistory: ({ session }) => {
      renewed.push(session);
      return answers.shift()?.() as Promise<void>;
    },
  });
  const sessions = [box.open('one').session, box.open('two').session];
  await box.sessions.renewHistories();
  // The agent knows it by what follows the name of the box.
  expect(renewed.map((one) => `${BOX}-${one}`).toSorted()).toEqual(sessions.toSorted());
  await box.sessions.close();
  await box.sessions.renewHistories();
  expect(renewed).toHaveLength(2);
});

test('of a session whose context was cleared it is the history that it goes on with', async () => {
  const renewed: string[] = [];
  const box = await runningBox({
    ...agent,
    renewHistory: ({ session }) => {
      renewed.push(session);
      return Promise.resolve();
    },
  });
  const { session } = box.open('one');
  await box.turns(session, 1);
  box.command('session.clear', {}, { to: session });
  await box.sessions.renewHistories();
  expect(renewed).toEqual([box.state(session)?.history?.id]);
});

test('at a start the chat of a session at rest is read once, for the row and for what is left to do', async () => {
  const box = await runningBox(agent);
  const sessions = [box.open('one').session, box.open('two').session, box.open('three').session];
  await Promise.all(sessions.map((one) => box.turns(one, 1)));
  await box.sessions.close();
  const { around, calls } = countedLog();
  await runningBox(agent, { in: box.folder, around });
  // The page with all of it, and the one before that, which is empty.
  expect(calls().filter((one) => one.startsWith('page'))).toHaveLength(sessions.length * 2);
});
