// @full-writes
import type { AccountState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { bell } from '../../test/bell.ts';
import { ended, handAgent } from '../../test/hand-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { RunningBox } from '../../test/start-box.ts';
import type { AgentEvent, PartUsed, SignInFound } from '../agent/agent.ts';

// What an agent says of its account lands on the account that it runs on.

const minute = 60_000;
const hour = 60 * minute;
const { subscription } = signIns;
const second = { ...subscription, account: { ...subscription.account, email: 'two@b.invalid' } };
const [first, next] = [signIns.idOf(subscription), signIns.idOf(second)];

const used = (percent: number, resets = 2 * hour): AgentEvent => {
  const fiveHour: PartUsed = { percent, resets };
  return { kind: 'account-used', fiveHour };
};

interface World {
  readonly box: RunningBox;
  readonly finds: (found: SignInFound) => void;
  readonly pass: (time: number) => void;
  // Opens a session, and resolves once its agent has the message. Gives what has that agent say something.
  readonly runs: (text: string) => Promise<(...events: readonly AgentEvent[]) => void>;
  readonly state: (account: string) => AccountState | undefined;
}

const world = async (): Promise<World> => {
  let found: SignInFound = subscription;
  let time = 1000;
  const hand = handAgent();
  const said: ((event: AgentEvent) => void)[] = [];
  const { ring, until } = bell();
  const agent = {
    ...hand.agent,
    signIn: () => Promise.resolve(found),
    start: (options: Parameters<typeof hand.agent.start>[0]) => {
      said.push(options.onEvent);
      ring();
      return hand.agent.start(options);
    },
  };
  const box = await runningBox(agent, { now: () => time });
  return {
    box,
    finds: (other) => {
      found = other;
    },
    pass: (more) => {
      time += more;
    },
    runs: async (text) => {
      const count = said.length;
      box.open(text);
      await until(() => said.length > count);
      await hand.gave(count + 1);
      const tell = (...events: readonly AgentEvent[]): void => {
        for (const event of events) said[count]?.(event);
      };
      const { id = '' } = hand.given[count] ?? {};
      tell({ kind: 'turn-opened', by: 'message' }, { kind: 'message', id, state: 'read' });
      return tell;
    },
    state: (account) =>
      box.store.values('account.state').find(({ body }) => body.account === account)?.body,
  };
};

test('a session that still runs on the last account says nothing of the new one', async () => {
  const { box, finds, runs, state } = await world();
  const old = await runs('one');
  finds(second);
  signIns.pick(box, next);
  const fresh = await runs('two');
  old(used(80));
  expect(state(first)).toMatchObject({ fiveHour: 80 });
  expect(state(next)?.fiveHour).toBeUndefined();
  fresh(used(5));
  expect([state(first)?.fiveHour, state(next)?.fiveHour]).toEqual([80, 5]);
});

test('at the moment it runs out the last number is there, with why it is out', async () => {
  const { runs, pass, state } = await world();
  const tell = await runs('one');
  tell(used(90));
  pass(minute);
  const refused = { how: 'out', why: 'limit', reason: 'No more.', resetsAt: 2 * hour } as const;
  tell(used(100), { kind: 'turn-ended', answered: [], usage: [], ...refused });
  expect(state(first)).toMatchObject({
    fiveHour: 100,
    usageReadAt: 1000 + minute,
    outUntil: 2 * hour,
    out: { why: 'limit', resets: 2 * hour },
  });
});

test('a number of 100 alone stops nothing', async () => {
  const { box, runs, state } = await world();
  const tell = await runs('one');
  tell(used(100), ended([]));
  expect(state(first)).toMatchObject({ fiveHour: 100, outUntil: null });
  await runs('two');
  expect(box.bodies('turn.ended')).toHaveLength(1);
});

test('what had to wait is written without another word, also after the turn', async () => {
  const { box, pass, runs, state } = await world();
  const tell = await runs('one');
  tell(used(10), used(20), ended([]));
  expect(state(first)?.fiveHour).toBe(10);
  pass(15 * minute);
  box.sessions.retry();
  expect(state(first)?.fiveHour).toBe(20);
});
