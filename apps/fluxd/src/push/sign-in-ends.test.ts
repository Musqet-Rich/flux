import { expect, test } from 'vitest';

import { person } from '../../test/people.ts';
import { signInStage } from '../../test/sign-in-stage.ts';
import { logs } from '../log/test/logs.ts';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const plan = 'org/someone@example.com/subscription';
const other = 'org/other@example.com/subscription';

test('it is told 7 days before the end, and names the account, the box and the time', async () => {
  const { world, phone, says } = await signInStage();
  const ends = world.now() + 7 * DAY + 2 * HOUR;
  says({ signInEnds: ends });
  await world.round(HOUR);
  expect(world.posts).toEqual([]);
  await world.round(HOUR);
  await world.round();
  expect(world.got(phone)).toEqual([
    {
      title: 'Sign in again soon',
      text: 'The sign-in of someone@example.com on harbour ends soon. Sign in again on the box’s page before it ends.',
      tag: `box:sign-in/${world.at().box.id}`,
      at: ends,
    },
  ]);
});

test('then once a day until it is over, and nothing after that', async () => {
  const { world, says, goes, all } = await signInStage();
  says({ signInEnds: world.now() + 7 * DAY + HOUR });
  await goes(3 * DAY);
  expect(all()).toHaveLength(3);
  await goes(5 * DAY);
  expect(all()).toHaveLength(7);
  await goes(3 * DAY);
  expect(all()).toHaveLength(7);
});

test('a new sign-in ends it, and the next end is told of again', async () => {
  const { world, says, goes, all } = await signInStage();
  says({ signInEnds: world.now() + 2 * DAY });
  await world.round();
  says({ signInEnds: world.now() + 30 * DAY });
  await goes(22 * DAY);
  expect(all()).toHaveLength(1);
  await goes(2 * DAY);
  expect(all().length).toBeGreaterThan(1);
});

test('a restart rings no second time, and days slept through are not made up for', async () => {
  const { world, says, all } = await signInStage();
  says({ signInEnds: world.now() + 6 * DAY });
  await world.round();
  await world.restart();
  await world.round();
  await world.round();
  expect(all()).toHaveLength(1);
  world.pass(4 * DAY);
  await world.restart();
  await world.round();
  await world.round();
  expect(all()).toHaveLength(2);
});

test('two that end are one notice, and the first to end gives the time', async () => {
  const { world, phone, says, set, named, goes } = await signInStage();
  named(other, 'Work plan');
  const first = world.now() + 2 * DAY;
  set('next', other);
  says({ signInEnds: first + HOUR });
  says({ account: other, signInEnds: first });
  await goes(5 * HOUR);
  expect(world.got(phone)).toMatchObject([
    {
      text: 'The sign-ins of Work plan and someone@example.com on harbour end soon. Sign in again on the box’s page before the first one ends.',
      at: first,
    },
  ]);
});

test('one that comes to it later waits for the next day', async () => {
  const { world, phone, says, set, named, goes } = await signInStage();
  named(other, 'Work plan');
  says({ signInEnds: world.now() + 6 * DAY });
  await world.round();
  set('next', other);
  says({ account: other, signInEnds: world.now() + 5 * DAY });
  await goes(12 * HOUR);
  expect(world.got(phone)).toHaveLength(1);
  await goes(13 * HOUR);
  expect(world.got(phone)).toHaveLength(2);
  expect(world.got(phone)[1]?.text).toContain('Work plan and someone@example.com on harbour');
});

test.each(['current', 'next'] as const)('the one picked as %s counts', async (sort) => {
  const { world, phone, says, set, named } = await signInStage();
  named(other, 'Work plan');
  says({ account: other, signInEnds: world.now() + DAY });
  await world.round();
  expect(world.posts).toEqual([]);
  set(sort, other);
  set('name', 'the\nattic');
  await world.round();
  expect(world.got(phone)[0]?.text).toContain('The sign-in of Work plan on the attic ends soon.');
  set(sort, null);
  world.pass(2 * DAY);
  await world.round();
  expect(world.got(phone)).toHaveLength(1);
});

test('the one in use does not count once another is picked that is signed in', async () => {
  const { world, says, set, goes } = await signInStage();
  set('current', other);
  says({ account: other, signInEnds: world.now() + 300 * DAY });
  says({ signInEnds: world.now() + 5 * DAY });
  await goes(5 * DAY);
  expect(world.posts).toEqual([]);
});

test('it still counts if the one picked is signed out', async () => {
  const { world, phone, says, set } = await signInStage();
  set('current', other);
  says({ account: other, signedIn: false });
  says({ signInEnds: world.now() + 5 * DAY });
  await world.round();
  expect(world.got(phone)[0]?.text).toContain('The sign-in of someone@example.com on harbour');
});

test.each([
  ['missing', []],
  ['only spaces', ['  ']],
  ['its id', [other]],
])('an account whose name is %s is "an account", and its id is not shown', async (_, names) => {
  const { world, phone, says, set, named } = await signInStage();
  for (const name of names) named(other, name);
  set('current', other);
  says({ account: other, signInEnds: world.now() + DAY });
  await world.round();
  expect(world.got(phone)[0]?.text).toContain('The sign-in of an account on harbour ends soon.');
});

test.each([
  ['has no end', { signInEnds: null }],
  ['has not said it', {}],
  ['is signed out', { signedIn: false, signInEnds: Date.UTC(2026, 0, 16) }],
  ['is over', { signInEnds: Date.UTC(2026, 0, 15, 12) }],
])('nobody is told of a sign-in that %s', async (_, state) => {
  const { world, says } = await signInStage();
  says(state);
  await world.round();
  await world.round();
  expect(world.posts).toEqual([]);
});

test('what another box says of the account does not count', async () => {
  const { world } = await signInStage();
  const { box, store } = world.at();
  const full = await person();
  await box.members.add({ key: full.key, type: 'full' });
  const body = { account: plan, signedIn: true, signInEnds: world.now() + DAY, readAt: 1 };
  expect(store.take([logs.writer(full.id).text('account.state', body)])).toEqual(['taken']);
  await world.round();
  expect(world.posts).toEqual([]);
});
