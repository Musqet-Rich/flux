import { expect, test } from 'vitest';

import { type PushWorld, pushWorld } from '../../test/push-world.ts';

const says = (world: PushWorld, more: object = {}): void => {
  const body = { version: '3.0.0', features: [], ...more };
  world.at().store.append([{ kind: 'box.info', body }]);
};
const tags = (world: PushWorld, phone: Awaited<ReturnType<PushWorld['phone']>>): string[] =>
  world.got(phone).map(({ tag }) => tag);

test('little room on the disk is told once until it was over, also after a restart', async () => {
  const world = await pushWorld();
  const phone = await world.phone();
  says(world);
  await world.round();
  expect(world.posts).toEqual([]);
  const first = world.now();
  says(world, { diskLow: first });
  await world.round();
  await world.round();
  says(world, { diskLow: first, name: 'harbour' });
  await world.restart();
  await world.round();
  expect(world.got(phone)).toEqual([
    {
      title: 'Little disk space',
      text: 'The disk of your box is nearly full. Make room there, or Flux can soon write nothing more.',
      tag: 'box:disk',
    },
  ]);
  says(world);
  await world.round();
  says(world, { diskLow: world.now() });
  await world.round();
  expect(tags(world, phone)).toEqual(['box:disk', 'box:disk']);
});

test('that the sessions may open no more is told once, beside the other', async () => {
  const world = await pushWorld();
  const phone = await world.phone();
  const at = world.now();
  says(world, { opensRefused: at });
  await world.round();
  says(world, { opensRefused: at, diskLow: world.now() });
  await world.round();
  expect(tags(world, phone)).toEqual(['box:opens', 'box:disk']);
  expect(world.got(phone)[0]?.text).toBe(
    'Your agents have opened 200 sessions within 24 hours, so they may open no more for now. You still can.',
  );
});

test('it waits for quiet hours to end, and is not told if it is over by then', async () => {
  const world = await pushWorld();
  const phone = await world.phone();
  const night = { from: '11:00', to: '13:00', zone: 'UTC' };
  world.set({ 'needs-you': true, quiet: night });
  says(world, { diskLow: world.now(), opensRefused: world.now() });
  await world.round();
  expect(world.posts).toEqual([]);
  says(world, { diskLow: world.now() - 60_000 });
  world.pass(60 * 60_000);
  await world.round();
  expect(tags(world, phone)).toEqual(['box:disk']);
});

test('who wants to hear of nothing hears of neither', async () => {
  const world = await pushWorld();
  await world.phone();
  world.set({ 'needs-you': false });
  says(world, { diskLow: world.now(), opensRefused: world.now() });
  await world.round();
  expect(world.posts).toEqual([]);
});
