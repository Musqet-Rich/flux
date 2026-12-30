import { expect, test } from 'vitest';

import { type AwayWorld, awayTimes, awayWorld, hasBegun } from '../../test/away-world.ts';
import { byText } from '../../test/by-text.ts';
import { rounds } from '../../test/rounds.ts';
import { never, say } from '../../test/running-agent.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

// Clearing the context beside a long time away (4-session-life, 3.2 and 3.10): what was cleared is not
// carried on.

const { day } = awayTimes;
const done = expect.objectContaining({ state: 'done' }) as unknown;

const world = async (): Promise<AwayWorld & { readonly given: string[] }> => {
  const given: string[] = [];
  const steps = byText({ work: [say('I begin.'), { do: 'wait', until: never }] });
  const agent = scriptedAgent((messages) => {
    given.push(...messages.map(({ text }) => text));
    return steps(messages);
  });
  return { ...(await awayWorld(agent)), given };
};

const clear = (box: RunningBox, session: string): unknown =>
  box.result(box.command('session.clear', {}, { to: session }));

test('cleared while it asks, only what the person wrote is left, and runs in the new history', async () => {
  const { box, startAgain, given } = await world();
  const { session } = box.open('work');
  await hasBegun(box, session);
  const second = box.send(session, 'second');
  const next = await startAgain(2 * day);
  await next.turns(session, 1);
  expect(next.state(session)).toMatchObject({ run: 'needs_you', why: 'away' });
  expect(next.queue(session)).toMatchObject([{ from: 'flux' }, { id: second }]);
  expect(clear(next, session)).toEqual(done);
  expect(next.state(session)).toMatchObject({ run: 'needs_you', why: 'held' });
  expect(next.queue(session)).toMatchObject([{ id: second, status: 'held' }]);
  next.command('session.continue', {}, { to: session });
  await next.turns(session, 2);
  await rounds();
  expect(given).toEqual(['work', 'second']);
  expect(next.state(session)).toMatchObject({ run: 'finished', why: null });
});

test.each([
  ['a sleep', 2 * day, 0],
  ['a start', 0, 2 * day],
])('cleared before %s, nobody is asked and nothing is carried on', async (_, asleep, off) => {
  const { box, sleep, startAgain, given } = await world();
  const { session } = box.open('hello');
  await box.turns(session, 1);
  expect(clear(box, session)).toEqual(done);
  const before = box.state(session);
  sleep(asleep);
  await rounds();
  const next = await startAgain(off);
  await rounds();
  expect(next.sessions.isTakenUp()).toBe(true);
  expect(next.state(session)).toMatchObject({ run: 'finished', why: null, turn: before?.turn });
  expect(next.queue(session)).toEqual([]);
  expect(given).toEqual(['hello']);
});
