// @full-writes
import type { AccountState, SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { type TeamThatRings, teamThatRings } from '../../test/team-that-rings.ts';

// What follows once the phone was told of the account, or could not be (5-accounts, 3.3).

const plan = 'org/someone@example.com/subscription';
const waiting = { run: 'waiting_for_account', why: 'no_account' } as const;
const told = 'Account used up: Work on your box has stopped. It tries again by itself.';
const ring = (how = 'waiting for an account'): string =>
  `Mend the gate: It needs an answer, and the Director is ${how}.`;

interface World extends TeamThatRings {
  readonly boss: string;
  readonly lead: string;
  readonly says: (state: Partial<AccountState>) => void;
  readonly out: () => void;
  // A turn of it comes to its end on the account.
  readonly works: (session: string) => void;
}

// Both are in a team, so neither rings for itself.
const stage = async (): Promise<World> => {
  const world = await teamThatRings();
  const boss = world.open('director');
  world.direct(boss);
  const lead = world.open('Mend the gate', 'director');
  const says = (state: Partial<AccountState>): void => {
    const body = { account: plan, signedIn: true, ...state, readAt: world.now() };
    world.at().store.append([{ kind: 'account.state', body }]);
  };
  world.at().store.append([{ kind: 'account.using', body: { account: plan } }]);
  says({});
  return {
    ...world,
    boss,
    lead,
    says,
    out: () => {
      says({ outUntil: world.now() + 3_600_000, out: { why: 'limit', resets: null } });
    },
    works: (session) => {
      says({ outUntil: null, out: null });
      const id = crypto.randomUUID();
      const body = { turn: id, how: 'finished', read: [], account: plan } as const;
      world.at().store.append([{ kind: 'turn.ended', session, term: 1, body }]);
      const turn = { id, openedBy: 'message', ended: world.now(), how: 'finished' } as const;
      world.state(session, { turn });
    },
  };
};

const stands = (world: World, state: Partial<SessionState> = waiting): void => {
  world.state(world.boss, { ...state, since: world.now() });
};

// Its time goes by, and the desk looks.
const passes = async ({ boss, round, waits }: World, minutes: number): Promise<void> => {
  waits([boss], minutes);
  await round();
  await round();
};

test('a Director that waits for the account does not ring beside what told of it', async () => {
  const world = await stage();
  world.out();
  stands(world);
  world.asks(world.lead);
  await world.round();
  await passes(world, 31);
  await world.restart();
  await passes(world, 90);
  expect(world.shown()).toEqual([told]);
});

test('nor does an open Lead without a Director', async () => {
  const world = await stage();
  world.direct(world.open('gone'));
  world.settle(world.boss);
  world.erase(world.boss);
  world.out();
  world.state(world.lead, waiting);
  world.asks(world.open('Paint the gate', world.lead));
  await world.round();
  world.waits([world.lead], 45);
  await world.round();
  await world.round();
  expect(world.shown()).toEqual([told]);
});

test('with the switch off nobody was told, so it rings', async () => {
  const world = await stage();
  world.set({ 'work-stops': false });
  world.out();
  stands(world);
  world.asks(world.lead);
  await world.round();
  await passes(world, 31);
  expect(world.shown()).toEqual([ring()]);
});

test('nor is a try of an account that nobody was told of a reason to wait longer', async () => {
  const world = await stage();
  world.set({ 'work-stops': false });
  world.out();
  stands(world);
  world.asks(world.lead);
  await world.round();
  await passes(world, 20);
  world.says({ outUntil: null, out: null });
  await world.round();
  world.out();
  await passes(world, 11);
  expect(world.shown()).toEqual([ring()]);
});

test('it rings for what came after the switch went off', async () => {
  const world = await stage();
  world.out();
  stands(world);
  await world.round();
  world.set({ 'work-stops': false });
  world.says({ signedIn: false });
  world.asks(world.lead);
  await passes(world, 31);
  expect(world.shown()).toEqual([told, ring()]);
});

test('a Director that stands for something else rings as ever', async () => {
  const world = await stage();
  world.out();
  const other = world.open('Another');
  world.state(other, waiting);
  stands(world, { run: 'waiting_for_account', why: 'service' });
  world.asks(world.lead);
  await world.round();
  await passes(world, 31);
  expect(world.shown()).toEqual([told, ring()]);
});

test('once the account works again, a Director that still gets nothing has 30 minutes', async () => {
  const world = await stage();
  world.out();
  stands(world);
  const other = world.open('Another');
  world.asks(world.lead);
  await world.round();
  await passes(world, 90);
  world.works(other);
  stands(world, { run: 'finished' });
  await passes(world, 28);
  expect(world.shown()).toEqual([told]);
  await passes(world, 3);
  expect(world.shown()).toEqual([told, ring('not answering')]);
});

const triedAgain = async (world: World): Promise<void> => {
  world.says({ outUntil: null, out: null });
  world.answer({ came: 'sent' });
  await world.round();
  world.out();
  await world.round();
  await world.round();
};

test.each([
  ['not reached', 'unreached'],
  ['busy', 'later'],
] as const)(
  'a service that was %s as the account was tried is told of it after that',
  async (_, came) => {
    const world = await stage();
    world.out();
    stands(world);
    world.answer({ came });
    await world.round();
    expect(world.posts).toHaveLength(1);
    await triedAgain(world);
    expect(world.posts).toHaveLength(2);
  },
);

test('what got to one phone is not told again, though another was not reached', async () => {
  const world = await stage();
  world.out();
  stands(world);
  const since = world.now();
  await world.round();
  const { id } = await world.phone();
  world.at().file.settle({ session: 'box:account', since }, [id], world.now());
  world.answer({ came: 'unreached' });
  await world.round();
  expect(world.posts).toHaveLength(2);
  await triedAgain(world);
  expect(world.posts).toHaveLength(2);
});
