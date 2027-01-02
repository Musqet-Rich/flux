import { expect, test } from 'vitest';

import { accountStage } from '../../test/account-stage.ts';
import { boxAccounts } from '../session/box-accounts.ts';

const MINUTE = 60_000;
const HOUR = 60 * 60_000;
const plan = 'org/someone@example.com/subscription';
const waiting = { run: 'waiting_for_account', why: 'no_account' } as const;
const elsewhere = 'elsewhere'.padEnd(22, '_');

test('ten sessions that stop for one account ring once, also after a restart', async () => {
  const { world, phone, out, session } = await accountStage();
  const resets = world.now() + 2 * HOUR;
  out();
  for (const _ of Array.from({ length: 10 })) session();
  await world.round();
  await world.round();
  await world.restart();
  session();
  await world.round();
  expect(world.got(phone)).toEqual([
    {
      title: 'Account used up',
      text: 'Work on harbour has stopped. It goes on by itself once the account can be used again.',
      tag: `box:account/${world.at().box.id}`,
      at: resets,
    },
  ]);
});

test.each([
  ['limit', 'Account used up', 'Work on harbour has stopped. It tries again by itself.'],
  [
    'billing',
    'Payment refused',
    'Work on harbour has stopped, as the payment for its account was refused. Put that right with the one who bills you. It tries again by itself.',
  ],
])('%s without a time names none, and each new try is quiet', async (why, title, text) => {
  const { world, phone, out, session, tries } = await accountStage();
  out(why, null);
  const one = session();
  await world.round();
  const again = async (): Promise<void> => {
    world.pass(30 * MINUTE);
    tries(one);
    await world.round();
    out(why, null);
    world.at().state(one, waiting);
    await world.round();
  };
  await again();
  await again();
  expect(world.got(phone)).toEqual([{ title, text, tag: `box:account/${world.at().box.id}` }]);
});

test('signed out is told, also right after the other', async () => {
  const { world, phone, says, out, session, titles } = await accountStage();
  out();
  session();
  await world.round();
  says({ signedIn: false });
  await world.round();
  await world.round();
  expect(titles()).toEqual(['Account used up', 'Signed out']);
  expect(world.got(phone)[1]?.text).toBe(
    'Work on harbour has stopped, as Claude Code is signed out there. Sign in on that computer itself.',
  );
});

test('it is told again once a turn worked in between, and not before', async () => {
  const { world, out, session, tries, works, titles } = await accountStage();
  const one = session({ run: 'working' });
  works(one);
  await world.round();
  // With nothing told there is nothing to take back.
  expect(world.at().file.reason('box:account')).toBeUndefined();
  out('limit', null);
  world.at().state(one, waiting);
  await world.round();
  tries(one);
  works(one);
  await world.round();
  out('limit', null);
  world.at().state(one, waiting);
  await world.round();
  expect(titles()).toHaveLength(2);
});

test('a turn that was cut short is no sign that it works', async () => {
  const { world, out, session, tries, works, titles } = await accountStage();
  out('limit', null);
  const one = session();
  await world.round();
  tries(one);
  works(one, plan, 'stopped');
  await world.round();
  out('limit', null);
  world.at().state(one, waiting);
  await world.round();
  expect(titles()).toHaveLength(1);
});

test('a turn that ends after the account was signed out is none either', async () => {
  const { world, says, session, works, titles } = await accountStage();
  says({ signedIn: false });
  session();
  const two = session({ run: 'working' });
  await world.round();
  works(two);
  await world.round();
  await world.round();
  expect(titles()).toHaveLength(1);
});

test('a session that is on another box by now counts for nothing', async () => {
  const { world, out, session, tries, works, titles } = await accountStage();
  const gone = (): string => {
    const one = session();
    const position = { log: world.at().store.log, seq: 1000 };
    const body = { box: elsewhere, how: 'taken', position };
    world.at().store.append([{ kind: 'session.owner', session: one, term: 2, body }]);
    return one;
  };
  out('limit', null);
  const moved = gone();
  await world.round();
  expect(titles()).toEqual([]);
  const one = session();
  await world.round();
  tries(one);
  works(moved);
  await world.round();
  out('limit', null);
  world.at().state(one, waiting);
  await world.round();
  expect(titles()).toHaveLength(1);
});

