// @full-writes
import { expect, test } from 'vitest';

import { runningBox } from '../../test/running-box.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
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

interface Trying {
  readonly trying: ReturnType<typeof keepTrying>;
  readonly done: string[];
  readonly troubles: unknown[];
  readonly pass: (time: number) => void;
}

// Each time, the next of these is done.
const doing = (next: () => void): Trying => {
  const done: string[] = [];
  const troubles: unknown[] = [];
  let time = 0;
  const act = (session: string): void => {
    done.push(session);
    next();
  };
  const trouble = (error: unknown): void => {
    troubles.push(error);
  };
  const pass = (more: number): void => {
    time += more;
  };
  return { trying: keepTrying(act, { trouble, now: () => time }), done, troubles, pass };
};
const wrong = (): never => {
  throw new TypeError('not now');
};
const full = (): never => {
  throw new DiskFullError(new Error('made up'));
};
const minute = 60_000;

test('what went well is not done again', () => {
  const steps = [wrong, (): void => {}, (): void => {}];
  const { trying, done, troubles } = doing(() => steps.shift()?.());
  trying.now('a');
  trying.now('a');
  trying.again();
  expect(done).toEqual(['a', 'a']);
  expect(troubles).toHaveLength(1);
});

test('what never goes well is given up after an hour, until somebody asks for it', () => {
  const { trying, done, troubles, pass } = doing(wrong);
  trying.now('a');
  pass(60 * minute - 1);
  trying.again();
  expect(done).toHaveLength(2);
  pass(1);
  trying.again();
  trying.again();
  expect(done).toHaveLength(3);
  expect(troubles).toHaveLength(3);
  trying.now('a');
  trying.again();
  expect(done).toHaveLength(5);
});

test('a full disk is waited for however long it takes, and does not count after that', () => {
  const steps = [full, full, wrong, wrong];
  const { trying, done, pass } = doing(() => {
    steps.shift()?.();
  });
  trying.now('a');
  pass(600 * minute);
  trying.again();
  pass(minute);
  trying.again();
  trying.again();
  expect(done).toHaveLength(4);
});
