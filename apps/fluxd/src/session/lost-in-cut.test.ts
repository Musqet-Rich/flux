import { expect, test } from 'vitest';

import { ended, type HandAgent, handAgent } from '../../test/hand-agent.ts';
import { type ManagedIn, managedIn } from '../../test/managed-in.ts';
import { rounds } from '../../test/rounds.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import type { AgentEvent, AgentHistory } from '../agent/agent.ts';

// Work that an agent had left running, and that ends where no "carry on" would tell of it. The long trial
// found all of these.

const WORK = '00000000-0000-4000-8000-000000000001';
const work = { kind: 'background', work: [{ id: WORK, description: 'npm run dev' }] } as const;
const opened = { kind: 'turn-opened', by: 'message' } as const;
const died = { kind: 'exited', how: 'died', reason: 'made up' } as const;
const minute = 60_000;

// By hand, and its history says that it read just these.
const readingAgent = (): HandAgent & { readonly read: Set<string> } => {
  const hand = handAgent();
  const read = new Set<string>();
  const history = (): Promise<AgentHistory> => Promise.resolve({ read, doubtful: false });
  return { ...hand, read, agent: { ...hand.agent, history } };
};

// Its process dies before it read what it is given next, with work left from the turn before. Gives back
// whether the person and the next agent hear of that, and all that this one is given.
const diesUnread = async (
  next: (its: ManagedIn, box: RunningBox) => void,
): Promise<{ heard: boolean[]; texts: string[] }> => {
  const { agent, given, gave, tell, read } = readingAgent();
  const box = await runningBox(agent);
  const its = managedIn(box);
  const id = its.order('go');
  read.add(id);
  await gave(1);
  tell(opened, work, ended([id]));
  next(its, box);
  await gave(2);
  tell(opened, died);
  await gave(3);
  const again = given.slice(2).map((one) => one.id);
  for (const one of again) read.add(one);
  tell(opened, ended(again));
  await rounds();
  expect(box.state(its.session)).toMatchObject({ background: null });
  const notes = box.bodies('note', its.session).map(({ text }) => text);
  const texts = given.slice(2).map(({ text }) => text);
  const heard = [notes, texts].map((all) => all.some((text) => text.includes('npm run dev')));
  return { heard, texts };
};

test('work of the turn before is told to the agent if it died before it read an order, which goes again', async () => {
  const { heard, texts } = await diesUnread(({ order }) => {
    order('and this');
  });
  expect(heard).toEqual([true, true]);
  expect(texts[0]).toMatch(/ended with it: npm run dev/u);
  expect(texts[1]).toMatch(/and this$/u);
});

test('one that dies each time before it reads the order is told three times, and then only given the order', async () => {
  const { agent, given, gave, tell, read } = readingAgent();
  const box = await runningBox(agent);
  const { order } = managedIn(box);
  const id = order('go');
  read.add(id);
  await gave(1);
  tell(opened, work, ended([id]));
  order('and this');
  await gave(2);
  tell(opened, died);
  for (const count of [3, 5, 7]) {
    // It gets both at once, and reads only the first.
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    await gave(count + 1);
    const told = String(given[count - 1]?.id);
    read.add(told);
    tell(opened, work, ended([told]), died);
  }
  await gave(9);
  await rounds();
  const texts = given.slice(1).map(({ text }) => /and this$|ended with it/u.exec(text)?.[0]);
  const both = ['ended with it', 'and this'];
  expect(texts).toEqual(['and this', ...both, ...both, ...both, 'and this']);
});

test('one that dies before it reads a "carry on" is told of its work in that, and only once', async () => {
  let time = 1_800_000_000_000;
  const { agent, given, gave, tell, read } = readingAgent();
  const box = await runningBox(agent, { now: () => time });
  const { session, order } = managedIn(box);
  const id = order('go');
  read.add(id);
  await gave(1);
  const out = { ...ended([id]), how: 'out', why: 'service', reason: 'Out of reach.' } as AgentEvent;
  tell(opened, work, out);
  time += 6 * minute;
  box.sessions.look();
  await gave(2);
  tell(opened, died);
  await gave(3);
  await rounds();
  expect(given).toHaveLength(3);
  expect(given[2]?.text).toMatch(/could not be reached[^]*has ended since: npm run dev\./u);
  expect(box.queue(session)).toEqual([]);
});

test('before a message of the operator only the person hears of it', async () => {
  const { heard, texts } = await diesUnread(({ session }, box) => {
    const args = { message: { text: 'and this' }, mode: 'queue' } as const;
    box.command('session.send', args, { to: session });
  });
  expect(heard).toEqual([true, false]);
  expect(texts).toEqual([expect.stringMatching(/and this$/u)]);
});

test('work that ends with the second cut in a row is named to the person', async () => {
  const { agent, given, gave, tell, read } = readingAgent();
  const box = await runningBox(agent);
  const { session, order } = managedIn(box);
  const id = order('go');
  read.add(id);
  await gave(1);
  tell(opened, { kind: 'message', id, state: 'read' }, { kind: 'text', text: 'I begin.' }, died);
  await gave(2);
  read.add(String(given[1]?.id));
  tell(opened, { kind: 'text', text: 'I go on.' }, work, died);
  await box.until(() => box.state(session)?.run === 'needs_you');
  expect(box.bodies('note', session).map(({ text }) => text)).toContainEqual(
    expect.stringContaining('npm run dev'),
  );
});

// It dies at rest an hour after each of its turns.
const diesHourly = async (times: number): Promise<{ box: RunningBox; its: ManagedIn }> => {
  let time = 1_800_000_000_000;
  const { agent, given, gave, tell } = handAgent();
  const box = await runningBox(agent, { now: () => time });
  const its = managedIn(box);
  its.order('go');
  for (let count = 1; count <= times; count += 1) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    await gave(count);
    tell(opened, work, ended(given.slice(count - 1).map((one) => one.id)));
    time += 61 * minute;
    tell(died);
    box.sessions.look();
  }
  await rounds();
  return { box, its };
};

test('one that dies at rest an hour after each "carry on" is told of it three times', async () => {
  const { box, its } = await diesHourly(4);
  await box.until(() => its.told().includes('cut manager'));
  expect(box.state(its.session)).toMatchObject({ run: 'needs_you', why: 'cut' });
  expect(its.told().filter((one) => one.startsWith('cut'))).toHaveLength(1);
  expect(box.queue(its.session)).toEqual([]);
});

test('and goes on until then', async () => {
  const { box, its } = await diesHourly(3);
  expect(box.state(its.session)?.run).toBe('working');
});
