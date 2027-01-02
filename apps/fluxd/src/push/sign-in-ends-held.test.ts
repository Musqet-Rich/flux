import { expect, test } from 'vitest';

import { signInStage } from '../../test/sign-in-stage.ts';
import { signInEnds } from './sign-in-ends.ts';

// When the notice of a sign-in that ends is held back, and from when a day counts.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
// It is noon where the test begins.
const night = { from: '11:00', to: '13:00', zone: 'UTC' };

test.each([
  ['an hour', HOUR],
  ['three days', 3 * DAY],
])('a clock that is put back by %s rings again a day later', async (_, by) => {
  const { world, says, goes, all } = await signInStage();
  says({ signInEnds: world.now() + 4 * DAY });
  await world.round();
  world.pass(-by);
  await world.round();
  await goes(23 * HOUR);
  expect(all()).toHaveLength(1);
  await goes(2 * HOUR);
  expect(all()).toHaveLength(2);
});

test('a computer that starts with a clock years behind rings once a day all the same', async () => {
  const { world, says, all } = await signInStage();
  says({ signInEnds: world.now() + 5 * DAY });
  await world.round();
  expect(all()).toHaveLength(1);
  world.pass(-3000 * DAY);
  await world.restart();
  await world.round();
  world.pass(3000 * DAY);
  await world.round();
  await world.round();
  expect(all()).toHaveLength(1);
});

test('a day with no phone to tell does not count', async () => {
  const { world, phone, says } = await signInStage();
  world.at().targets.gone(phone.id, phone.endpoint);
  says({ signInEnds: world.now() + DAY });
  await world.round();
  await world.round();
  expect(world.posts).toEqual([]);
  const later = await world.phone();
  await world.round();
  await world.round();
  expect(world.got(later)).toHaveLength(1);
});

test('it has the switch of work that stops, and not of what needs you', async () => {
  const { world, says, all } = await signInStage();
  world.set({ 'work-stops': false });
  says({ signInEnds: world.now() + DAY });
  await world.round();
  expect(all()).toEqual([]);
  world.set({ 'work-stops': true, 'needs-you': false });
  await world.round();
  expect(all()).toHaveLength(1);
});

test('a switch that goes off holds back what waits', async () => {
  const { world, says, all } = await signInStage();
  world.set({ quiet: night });
  says({ signInEnds: world.now() + DAY });
  await world.round();
  world.set({ 'work-stops': false });
  world.pass(HOUR);
  await world.round();
  expect(all()).toEqual([]);
});

test('one that does not get out is not begun anew at each look', async () => {
  const { world, says } = await signInStage();
  world.answer({ came: 'unreached' });
  says({ signInEnds: world.now() + DAY });
  for (const _ of Array.from({ length: 60 })) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- one after the other
    await world.round();
  }
  // It is tried more and more seldom.
  expect(world.posts.length).toBeLessThan(20);
});

test('it waits for quiet hours to end, and then a day counts from there', async () => {
  const { world, says, goes, all } = await signInStage();
  world.set({ quiet: night });
  says({ signInEnds: world.now() + 5 * DAY });
  await world.round(30 * MINUTE);
  await world.round(20 * MINUTE);
  expect(all()).toEqual([]);
  await world.round(20 * MINUTE);
  expect(all()).toHaveLength(1);
  world.set({ quiet: null });
  await goes(23 * HOUR);
  expect(all()).toHaveLength(1);
  await goes(2 * HOUR);
  expect(all()).toHaveLength(2);
});

test('a second phone that gets it hours later does not move the day', async () => {
  const { world, says, goes, all } = await signInStage();
  says({ signInEnds: world.now() + 5 * DAY });
  await world.round();
  await goes(20 * HOUR);
  const { box, store, file, targets } = world.at();
  const notice = signInEnds({ self: box.id, store, file, now: world.now, targets });
  notice.came({ session: 'box:sign-in', since: Number(file.reason('box:sign-in')) });
  await goes(5 * HOUR);
  expect(all()).toHaveLength(2);
});

test('all that waited while notifications were off for days is one', async () => {
  const { world, says, goes, all } = await signInStage();
  world.set({ 'muted-until': world.now() + 2 * DAY + 30 * MINUTE });
  says({ signInEnds: world.now() + 6 * DAY });
  await goes(2 * DAY);
  expect(all()).toEqual([]);
  await goes(20 * HOUR);
  expect(all()).toHaveLength(1);
});

test('somebody who signs in again before quiet hours are over is not told', async () => {
  const { world, says, goes, all } = await signInStage();
  world.set({ quiet: night });
  says({ signInEnds: world.now() + DAY });
  await world.round();
  says({ signInEnds: world.now() + 300 * DAY });
  await goes(3 * HOUR);
  expect(all()).toEqual([]);
  // That nobody was told is known, so another one that ends is not held back for a day.
  says({ signInEnds: world.now() + DAY });
  await world.round();
  expect(all()).toHaveLength(1);
});

test('one that could not get out and is over by then is not held back either', async () => {
  const { world, says, all } = await signInStage();
  world.answer({ came: 'unreached' });
  says({ signInEnds: world.now() + DAY });
  await world.round();
  const tried = all().length;
  says({ signInEnds: world.now() + 300 * DAY });
  world.answer({ came: 'sent' });
  await world.round();
  await world.round();
  expect(all()).toHaveLength(tried);
  says({ signInEnds: world.now() + DAY });
  await world.round();
  expect(all()).toHaveLength(tried + 1);
});

test('signed out takes its place, and never stands beside it', async () => {
  const { world, says, session, goes, all } = await signInStage();
  says({ signInEnds: world.now() + 2 * HOUR });
  await goes(4 * HOUR);
  says({ signedIn: false });
  session();
  await goes(2 * DAY);
  expect(all()).toEqual(['Sign in again soon', 'Signed out']);
});
