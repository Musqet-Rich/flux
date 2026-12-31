// @full-writes
import { stat } from 'node:fs/promises';
import { expect, onTestFinished, test, vi } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { never, say } from '../../test/running-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { slowAgent } from '../../test/slow-agent.ts';
import { watchedAgent, withHistory } from '../../test/watched-agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const WORK = '00000000-0000-4000-8000-000000000001';
const opened = { kind: 'turn-opened', by: 'message' } as const;
const text = { kind: 'text', text: 'Deploying.' } as const;
const background = {
  kind: 'background',
  work: [{ id: WORK, description: 'npm run dev' }],
} as const;

const fullFor = (kind: string): ReturnType<typeof fullDisk> => {
  const disk = fullDisk((kinds) => kinds.includes(kind));
  disk.full = false;
  return disk;
};

test('after a failed write in a turn, a look waits until the agent is gone', async () => {
  const gone = Promise.withResolvers<void>();
  const script = scriptedAgent(
    byText({ deploy: [say('Deploying.'), { do: 'wait', until: never }] }),
  );
  const { agent, early } = slowAgent(script, () => gone.promise);
  const { watched, starts } = watchedAgent(agent);
  const disk = fullFor('msg.agent');
  const box = await runningBox(watched, { around: disk.around });
  disk.full = true;
  const { session, id } = box.open('deploy');
  await box.until(() => box.troubles.length > 0);
  disk.full = false;
  const more = box.send(session, 'more');
  box.sessions.look();
  expect(box.bodies('msg.user', session)).toHaveLength(1);
  expect(box.bodies('turn.ended', session)).toEqual([]);
  // Nobody has to call for another look.
  gone.resolve();
  await box.turns(session, 3);
  expect(box.bodies('turn.ended', session)).toMatchObject([
    { how: 'cut', read: [id], unsure: [] },
    { how: 'finished' },
    { how: 'finished', read: [more] },
  ]);
  expect(starts).toHaveLength(2);
  expect(early()).toBe(0);
});

test('after a failed write between turns, a message waits until the agent is gone', async () => {
  const gone = Promise.withResolvers<void>();
  const over = Promise.withResolvers<void>();
  const work = { do: 'background', id: WORK, until: over.promise, reply: [] } as const;
  const { agent } = slowAgent(scriptedAgent(byText({ hello: [work] })), () => gone.promise);
  const { watched, starts } = watchedAgent(agent);
  const disk = fullFor('session.state');
  const box = await runningBox(watched, { around: disk.around });
  const { session, id } = box.open('hello');
  await box.turns(session, 1);
  disk.full = true;
  over.resolve();
  await box.until(() => box.troubles.length > 0);
  disk.full = false;
  const more = box.send(session, 'more');
  expect(box.queue(session)).toMatchObject([{ id: more, status: 'waiting' }]);
  gone.resolve();
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session)).toMatchObject([
    { how: 'finished', read: [id] },
    { how: 'finished', read: [more] },
  ]);
  expect(starts).toHaveLength(2);
});

test('an agent whose end fails holds nothing up, and its message is not given again', async () => {
  const { agent, gave, tell } = handAgent({ end: () => Promise.reject(new Error('made up')) });
  const read = new Set<string>();
  const unread = withHistory(agent, () => Promise.resolve({ read, doubtful: false }));
  const disk = fullFor('msg.agent');
  const box = await runningBox(unread, { around: disk.around });
  const { session, id } = box.open('deploy');
  await gave(1);
  disk.full = true;
  tell(opened, text);
  disk.full = false;
  await box.turns(session, 1);
  // It may still run and read it.
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'cut', unsure: [id] }]);
  const more = box.send(session, 'more');
  await gave(2);
  tell(opened, ended([more]));
  // The one before is gone, so what its history says counts again.
  const last = box.send(session, 'last');
  await gave(3);
  tell({ kind: 'exited', how: 'died', reason: 'made up' });
  await gave(4);
  expect(box.bodies('msg.user', session).map((one) => one.id)).toEqual([id, more, last, last]);
});

test('an agent that never says that it is gone holds nothing up for ever', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const { agent, gave, tell } = handAgent({ end: () => never });
  const disk = fullFor('msg.agent');
  const box = await runningBox(agent, { around: disk.around });
  const { session, id } = box.open('deploy');
  await gave(1);
  disk.full = true;
  tell(opened, text);
  disk.full = false;
  await vi.advanceTimersByTimeAsync(14_000);
  box.sessions.look();
  expect(box.bodies('turn.ended', session)).toEqual([]);
  await vi.advanceTimersByTimeAsync(1000);
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'cut', unsure: [id] }]);
  // Nor does it hold up fluxd's own end.
  box.send(session, 'more');
  await gave(2);
  const closed = box.sessions.close();
  await vi.advanceTimersByTimeAsync(15_000);
  await closed;
});

