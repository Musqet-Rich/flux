import { expect, test } from 'vitest';

import { accountStage } from '../../test/account-stage.ts';

// When it is not told, or only later, and what it goes by.

const MINUTE = 60_000;
const HOUR = 60 * 60_000;
const plan = 'org/someone@example.com/subscription';
const waiting = { run: 'waiting_for_account', why: 'no_account' } as const;
const night = { from: '11:00', to: '13:00', zone: 'UTC' };

test.each([
  ['an older version wrote it', { outUntil: Date.UTC(2027, 0) }],
  ['a later version wrote it', { outUntil: Date.UTC(2027, 0), out: { why: 'rain' } }],
  ['its time is over', { outUntil: 5, out: { why: 'limit', resets: 5 } }],
  ['it can be used', { out: { why: 'limit' } }],
])('nobody is told of an account when %s', async (_, state) => {
  const { world, says, session, titles } = await accountStage();
  says(state);
  session();
  await world.round();
  expect(titles()).toEqual([]);
});

test('it waits for quiet hours to end', async () => {
  const { world, out, session, titles } = await accountStage();
  world.set({ quiet: night });
  out();
  session();
  await world.round();
  expect(titles()).toEqual([]);
  world.pass(HOUR);
  await world.round();
  expect(titles()).toEqual(['Account used up']);
});

test('what works again by the end of quiet hours is not told', async () => {
  const { world, out, session, tries, works, titles } = await accountStage();
  world.set({ quiet: night });
  out('limit', null);
  const one = session();
  await world.round();
  world.pass(30 * MINUTE);
  tries(one);
  works(one);
  world.pass(HOUR);
  await world.round();
  expect(titles()).toEqual([]);
});

test('a try that is under way at the end of quiet hours rings only if it fails', async () => {
  const { world, out, session, tries, titles } = await accountStage();
  world.set({ quiet: night });
  out('limit', null);
  const one = session();
  await world.round();
  world.pass(HOUR);
  tries(one);
  await world.round();
  expect(titles()).toEqual([]);
  out('limit', null);
  world.at().state(one, waiting);
  await world.round();
  expect(titles()).toEqual(['Account used up']);
});

test('what nobody was told of, as the work was given up, is told when it stops again', async () => {
  const { world, out, session, titles } = await accountStage();
  world.set({ quiet: night });
  out();
  const one = session();
  await world.round();
  world.at().state(one, { run: 'finished' });
  await world.round();
  world.pass(HOUR);
  await world.round();
  expect(titles()).toEqual([]);
  session();
  await world.round();
  expect(titles()).toEqual(['Account used up']);
});

test('it has a switch of its own', async () => {
  const { world, out, session, titles } = await accountStage();
  world.set({ 'work-stops': false });
  out();
  session();
  await world.round();
  expect(titles()).toEqual([]);
  world.set({ 'needs-you': false, 'work-stops': true });
  await world.round();
  expect(titles()).toEqual(['Account used up']);
});

test('a switch that goes off holds back what waits', async () => {
  const { world, out, session, titles } = await accountStage();
  world.set({ quiet: night });
  out();
  session();
  await world.round();
  world.set({ 'work-stops': false });
  world.pass(HOUR);
  await world.round();
  expect(titles()).toEqual([]);
});

test('the account that was picked counts, and the name that was given', async () => {
  const { world, phone, out, session } = await accountStage();
  const box = world.at().box.id;
  const set = (sort: string, value: string): void => {
    world.at().store.append([{ kind: 'setting', body: { name: `box/${box}/${sort}`, value } }]);
  };
  out();
  set('current', 'org/other@example.com/subscription');
  session();
  await world.round();
  expect(world.posts).toEqual([]);
  set('current', plan);
  set('name', 'the\nattic');
  await world.round();
  expect(world.got(phone)[0]?.text).toContain('Work on the attic has stopped.');
  expect(JSON.stringify(world.got(phone))).not.toContain('example.com');
});
