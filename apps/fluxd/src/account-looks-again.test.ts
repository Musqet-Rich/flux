import { afterEach, beforeEach, expect, type Mock, test, vi } from 'vitest';

import { hereWith } from '../test/here-with.ts';
import { sessionsWorld, type SessionsWorld } from '../test/sessions-world.ts';
import { signIns } from '../test/sign-ins.ts';
import { watchedAgent } from '../test/watched-agent.ts';
import { AccountWishes } from './account-wishes.ts';
import type { Agent, SignInFound } from './agent/agent.ts';
import { NoSignInAnswerError } from './agent/no-sign-in-answer-error.ts';
import { scriptedAgent } from './agent/scripted-agent.ts';

const { idOf, nobody, subscription } = signIns;
const second = 1000;
const minute = 60 * second;
const other = {
  ...subscription,
  account: { ...subscription.account, email: 'other@example.invalid' },
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

interface World extends SessionsWorld {
  finds: (next: SignInFound | 'no answer') => void;
  // An app comes, or the last one goes.
  app: (isThere: boolean) => void;
  pass: (time: number) => Promise<void>;
  // The clock is put to another time, as after a sleep.
  jump: (time: number) => Promise<void>;
  // As an app does.
  ask: AccountWishes['ask'];
  // The next looks get no answer until that is called.
  hangs: () => () => void;
  end: () => Promise<void>;
  looks: () => number;
  // Whether each account is said to be signed in.
  states: () => unknown;
  starts: readonly unknown[];
}

const changingSignIn = (
  first: SignInFound | 'no answer',
): Pick<World, 'finds' | 'hangs'> & { signIn: Mock<Agent['signIn']> } => {
  let found = first;
  let ready = Promise.resolve();
  return {
    signIn: vi.fn<Agent['signIn']>(async () => {
      await ready;
      if (found === 'no answer') throw new NoSignInAnswerError();
      return found;
    }),
    finds: (next) => {
      found = next;
    },
    hangs: () => {
      const { promise, resolve } = Promise.withResolvers<void>();
      ready = promise;
      return resolve;
    },
  };
};

// A box whose agent finds this, with an app that is connected.
const world = async (first: SignInFound | 'no answer'): Promise<World> => {
  const sessions = await sessionsWorld();
  const { signIn, finds, hangs } = changingSignIn(first);
  let time = 1000;
  let hasApp = true;
  const accountWishes = new AccountWishes();
  const { watched, starts } = watchedAgent(scriptedAgent(() => []));
  const end = sessions.run({
    ...hereWith({ ...watched, signIn }),
    accountWishes,
    now: () => time,
    hasApp: () => hasApp,
  });
  await sessions.opened();
  return {
    ...sessions,
    starts,
    end,
    ask: accountWishes.ask,
    hangs,
    jump: async (to) => {
      time += to;
      await vi.advanceTimersByTimeAsync(5 * second);
      await sessions.opened();
    },
    finds,
    app: (isThere) => {
      hasApp = isThere;
    },
    pass: async (more) => {
      // As the clock of a box that is awake goes: no step is so long that it counts for a sleep.
      for (let left = more; left > 0; left -= 5 * second) {
        time += 5 * second;
        // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
        await vi.advanceTimersByTimeAsync(5 * second);
      }
      await sessions.opened();
    },
    looks: () => signIn.mock.calls.length,
    states: () =>
      Object.fromEntries(
        sessions.store
          .values('account.state')
          .map(({ body }) => [body.account, body.signedIn] as const),
      ),
  };
};

test('who signs out and in again is seen without a turn and without a new start', async () => {
  const box = await world(subscription);
  box.finds(nobody);
  await box.pass(5 * minute);
  expect(box.states()).toEqual({ [idOf(subscription)]: false });
  box.finds(subscription);
  await box.pass(5 * minute);
  expect(box.states()).toEqual({ [idOf(subscription)]: true });
  expect(box.starts).toEqual([]);
});

test('an account whose place another one took is not signed in any more', async () => {
  const box = await world(subscription);
  box.finds(other);
  await box.pass(5 * minute);
  expect(box.states()).toEqual({ [idOf(subscription)]: false, [idOf(other)]: true });
  expect(box.store.values('account.using')[0]?.body.account).toBe(idOf(subscription));
});

test('a first look that gave no answer is made again soon, also without an app', async () => {
  const box = await world('no answer');
  box.app(false);
  box.finds(subscription);
  await box.pass(30 * second);
  expect(box.states()).toEqual({ [idOf(subscription)]: true });
});

test('without an app nobody is looked at again, and with one every five minutes', async () => {
  const box = await world(subscription);
  box.app(false);
  await box.pass(20 * minute);
  expect(box.looks()).toBe(1);
  box.app(true);
  await box.pass(20 * minute);
  expect(box.looks()).toBe(5);
  // And only what is news is written.
  expect(box.store.values('account.state')[0]?.body.readAt).toBe(1000);
});

test('whoever asks gets a look at once, but there are thirty seconds between two', async () => {
  const box = await world(subscription);
  box.app(false);
  await box.pass(30 * second);
  void box.ask();
  expect(box.looks()).toBe(2);
  void box.ask();
  void box.ask();
  await box.pass(25 * second);
  expect(box.looks()).toBe(2);
  await box.pass(5 * second);
  expect(box.looks()).toBe(3);
  await box.pass(5 * minute);
  expect(box.looks()).toBe(3);
});

test('there is one look at a time, and who asks meanwhile gets another one after it', async () => {
  const box = await world(subscription);
  box.app(false);
  await box.pass(30 * second);
  const end = box.hangs();
  void box.ask();
  void box.ask();
  await box.pass(minute);
  void box.ask();
  expect(box.looks()).toBe(2);
  end();
  await box.pass(5 * second);
  expect(box.looks()).toBe(3);
});

test('whoever asks hears of it once the box has looked, and when that was', async () => {
  const box = await world(subscription);
  box.app(false);
  await box.pass(30 * second);
  const heard = vi.fn<(looked: unknown) => void>();
  const end = box.hangs();
  void box.ask().then(heard);
  await box.pass(minute);
  // Too late for the look that runs, so it is for the next one.
  const next = box.ask();
  expect(heard).not.toHaveBeenCalled();
  end();
  await box.pass(5 * second);
  expect(heard).toHaveBeenCalledWith({ at: 1000 + 30 * second });
  expect(await next).toEqual({ at: 1000 + 95 * second });
  box.finds('no answer');
  const none = box.ask();
  await box.pass(30 * second);
  expect(await none).toEqual({ at: null });
  // Nobody waits for ever for a box that ends.
  const last = box.ask();
  await box.end();
  expect([await last, await box.ask()]).toEqual([{}, {}]);
});

test('a no that may only be a keychain that does not open is no answer either', async () => {
  const box = await world(subscription);
  box.finds({ ...nobody, isUnsure: true });
  await box.pass(5 * minute);
  expect(box.looks()).toBe(2);
  expect(box.states()).toEqual({ [idOf(subscription)]: true });
  await box.pass(30 * second);
  expect(box.looks()).toBe(3);
});

test('after a sleep it is looked at once, also without an app', async () => {
  const box = await world(subscription);
  box.app(false);
  await box.pass(minute);
  box.finds(nobody);
  await box.jump(60 * minute);
  expect(box.looks()).toBe(2);
  expect(box.states()).toEqual({ [idOf(subscription)]: false });
});

test('a clock that was put back does not keep it from looking', async () => {
  const box = await world(subscription);
  await box.pass(minute);
  await box.jump(-24 * 60 * minute);
  expect(box.looks()).toBe(2);
});

test('a box that has ended looks no more, whoever asks', async () => {
  const box = await world(subscription);
  await box.pass(minute);
  await box.end();
  void box.ask();
  await box.pass(minute);
  expect(box.looks()).toBe(1);
});
