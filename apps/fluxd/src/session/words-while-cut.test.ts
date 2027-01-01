// @full-writes
import type { QueueItem } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import { awayTimes, awayWorld, hasBegun } from '../../test/away-world.ts';
import { byText } from '../../test/by-text.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { REPO } from '../../test/worktree-world.ts';
import { never, say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

// What is written between the end of a process and the end of its turn (4-session-life, 3.2).

const id = '00000000-0000-4000-8000-00000000000a';
const news = { from: 'flux', what: 'pull_request' };
const operator = { from: 'operator' };
const manager = { from: 'session:boxB-boxB_boxB-boxB_02-s7' };

const write = (box: RunningBox, session: string, by: Pick<QueueItem, 'from' | 'what'>): void => {
  const message = { text: 'news' };
  const more = { mode: 'queue', status: 'waiting', turn: null, reports: null, message } as const;
  box.store.append([{ kind: 'queue', session, term: 1, body: { id, ...by, ...more } }]);
};

const { day, minute } = awayTimes;

// It sleeps for over a day in the middle of a turn, and this is written while that is cut.
const sleeps = async (by: Pick<QueueItem, 'from' | 'what'>) => {
  const steps = { hello: [say('I begin.'), { do: 'wait', until: never }] } as const;
  const { box, sleep } = await awayWorld(scriptedAgent(byText(steps)));
  const { session } = box.open('hello');
  await hasBegun(box, session);
  sleep(day + minute);
  write(box, session, by);
  await box.turns(session, 1);
  return { box, session };
};

test('after a day away the person is asked, whatever Flux writes meanwhile', async () => {
  const { box, session } = await sleeps(news);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'away', doing: 'none' });
  expect(box.queue(session)).toMatchObject([
    { what: 'carry_on', status: 'held' },
    { id, status: 'held' },
  ]);
  box.command('session.continue', {}, { to: session });
  await box.turns(session, 3);
  expect(box.queue(session)).toEqual([]);
});

test.for([operator, manager])('what $from writes meanwhile has it go on', async (by) => {
  const { box, session } = await sleeps(by);
  await box.turns(session, 3);
  expect(box.bodies('session.state', session).map(({ run }) => run)).not.toContain('needs_you');
  expect(box.bodies('turn.ended', session).at(-1)).toMatchObject({ how: 'finished', read: [id] });
});

const opened = { kind: 'turn-opened', by: 'message' } as const;
const text = { kind: 'text', text: 'I begin.' } as const;
const died = { kind: 'exited', how: 'died', reason: 'made up' } as const;

// It dies in its turn, and again when it carries on. This is written while the second one is cut.
const diesTwice = async (by: Pick<QueueItem, 'from' | 'what'>) => {
  const { agent, given, gave, tell } = handAgent();
  // It has read all that it was given.
  const history = () =>
    Promise.resolve({ read: new Set(given.map((one) => one.id)), doubtful: false });
  const box = await runningBox({ ...agent, history });
  const { session } = box.open('hello');
  await gave(1);
  tell(opened, text, died);
  await gave(2);
  tell(opened, text, died);
  write(box, session, by);
  await box.turns(session, 2);
  return { box, session, given, gave };
};

test('after the second cut in a row the person has to look, whatever Flux writes meanwhile', async () => {
  const { box, session, given } = await diesTwice(news);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'cut', doing: 'none' });
  expect(box.queue(session)).toMatchObject([{ id, status: 'held' }]);
  expect(given).toHaveLength(2);
});

test.for([operator, manager])('what $from writes meanwhile is given after it', async (by) => {
  const { box, session, given, gave } = await diesTwice(by);
  await gave(3);
  expect(given[2]?.id).toBe(id);
  expect(box.bodies('session.state', session).map(({ run }) => run)).not.toContain('needs_you');
});

test('an agent that fails is not started again for what Flux writes meanwhile, and the person has to look', async () => {
  const { agent } = handAgent();
  const closing = Promise.withResolvers<void>();
  const wrote = Promise.withResolvers<void>();
  const nothing = { read: new Set<string>(), doubtful: false };
  const history = vi.fn<typeof agent.history>(() => Promise.resolve(nothing));
  const start = vi.fn<typeof agent.start>(() => {
    // From now on it is looked at while the turn that failed is being closed.
    history.mockImplementation(async () => {
      closing.resolve();
      await wrote.promise;
      return nothing;
    });
    return Promise.reject(new Error('It cannot be started.'));
  });
  const box = await runningBox({ ...agent, start, history });
  const { session } = box.open('hello');
  await closing.promise;
  write(box, session, news);
  wrote.resolve();
  await box.turns(session, 1);
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'failed', doing: 'none' });
  expect(box.queue(session).map(({ status }) => status)).toEqual(['held', 'held']);
  expect(box.queue(session).at(-1)).toMatchObject({ id });
  expect(start).toHaveBeenCalledOnce();
});

// Nobody asked for that Stop, so nobody would know that something is held.
test('if Flux stops a turn for a worktree and the agent dies of it, what Flux wrote is not held', async () => {
  const stopped = Promise.withResolvers<void>();
  const { agent, given, gave, tell } = handAgent({ stop: () => stopped.promise });
  const box = await runningBox(agent);
  const { session } = box.open('hello');
  await gave(1);
  tell(opened, ended(given.map((one) => one.id)));
  const afterTurn = { worktree: { repo: { remote: REPO }, branch: 'topic' } };
  box.store.append([{ kind: 'session.state', session, term: 1, body: { afterTurn } }]);
  tell({ kind: 'turn-opened', by: 'agent' }, died);
  write(box, session, news);
  await box.turns(session, 2);
  stopped.resolve();
  expect(box.bodies('turn.ended', session).at(-1)).toMatchObject({ how: 'stopped' });
  expect(box.queue(session)).toMatchObject([{ id, status: 'waiting' }]);
});
