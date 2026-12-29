import { expect, test } from 'vitest';

import { runningBox } from '../../test/running-box.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import { keepTrying } from './keep-trying.ts';

const agents = new Map([['claude', undefined]]);
const agent = scriptedAgent(() => []);

test('with a full disk it starts, and says why a message waits once there is room', async () => {
  const before = await runningBox(agent, { agents: new Map([['claude', undefined]]) });
  const { session } = before.open('one');
  before.store.append([
    { kind: 'session.state', session, term: 1, body: { run: 'finished', why: null } },
  ]);
  await before.sessions.close();

  const disk = fullDisk((kinds) => kinds.includes('session.state'));
  const box = await runningBox(agent, { agents, in: before.folder, around: disk.around });
  expect(box.troubles).toHaveLength(1);
  expect(box.state(session)).toMatchObject({ run: 'finished' });
  box.sessions.look();
  // It tries it once at each look, and not without end.
  expect(box.troubles).toHaveLength(2);
  disk.full = false;
  box.sessions.look();
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'no_agent' });
  box.sessions.look();
  expect(box.troubles).toHaveLength(2);
});

test('so it does for a message that comes later', async () => {
  const before = await runningBox(agent);
  const { session } = before.open('one');
  await before.turns(session, 1);
  await before.sessions.close();

  const disk = fullDisk((kinds) => kinds.includes('session.state'));
  const box = await runningBox(agent, { agents, in: before.folder, around: disk.around });
  box.send(session, 'two');
  expect(box.queue(session)).toHaveLength(1);
  expect(box.state(session)).toMatchObject({ run: 'finished' });
  disk.full = false;
  box.sessions.look();
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'no_agent' });
});

test('what went well is not done again', () => {
  const done: string[] = [];
  const troubles: unknown[] = [];
  const steps = [
    (): void => {
      throw new TypeError('not now');
    },
    (): void => {},
    (): void => {},
  ];
  const trying = keepTrying(
    (session) => {
      done.push(session);
      steps.shift()?.();
    },
    (error) => {
      troubles.push(error);
    },
  );
  trying.now('a');
  trying.now('a');
  trying.again();
  expect(done).toEqual(['a', 'a']);
  expect(troubles).toHaveLength(1);
});