test('a message that the agent still held between turns is not lost with it', async () => {
  const { agent, given, gave, tell } = handAgent();
  const read = new Set<string>();
  const unread = withHistory(agent, () => Promise.resolve({ read, doubtful: false }));
  const disk = fullFor('session.state');
  const box = await runningBox(unread, { around: disk.around });
  const { session, id } = box.open('hello');
  await gave(1);
  // It came too late for this turn.
  tell({ kind: 'turn-opened', by: 'agent' }, ended([]));
  disk.full = true;
  tell(background);
  expect(box.troubles).toHaveLength(1);
  // The turn that says so cannot be written yet.
  await box.until(() => box.troubles.length > 1);
  disk.full = false;
  box.sessions.look();
  await gave(2);
  expect(given.map((one) => one.id)).toEqual([id, id]);
  expect(box.bodies('turn.ended', session)).toMatchObject([
    { how: 'finished', read: [] },
    { how: 'cut', read: [], unsure: [] },
  ]);
});

test('background work is not shown any longer than its agent runs', async () => {
  const { agent, gave, tell } = handAgent();
  const disk = fullFor('session.state');
  const box = await runningBox(agent, { around: disk.around });
  const { session, id } = box.open('hello');
  await gave(1);
  tell(opened, background, ended([id]));
  disk.full = true;
  tell({ kind: 'background', work: [] });
  await box.until(() => box.troubles.length > 1);
  expect(box.state(session)?.background).toHaveLength(1);
  disk.full = false;
  box.sessions.look();
  expect(box.state(session)).toMatchObject({ run: 'finished', background: null });
});

test('closing waits for every step, and not only for the latest', async () => {
  const seen: string[] = [];
  const first = Promise.withResolvers<void>();
  const asked = Promise.withResolvers<void>();
  // At its start, and by the two that then try to close the turn.
  const answers = [
    (): Promise<void> => Promise.resolve(),
    (): Promise<void> => first.promise,
    (): Promise<void> => {
      asked.resolve();
      return Promise.resolve();
    },
  ];
  const hand = handAgent({
    // The words come at once, so the write fails while the message is being given.
    send: () => {
      hand.tell(opened, text);
      return 'repeat';
    },
  });
  const agent = {
    ...hand.agent,
    history: async (): Promise<undefined> => {
      await answers.shift()?.();
      seen.push('looked');
    },
  };
  const disk = fullFor('msg.agent');
  disk.full = true;
  const box = await runningBox(agent, { around: disk.around });
  box.open('hello');
  await asked.promise;
  const close = async (): Promise<void> => {
    await box.sessions.close();
    seen.push('closed');
  };
  const closed = close();
  // More than enough for a close that does not wait.
  await stat('.');
  seen.push('let go');
  first.resolve();
  await closed;
  expect(seen).toEqual(['looked', 'looked', 'let go', 'looked', 'closed']);
});

test('nothing starts any more when fluxd ends while an agent is being ended', async () => {
  const gone = Promise.withResolvers<void>();
  const { agent, gave, tell } = handAgent({ end: () => gone.promise });
  const { watched, starts } = watchedAgent(agent);
  const disk = fullFor('session.state');
  const box = await runningBox(watched, { around: disk.around });
  const { session, id } = box.open('hello');
  await gave(1);
  tell(opened, background, ended([id]));
  disk.full = true;
  tell({ kind: 'background', work: [] });
  box.send(session, 'more');
  const closed = box.sessions.close();
  disk.full = false;
  const before = box.written(session);
  gone.resolve();
  await closed;
  expect(starts).toHaveLength(1);
  expect(box.written(session)).toEqual(before);
  expect(box.bodies('msg.user', session)).toHaveLength(1);
});

test('no turn begins before what went wrong between turns is put right', async () => {
  const { agent, gave, tell } = handAgent();
  const disk = fullDisk((kinds) => /^(?:note )?(?:queue )?session\.state$/u.test(kinds.join(' ')));
  disk.full = false;
  const box = await runningBox(agent, { around: disk.around });
  const { session, id } = box.open('hello');
  await gave(1);
  tell(opened, background, ended([id]));
  disk.full = true;
  tell({ kind: 'background', work: [] });
  await box.until(() => box.troubles.length > 1);
  const more = box.send(session, 'more');
  expect(box.queue(session)).toMatchObject([{ id: more, status: 'waiting' }]);
  disk.full = false;
  box.sessions.look();
  await gave(2);
  tell(opened, ended([more]));
  expect(box.bodies('turn.ended', session)).toMatchObject([{ read: [id] }, { read: [more] }]);
});

test('a turn that goes wrong in two ways at once is closed once', async () => {
  const steps: string[] = [];
  const disk = fullFor('msg.agent');
  const hand = handAgent({
    send: () => {
      disk.full = true;
      hand.tell(opened, text);
      disk.full = false;
      return 'repeat';
    },
    end: async () => {
      await stat('.');
      steps.push('gone');
    },
  });
  const history: typeof hand.agent.history = (place) => {
    steps.push('looked');
    return hand.agent.history(place);
  };
  const box = await runningBox({ ...hand.agent, history }, { around: disk.around });
  const { session } = box.open('hello');
  await box.turns(session, 1);
  await stat('.');
  expect(box.bodies('turn.ended', session)).toHaveLength(1);
  // At its start, and then only once it is gone.
  expect(steps.slice(0, 2)).toEqual(['looked', 'gone']);
});
