import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { type CompactWorld, compactWorld } from '../../test/compact-world.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { SignInFound } from '../agent/agent.ts';
import type { ScriptedOptions } from '../agent/script.ts';

// Compacting that somebody asked for, once another account is to pay than paid for the last turn.

const { subscription, idOf, pick } = signIns;
const second = { ...subscription, account: { ...subscription.account, email: 'two@b.invalid' } };
const other = idOf(second);
const keyPays = { pays: 'api', others: [signIns.key] } as const satisfies SignInFound;
// Far more than any of these needs.
const mostLooks = 20;
const sizes = '10k';

interface World extends CompactWorld {
  readonly session: string;
  // Signs in to the other one, and picks it.
  readonly change: () => void;
  readonly signIn: (found: SignInFound) => void;
  readonly ask: () => void;
  // Until nothing is asked for any more, or something is in its way.
  readonly settled: () => Promise<void>;
  // Until it was compacted, or looked at who pays too often for that.
  readonly done: () => Promise<void>;
  // How often it was looked at who pays since the last turn.
  readonly looks: () => number;
}

interface Given extends Pick<ScriptedOptions, 'compact'> {
  // The message of the first turn.
  readonly first?: string;
  // What pays for it, in place of the first account. What it asks about is answered with yes.
  readonly found?: SignInFound;
}

// One turn has been paid for.
const world = async ({ compact, first = sizes, found: before }: Given = {}): Promise<World> => {
  let found: SignInFound = before ?? subscription;
  let looks = 0;
  const made = await compactWorld({
    ...(compact && { compact }),
    signIn: () => {
      looks += 1;
      // Without an end to it, a test would hold up all the others instead of failing.
      return looks > mostLooks ? 'no answer' : found;
    },
  });
  const { box } = made;
  const { session } = box.open(first);
  if (before) {
    await box.until(() => box.state(session)?.why === 'sign_in');
    signIns.answer(box, session, 'use');
    box.sessions.look();
  }
  await box.turns(session, 1);
  looks = 0;
  return {
    ...made,
    session,
    change: () => {
      found = second;
      pick(box, other);
      box.sessions.look();
    },
    signIn: (now) => {
      found = now;
    },
    ask: () => {
      box.command('session.compact', { wanted: true }, { to: session });
    },
    settled: () =>
      box.until(() => {
        const { afterTurn, doing, run } = box.state(session) ?? {};
        return doing === 'none' && (!afterTurn?.compact || run !== 'finished');
      }),
    done: () => box.until(() => box.state(session)?.context === 5000 || looks > mostLooks),
    looks: () => looks,
  };
};

// In the year 2096.
const outUntil = 4_000_000_000_000;

const isOut = ({ box }: World, account = other): void => {
  const body = { account, signedIn: true, outUntil, readAt: 1 };
  box.store.append([{ kind: 'account.state', body }]);
};

test('it is done once, by an agent of the account that was picked since', async () => {
  const { box, session, change, ask, settled, looks, compacted, started, notes } = await world();
  change();
  ask();
  await settled();
  expect(notes(session)).toEqual(['The context was compacted, from 10,000 to 5,000 tokens.']);
  expect(looks()).toBeLessThan(5);
  expect([compacted.length, started.length]).toEqual([1, 2]);
  // That agent goes on with what comes next, and the same account pays.
  box.send(session, sizes);
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session).at(-1)).toMatchObject({ account: other });
  expect([compacted.length, started.length]).toEqual([1, 2]);
  expect(box.troubles).toEqual([]);
});

const outOf = ({ box }: World, account = other): number | null | undefined =>
  box.store.values('account.state').find(({ body }) => body.account === account)?.body.outUntil;

test('an account that is used up has it wait, and it is done once that can pay', async () => {
  const all = await world();
  const { box, session, change, ask, settled, done, looks, compacted, started } = all;
  change();
  isOut(all);
  ask();
  await settled();
  expect(box.state(session)).toMatchObject({ run: 'waiting_for_account', why: 'no_account' });
  expect([compacted.length, started.length]).toEqual([0, 1]);
  // Picked again it is tried.
  change();
  await done();
  expect(box.state(session)).toMatchObject({ afterTurn: null, context: 5000 });
  expect(looks()).toBeLessThan(8);
  expect([compacted.length, started.length]).toEqual([1, 2]);
  // That does not show that it works, and a turn on it does. Nobody has to pick it once more for that.
  expect(outOf(all)).toBe(outUntil);
  box.send(session, sizes);
  await box.turns(session, 2);
  expect(box.bodies('turn.ended', session).at(-1)).toMatchObject({ account: other });
  expect(outOf(all)).toBeNull();
});

test('an account that is refused meanwhile has it fail once, and the session says so', async () => {
  const all = await world({ compact: () => Promise.resolve('The account was refused.') });
  const { session, change, ask, settled, looks, compacted, notes } = all;
  change();
  ask();
  await settled();
  expect(notes(session)).toEqual([expect.stringContaining('The account was refused.')]);
  expect(compacted).toHaveLength(1);
  expect(looks()).toBeLessThan(5);
});

test('with the same account the agent that runs does it', async () => {
  const { session, ask, settled, looks, compacted, started, notes } = await world();
  ask();
  await settled();
  expect(notes(session)).toHaveLength(1);
  expect([compacted.length, started.length]).toEqual([1, 1]);
  expect(looks()).toBeLessThan(5);
});

test('one that its size asks for is not left out, and comes before the message', async () => {
  const { box, session, change, set, looks, compacted } = await world({ first: '250k' });
  set(200_000);
  change();
  box.send(session, sizes);
  await box.turns(session, 2);
  expect(compacted).toEqual([[250_000, expect.any(String)]]);
  expect(box.bodies('turn.ended', session).at(-1)).toMatchObject({ account: other });
  expect(looks()).toBeLessThan(5);
});

test('a key paid, and the account that is to pay now was never used here', async () => {
  const all = await world({ found: keyPays });
  const { box, signIn, ask, settled, compacted, looks } = all;
  signIn(subscription);
  ask();
  await settled();
  expect(compacted).toHaveLength(1);
  expect(looks()).toBeLessThan(5);
  expect(box.store.values('account.using').map(({ body }) => body.account)).toEqual([
    idOf(subscription),
  ]);
});

const refuses = { compact: () => Promise.resolve('You have hit your limit.') };
const refused = [expect.stringContaining('You have hit your limit.')];

test('an account that was used up and is refused again stays used up', async () => {
  const all = await world(refuses);
  const { session, change, ask, settled, notes } = all;
  isOut(all);
  change();
  ask();
  await settled();
  expect(notes(session)).toEqual(refused);
  expect(outOf(all)).toBe(outUntil);
});

test('and so does a key', async () => {
  const all = await world(refuses);
  const { box, session, signIn, ask, notes } = all;
  signIn(keyPays);
  ask();
  await box.until(() => box.state(session)?.why === 'sign_in');
  const key = `${BOX}.${String(box.state(session)?.foundSignIns?.[0]?.id)}`;
  isOut(all, key);
  signIns.answer(box, session, 'use');
  box.sessions.look();
  await box.until(() => notes(session).length > 0);
  expect(notes(session)).toEqual(refused);
  expect(outOf(all, key)).toBe(outUntil);
});