test('a time that is known only later is no news', async () => {
  const { world, out, session, titles } = await accountStage();
  out('limit', null);
  session();
  await world.round();
  out('limit');
  await world.round();
  expect(titles()).toHaveLength(1);
});

test('what no session told of is found at the next look', async () => {
  const { world, out, session, titles } = await accountStage();
  session();
  await world.round();
  out();
  world.at().desk.work();
  await world.at().desk.idle();
  expect(titles()).toEqual(['Account used up']);
});

test('a refused payment names no time, and a box without a name is yours', async () => {
  const { world, phone, out, session } = await accountStage();
  world
    .at()
    .store.append([{ kind: 'box.info', body: { version: '3.0.0', features: [], name: null } }]);
  out('billing');
  session();
  await world.round();
  expect(world.got(phone)[0]?.text).toMatch(/^Work on your box has stopped, as the payment/u);
  expect(world.got(phone)[0]?.at).toBeUndefined();
});

test('a turn that began before the account was tried again is no sign that it works', async () => {
  const { world, out, session, tries, works, titles } = await accountStage();
  out('limit', null);
  const [one, two] = [session(), session({ run: 'working' })];
  await world.round();
  works(two);
  await world.round();
  tries(one);
  await world.round();
  out('limit', null);
  world.at().state(one, waiting);
  await world.round();
  expect(titles()).toHaveLength(1);
});

test('a turn that something else paid for is no sign either', async () => {
  const { world, out, session, tries, works, titles } = await accountStage();
  out('limit', null);
  const [one, two] = [session(), session({ run: 'working' })];
  await world.round();
  tries(one);
  works(two, `${world.at().box.id}.key`);
  await world.round();
  out('limit', null);
  world.at().state(one, waiting);
  await world.round();
  expect(titles()).toHaveLength(1);
});

test.each([
  ['a little', 59 * MINUTE, 1],
  ['much', HOUR, 2],
])('a time that moved %s', async (_, by, rings) => {
  const { world, out, session, titles } = await accountStage();
  const resets = world.now() + 2 * HOUR;
  out('limit', resets);
  session();
  await world.round();
  out('limit', resets + by);
  await world.round();
  expect(titles()).toHaveLength(rings);
});

test('nobody is told while no session has stopped', async () => {
  const { world, out, session, titles } = await accountStage();
  out();
  session({ run: 'working' });
  session({ run: 'finished' });
  session({ run: 'waiting_for_account', why: 'service' });
  const gone = session();
  world.at().store.append([{ kind: 'session.deleted', session: gone, body: { deleted: true } }]);
  await world.round();
  expect(titles()).toEqual([]);
  expect(world.at().file.reason('box:account')).toBeUndefined();
});

test('one that only is not there any more is told as signed out, and again only after a turn worked', async () => {
  const { world, says, session, tries, works, titles } = await accountStage();
  const one = session({ run: 'working' });
  // A look found nobody, while the session runs on with what its agent holds.
  says({ signedIn: false, outUntil: 0 });
  await world.round();
  expect(titles()).toEqual([]);
  world.at().state(one, waiting);
  await world.round();
  expect(titles()).toEqual(['Signed out']);
  // Somebody signed in again, as a look finds.
  says({ outUntil: null });
  await world.round();
  says({ signedIn: false });
  await world.round();
  expect(titles()).toHaveLength(1);
  tries(one);
  works(one);
  await world.round();
  says({ signedIn: false, outUntil: 0 });
  world.at().state(one, waiting);
  await world.round();
  expect(titles()).toHaveLength(2);
});

test('who signs in to another account once one is used up is not told that nobody is', async () => {
  const { world, out, session, titles } = await accountStage();
  out();
  session();
  await world.round();
  const { store, box } = world.at();
  const accounts = boxAccounts(store, box.id, world.now);
  const other = { pays: 'subscription', email: 'other@example.com' } as const;
  // As a look writes it, before the session is tried again.
  store.append(accounts.seen('org/other@example.com/subscription', other, false));
  await world.round();
  expect(accounts.paying()).toMatchObject({ account: plan, signedIn: false });
  expect(titles()).toEqual(['Account used up']);
  store.append(accounts.signedOutAll());
  await world.round();
  expect(titles()).toEqual(['Account used up', 'Signed out']);
});
