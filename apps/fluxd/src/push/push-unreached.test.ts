// @full-writes
import { expect, test } from 'vitest';

import { TURN } from '../../test/desk-in.ts';
import { pushWorld } from '../../test/push-world.ts';

const minute = 60_000;
const needsYou = { run: 'needs_you', why: 'question' } as const;

test('with no way to the service it goes on trying, and tells it once that is back', async () => {
  const world = await pushWorld();
  const phone = await world.phone();
  world.answer({ came: 'unreached' });
  world.at().state(world.at().begin('One'), needsYou);
  await world.round();
  await world.round(minute / 2);
  expect(world.posts).toHaveLength(2);
  await world.round(60 * minute);
  await world.round(60 * minute);
  await world.round(60 * minute);
  await world.round(8 * minute - 1);
  expect(world.posts).toHaveLength(5);
  await world.round(1);
  expect(world.posts).toHaveLength(6);
  await world.restart();
  world.posts.length = 0;
  world.answer({ came: 'sent' });
  await world.round(8 * minute);
  await world.round(8 * minute);
  expect(world.got(phone)).toHaveLength(1);
  expect(world.at().file.next()).toBeUndefined();
});

test('with no way to the service for twelve hours it is given up', async () => {
  const world = await pushWorld();
  await world.phone();
  world.answer({ came: 'unreached' });
  world.at().state(world.at().begin('One'), needsYou);
  await world.round();
  await world.round(12 * 60 * minute - 1);
  expect(world.at().file.next()).toBeDefined();
  await world.round(8 * minute);
  expect(world.posts).toHaveLength(3);
  expect(world.at().file.next()).toBeUndefined();
});

test('what is seen or over while there is no way to the service is not told any more', async () => {
  const world = await pushWorld();
  await world.phone();
  world.answer({ came: 'unreached' });
  const [seen, over] = [world.at().begin('Seen'), world.at().begin('Over')];
  world.at().state(seen, needsYou);
  world.at().state(over, needsYou);
  await world.round();
  await world.round(60 * minute);
  expect(world.posts).toHaveLength(4);
  const body = { name: 'seen', value: TURN } as const;
  world.at().store.append([{ kind: 'session.mark', session: seen, body }]);
  world.at().state(over, { run: 'working' });
  world.answer({ came: 'sent' });
  await world.round(8 * minute);
  expect(world.posts).toHaveLength(4);
  expect(world.at().file.next()).toBeUndefined();
});

test('once the service is there, its own trouble still has only four tries', async () => {
  const world = await pushWorld();
  await world.phone();
  world.answer({ came: 'unreached' });
  world.at().state(world.at().begin('One'), needsYou);
  await world.round();
  await world.round(8 * minute);
  await world.round(8 * minute);
  await world.round(8 * minute);
  await world.round(8 * minute);
  expect(world.posts).toHaveLength(5);
  world.answer({ came: 'later' });
  await world.round(8 * minute);
  await world.round(8 * minute);
  await world.round(8 * minute);
  await world.round(8 * minute);
  await world.round(8 * minute);
  expect(world.posts).toHaveLength(9);
  expect(world.at().file.next()).toBeUndefined();
});
