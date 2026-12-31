import { expect, test } from 'vitest';

import { ended, handAgent } from '../../test/hand-agent.ts';
import { waits } from '../../test/paying-box.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import { slowToEnd } from '../../test/slow-to-end.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { watchedAgent } from '../../test/watched-agent.ts';
import type { AgentStart, SignInFound } from '../agent/agent.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

const { subscription, api, key, address, managed, and, answer, pick, idOf } = signIns;

interface Ending {
  readonly box: RunningBox;
  readonly session: string;
  readonly second: string;
  readonly starts: readonly AgentStart[];
  readonly looks: () => number;
  // The old process is gone after this long, and by then this is what an agent finds.
  readonly gone: (after: number, finds: SignInFound) => void;
}

// The second turn has looked, and has to start an agent anew. The one before it still ends.
const endingSlowly = async (): Promise<Ending> => {
  let found: SignInFound = subscription;
  let looks = 0;
  let time = 1000;
  const signIn = (): SignInFound => {
    looks += 1;
    return found;
  };
  const { watched, starts } = watchedAgent(scriptedAgent(() => [], { signIn }));
  const { agent, ending, gone } = slowToEnd(watched);
  const box = await runningBox(agent, { now: () => time });
  const { session } = box.open('one');
  await box.turns(session, 1);
  found = and(address);
  const second = box.send(session, 'two');
  await waits(box, session, 'sign_in');
  answer(box, session, 'use');
  box.sessions.look();
  await ending;
  looks = 0;
  return {
    box,
    session,
    second,
    starts,
    looks: () => looks,
    gone: (after, finds) => {
      time += after;
      found = finds;
      gone();
    },
  };
};

test.each([
  ['an account that costs money for each turn', { ...api, others: [address] }, 'other_account'],
  ['a key beside the same account', and(address, key), 'sign_in'],
])('%s, found once the old process is gone, is not started with', async (_, finds, why) => {
  const { box, session, starts, gone } = await endingSlowly();
  gone(1001, finds);
  await waits(box, session, why);
  expect(starts).toHaveLength(1);
  expect(box.bodies('turn.ended', session)[1]).toMatchObject({ how: 'failed', read: [] });
});

test.each([
  ['more than a second', 1001, 1],
  ['a second', 1000, 0],
])('after %s it looks again that often, and goes on if all is the same', async (_, after, more) => {
  const { box, session, second, starts, looks, gone } = await endingSlowly();
  gone(after, and(address));
  await box.turns(session, 2);
  expect(looks()).toBe(more);
  expect(starts).toHaveLength(2);
  expect(box.bodies('turn.ended', session)[1]).toMatchObject({ how: 'finished', read: [second] });
});

test('something agreed to that is gone by then is not agreed to for the new process', async () => {
  const { box, session, starts, gone } = await endingSlowly();
  gone(1001, subscription);
  await box.turns(session, 3);
  expect(starts.map(({ agreed }) => agreed)).toEqual([{ beside: [] }, { beside: [] }]);
  expect(box.bodies('turn.ended', session)[1]).toMatchObject({ how: 'failed', read: [] });
});

test('an account that is known only by then is the one that the turn is booked on', async () => {
  let found: SignInFound = { pays: 'unknown', others: [managed] };
  let time = 1000;
  const [ending, gone] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const agent = scriptedAgent(() => [], { signIn: () => found });
  const box = await runningBox(agent, {
    now: () => time,
    // Something of before still ends.
    endLeftovers: () => {
      ending.resolve();
      return gone.promise;
    },
  });
  const { session, id } = box.open('one');
  await waits(box, session, 'sign_in');
  answer(box, session, 'use');
  box.sessions.look();
  await ending.promise;
  time += 1001;
  found = and(managed);
  gone.resolve();
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session)).toMatchObject([
    { how: 'failed', read: [] },
    { how: 'finished', read: [id], account: idOf(subscription) },
  ]);
});

test('if the clock was put back meanwhile, it looks again', async () => {
  const { box, session, starts, gone } = await endingSlowly();
  gone(-1, api);
  await waits(box, session, 'other_account');
  expect(starts).toHaveLength(1);
});

test('if what was there before does not end, it is not tried again after the last look', async () => {
  let found: SignInFound = subscription;
  let time = 1000;
  // The first try takes long and fails, and by the end of a second one somebody has signed in.
  const tries = [
    (): Promise<never> => Promise.reject(new Error('It does not end.')),
    (): Promise<void> => {
      found = api;
      return Promise.resolve();
    },
  ].values();
  const { watched, starts } = watchedAgent(scriptedAgent(() => [], { signIn: () => found }));
  const box = await runningBox(watched, {
    now: () => time,
    endLeftovers: async () => {
      time += 9000;
      await tries.next().value?.();
    },
  });
  const { session } = box.open('one');
  await box.turns(session, 1);
  expect(box.bodies('turn.ended', session)).toMatchObject([{ how: 'failed', read: [] }]);
  expect(box.bodies('note', session)).toMatchObject([{ text: 'It does not end.' }]);
  expect(starts).toEqual([]);
});

test('another account is picked during a look: the agent of the one before gets nothing', async () => {
  let ends = 0;
  const hand = handAgent({
    end: () => {
      ends += 1;
      return Promise.resolve();
    },
  });
  const [looking, go] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  let found: SignInFound = api;
  const looks = [
    (): Promise<void> => Promise.resolve(),
    (): Promise<void> => {
      looking.resolve();
      return go.promise;
    },
  ];
  const { watched, starts } = watchedAgent({
    ...hand.agent,
    signIn: async () => {
      await looks.shift()?.();
      return found;
    },
  });
  const box = await runningBox(watched);
  pick(box, idOf(api));
  const { session, id } = box.open('one');
  await hand.gave(1);
  hand.tell({ kind: 'turn-opened', by: 'message' }, ended([id]));
  box.send(session, 'two');
  await looking.promise;
  found = subscription;
  // Nobody tells the session of this.
  pick(box, idOf(subscription));
  go.resolve();
  await hand.gave(2);
  expect(starts).toHaveLength(2);
  expect(ends).toBe(1);
});

// These, one after the other, and then always the last.
const inTurn = <T>(first: readonly T[], last: T): (() => T) => {
  const left = first.values();
  return () => left.next().value ?? last;
};

test('a "Go on" that comes while it looks is not lost: it looks once more', async () => {
  const slow = Promise.withResolvers<SignInFound>();
  const nobody = Promise.resolve(signIns.nobody);
  const signIn = inTurn([nobody, slow.promise], Promise.resolve<SignInFound>(subscription));
  const box = await runningBox({ ...scriptedAgent(() => []), signIn });
  const { session } = box.open('one');
  await waits(box, session, 'no_account');
  box.command('session.continue', {}, { to: session });
  // Somebody signs in now, but that look began before.
  box.command('session.continue', {}, { to: session });
  slow.resolve(signIns.nobody);
  await box.turns(session, 1);
  expect(box.state(session)).toMatchObject({ run: 'finished', why: null });
});
