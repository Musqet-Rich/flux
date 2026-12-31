import { expect, test } from 'vitest';

import { ended, handAgent } from '../../test/hand-agent.ts';
import { managedIn, obeys } from '../../test/managed-in.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

// What an agent had left running can end with its process after its turn was over. Then no end of a turn
// tells the agent of it, so a "carry on" does.

const WORK = '00000000-0000-4000-8000-000000000001';
const work = { kind: 'background', work: [{ id: WORK, description: 'npm run dev' }] } as const;
const opened = { kind: 'turn-opened', by: 'message' } as const;
const died = { kind: 'exited', how: 'died', reason: 'made up' } as const;
const told = /^This is from Flux\. .*ended with it: npm run dev\..* start it again/u;

const carriedOn = (box: RunningBox, session: string): string[] =>
  box
    .bodies('msg.user', session)
    .filter(({ from }) => from === 'flux')
    .map(({ text }) => text);

test('an agent that dies at rest is told by the next one what ended with it, and once', async () => {
  const { agent, given, gave, tell } = handAgent();
  const box = await runningBox(agent);
  const { session, id } = box.open('hello');
  await gave(1);
  tell(opened, work, ended([id]));
  tell(died);
  box.sessions.look();
  await gave(2);
  expect(carriedOn(box, session)).toEqual([expect.stringMatching(told)]);
  expect(box.bodies('note', session)[0]?.text).toMatch(/had left running: npm run dev$/u);
  tell(opened, ended(given.map((one) => one.id)));
  tell(died);
  box.sessions.look();
  expect(carriedOn(box, session)).toHaveLength(1);
  expect(box.queue(session)).toEqual([]);
});

// A Builder that has left something running, and whose fluxd is gone by now.
const left = async (): Promise<{ folder: string; session: string }> => {
  const hand = handAgent();
  const box = await runningBox(hand.agent);
  const { session, order } = managedIn(box);
  const id = order('go');
  await hand.gave(1);
  hand.tell(opened, work, ended([id]));
  await box.sessions.close();
  return { folder: box.folder, session };
};

test('after a start of fluxd its agent hears of it, and no manager does', async () => {
  const { folder, session } = await left();
  const next = await runningBox(scriptedAgent(obeys), { in: folder });
  await next.until(() => carriedOn(next, session).length > 0);
  await next.until(() => next.state(session)?.doing === 'none');
  expect(carriedOn(next, session)).toEqual([expect.stringMatching(told)]);
  expect(next.bodies('report', session).filter(({ code }) => code !== 'no_report')).toEqual([]);
  await next.sessions.close();
  const last = await runningBox(scriptedAgent(obeys), { in: folder });
  last.sessions.look();
  expect(carriedOn(last, session)).toHaveLength(1);
});

test('if its agent is not here any more, its manager is told that it cannot go on', async () => {
  const { folder, session } = await left();
  const agents = new Map([['claude', undefined]]);
  const next = await runningBox(scriptedAgent(obeys), { in: folder, agents });
  await next.until(() => next.queue(session).length > 0);
  next.sessions.look();
  await next.until(() => next.state(session)?.why === 'no_agent');
  expect(next.bodies('report', session).at(-1)).toMatchObject({ code: 'no_agent' });
  expect(next.queue(session)).toMatchObject([{ from: 'flux', status: 'waiting' }]);
});

test('one that dies at rest again right after that does not go on for ever, and its manager is told', async () => {
  const { agent, given, gave, tell } = handAgent();
  const box = await runningBox(agent);
  const { session, order, told: reported } = managedIn(box);
  const dies = async (count: number): Promise<void> => {
    await gave(count);
    tell(opened, work, ended(given.slice(count - 1).map((one) => one.id)));
    tell(died);
    box.sessions.look();
  };
  order('go');
  await dies(1);
  await dies(2);
  await box.until(() => reported().includes('cut manager'));
  expect(box.state(session)).toMatchObject({ run: 'needs_you', why: 'cut' });
  expect(reported().filter((one) => one.startsWith('cut'))).toHaveLength(1);
  expect(box.queue(session)).toEqual([]);
  expect(given).toHaveLength(2);
});
