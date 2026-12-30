// @full-writes
import { stat } from 'node:fs/promises';
import { expect, test } from 'vitest';

import { fullDisk } from '../../test/full-disk.ts';
import { ended, type HandAgent, handAgent } from '../../test/hand-agent.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { RunningBox } from '../../test/start-box.ts';
import type { SignInFound } from '../agent/agent.ts';

// Whoever writes asks for another look at who pays. That holds also if something has to be put
// right first.

const { and, managed, subscription } = signIns;
const opened = { kind: 'turn-opened', by: 'message' } as const;
const none = { kind: 'background', work: [] } as const;
const some = {
  kind: 'background',
  work: [{ id: '00000000-0000-4000-8000-000000000001', description: 'Tests' }],
} as const;

interface Out {
  readonly box: RunningBox;
  readonly hand: HandAgent;
  readonly session: string;
  readonly disk: ReturnType<typeof fullDisk>;
  // Of the looks at the sign-in from now on.
  readonly looking: PromiseWithResolvers<SignInFound>;
  readonly looks: () => number;
}

// It was signed out, and its agent runs.
const outOfAccount = async (end: () => Promise<void>): Promise<Out> => {
  const hand = handAgent({ end });
  const looking = Promise.withResolvers<SignInFound>();
  let looks = 0;
  const signIn = (): Promise<SignInFound> => {
    looks += 1;
    return looks === 1 ? Promise.resolve(subscription) : looking.promise;
  };
  const disk = fullDisk((kinds) => kinds.includes('session.state'));
  disk.full = false;
  const box = await runningBox({ ...hand.agent, signIn }, { around: disk.around });
  const { session, id } = box.open('hello');
  await hand.gave(1);
  const out = { how: 'out', why: 'signed-out', reason: 'Signed out.' } as const;
  hand.tell(opened, some, { kind: 'turn-ended', answered: [id], usage: [], ...out });
  return { box, hand, session, disk, looking, looks: () => looks };
};

test('a message that came while the agent was being ended gets its turn after that', async () => {
  const gone = Promise.withResolvers<void>();
  const out = await outOfAccount(() => gone.promise);
  const { box, hand, session, disk, looking } = out;
  looking.resolve(subscription);
  expect(box.state(session)?.run).toBe('waiting_for_account');
  disk.full = true;
  hand.tell(none);
  disk.full = false;
  box.send(session, 'more');
  await stat('.');
  // What it would sign in with by then is what counts.
  expect(out.looks()).toBe(1);
  gone.resolve();
  await hand.gave(2);
  expect(box.state(session)?.run).toBe('working');
});

test('a look at who pays starts nothing while something is still to be put right', async () => {
  const out = await outOfAccount(() => Promise.resolve());
  const { box, hand, session, disk, looking } = out;
  const more = box.send(session, 'more');
  disk.full = true;
  hand.tell(none);
  await box.until(() => box.troubles.length > 0);
  await stat('.');
  disk.full = false;
  looking.resolve(subscription);
  await stat('.');
  expect(box.bodies('msg.user', session)).toHaveLength(1);
  box.sessions.look();
  await hand.gave(2);
  const last = box.send(session, 'last');
  const refused = { how: 'out', why: 'signed-out', reason: 'Again.' } as const;
  hand.tell(opened, { kind: 'turn-ended', answered: [more], usage: [], ...refused });
  // That it was asked for once does not count for the turns after it.
  expect(box.queue(session)).toMatchObject([{ id: last }]);
  await stat('.');
  expect(out.looks()).toBe(3);
  expect(box.bodies('turn.ended', session)).toMatchObject([
    { how: 'out' },
    { how: 'out', read: [more] },
  ]);
});

test('a message that came while managed settings ended the agent gets its look', async () => {
  const gone = Promise.withResolvers<void>();
  const ending = Promise.withResolvers<void>();
  const hand = handAgent({
    end: () => {
      ending.resolve();
      return gone.promise;
    },
  });
  const finds = [subscription, and(managed), subscription].values();
  const signIn = (): Promise<SignInFound> => Promise.resolve(finds.next().value as SignInFound);
  const box = await runningBox({ ...hand.agent, signIn });
  const { session, id } = box.open('hello');
  await hand.gave(1);
  hand.tell(opened, ended([id]));
  box.send(session, 'more');
  await ending.promise;
  box.send(session, 'again');
  gone.resolve();
  await hand.gave(2);
  expect(box.bodies('msg.user', session)).toHaveLength(2);
});

test('an agent that is ended while who pays is looked at is gone before the next starts', async () => {
  const gone = Promise.withResolvers<void>();
  const { box, hand, session, disk, looking } = await outOfAccount(() => gone.promise);
  box.send(session, 'more');
  await stat('.');
  disk.full = true;
  hand.tell(none);
  disk.full = false;
  box.sessions.look();
  looking.resolve(subscription);
  await stat('.');
  expect(box.bodies('msg.user', session)).toHaveLength(1);
  gone.resolve();
  await hand.gave(2);
});

test('a message that came while nothing could be written gets its look later', async () => {
  const out = await outOfAccount(() => Promise.resolve());
  const { box, hand, session, disk, looking } = out;
  looking.resolve(subscription);
  disk.full = true;
  hand.tell(none);
  await box.until(() => box.troubles.length > 1);
  box.send(session, 'more');
  // Who pays is of no use yet.
  expect(out.looks()).toBe(1);
  disk.full = false;
  box.sessions.look();
  await hand.gave(2);
});
