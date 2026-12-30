import { expect, test } from 'vitest';

import { handAgent } from '../../test/hand-agent.ts';
import { type PayingBox, payingBox } from '../../test/paying-box.ts';
import { rounds } from '../../test/rounds.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { AgentEvent } from '../agent/agent.ts';
import type { Script } from '../agent/script.ts';

// A service that cannot be reached for long, and how its tries are spread (5-accounts, 3.4).

const minute = 60_000;
const fails: Script = () => [
  { do: 'end-turn', as: { how: 'out', why: 'service', reason: 'Out of reach.' } },
];

// Its next try is this much later, and is lost to the service as well.
const failsAgain = async (
  { box, pass }: PayingBox,
  session: string,
  later: number,
): Promise<void> => {
  const { length } = box.bodies('turn.ended', session);
  pass(later);
  box.sessions.retry();
  await box.turns(session, length + 1);
};

const waitsFor = { run: 'waiting_for_account', why: 'service' };
const needsYou = { run: 'needs_you', why: 'service' };

test('after two hours it needs somebody, goes on trying, and stays so until one works', async () => {
  const go = Promise.withResolvers<void>();
  const answers: Script = () => [
    { do: 'answer-as', model: 'large-1' },
    { do: 'wait', until: go.promise },
  ];
  const lives = [fails, fails, fails, fails, answers];
  const world = await payingBox(signIns.subscription, (all) => lives.shift()?.(all) as []);
  const { box, pass } = world;
  const { session } = box.open('hello');
  await box.turns(session, 1);
  await failsAgain(world, session, 115 * minute);
  expect(box.state(session)).toMatchObject(waitsFor);
  await failsAgain(world, session, 5 * minute);
  const before = box.state(session);
  expect(before).toMatchObject(needsYou);
  const { length } = box.bodies('session.state', session);
  await failsAgain(world, session, 5 * minute);
  // Nothing in between told anybody that it was over, or the phone would ring at every try.
  const since = box.bodies('session.state', session).slice(length);
  expect(new Set(since.map(({ run }) => run))).toEqual(new Set(['needs_you']));
  expect(box.state(session)?.since).toBe(before?.since);
  expect(box.queue(session)).toMatchObject([{ from: 'flux', status: 'waiting' }]);
  pass(5 * minute);
  box.sessions.retry();
  await box.until(() => box.state(session)?.run === 'working');
  expect(box.state(session)).toMatchObject({ doing: 'turn', why: null });
  go.resolve();
  await box.turns(session, 5);
  expect(box.state(session)).toMatchObject({ run: 'finished' });
});

test('a turn that the agent opens itself does not end that before the service answers', async () => {
  let time = minute;
  const { agent, given, gave, tell } = handAgent();
  const box = await runningBox(agent, { now: () => time });
  const out = (): AgentEvent => ({
    kind: 'turn-ended',
    how: 'out',
    why: 'service',
    reason: 'Out of reach.',
    answered: given.map(({ id }) => id),
    usage: [],
  });
  const { session } = box.open('hello');
  await gave(1);
  tell(out());
  await box.turns(session, 1);
  time += 121 * minute;
  box.sessions.retry();
  await gave(2);
  tell(out());
  await box.turns(session, 2);
  expect(box.state(session)).toMatchObject(needsYou);
  // Such as when something that it left running has ended.
  tell({ kind: 'turn-opened', by: 'agent' });
  expect(box.state(session)).toMatchObject({ ...needsYou, doing: 'turn' });
  tell({ kind: 'answering', model: 'large-1' });
  expect(box.state(session)).toMatchObject({ run: 'working', why: null, doing: 'turn' });
});

test('a try that the service answered for a while starts the two hours anew', async () => {
  const halfway: Script = (all) => [{ do: 'answer-as', model: 'large-1' }, ...fails(all)];
  const lives = [fails, halfway, fails];
  const world = await payingBox(signIns.subscription, (all) => lives.shift()?.(all) as []);
  const { session } = world.box.open('hello');
  await world.box.turns(session, 1);
  await failsAgain(world, session, 115 * minute);
  await failsAgain(world, session, 10 * minute);
  expect(world.box.state(session)).toMatchObject(waitsFor);
});

test('the tries of several sessions lie apart, and each comes within five minutes', async () => {
  let count = 0;
  // Always the same, as the tries go by the ids of the sessions.
  const newId = (): string => {
    count += 1;
    return `${String(count * 7919).padStart(8, '0')}-0000-4000-8000-000000000000`;
  };
  const { box, pass } = await payingBox(signIns.subscription, fails, { newId });
  const all = Array.from({ length: 8 }, (_, at) => box.open(`hello ${String(at)}`).session);
  await Promise.all(all.map((session) => box.turns(session, 1)));
  // How many have tried again by then.
  const triedAfter = async (passed: number): Promise<number> => {
    pass(passed);
    box.sessions.retry();
    await rounds();
    return box.bodies('msg.user').length - all.length;
  };
  expect(await triedAfter(4 * minute - 1)).toBe(0);
  const first = await triedAfter(20_001);
  const second = await triedAfter(20_000);
  expect(first).toBeGreaterThan(0);
  expect(second).toBeGreaterThan(first);
  expect(second).toBeLessThan(all.length);
  expect(await triedAfter(20_000)).toBe(all.length);
});

test('an account that is back is tried a minute after its time', async () => {
  const resetsAt = 1000 + 62 * minute;
  const usedUp: Script = () => [
    { do: 'end-turn', as: { how: 'out', why: 'limit', reason: 'Used up.', resetsAt } },
  ];
  const lives = [usedUp, (): [] => []];
  const { box, pass, looks } = await payingBox(
    signIns.subscription,
    (all) => lives.shift()?.(all) as [],
  );
  const { session } = box.open('hello');
  await box.turns(session, 1);
  // It is looked at every five minutes, the last time just before.
  pass(61 * minute);
  box.sessions.retry();
  await rounds();
  const looked = looks();
  pass(2 * minute - 1);
  box.sessions.retry();
  await rounds();
  expect(looks()).toBe(looked);
  pass(1);
  box.sessions.retry();
  await box.turns(session, 2);
  expect(box.state(session)).toMatchObject({ run: 'finished' });
});
