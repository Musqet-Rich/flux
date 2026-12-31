// @full-writes
import { expect, test } from 'vitest';

import { freeRoom } from '../../test/free-room.ts';
import { searchWorld, sessionOf } from '../../test/search-world.ts';

const [one, two] = [sessionOf('one'), sessionOf('two')];

test('on a full disk nothing is written, and it is said once', async () => {
  const world = await searchWorld();
  freeRoom(1000);
  world.created(two, 'relay');
  world.work();
  world.say(two, 'relay');
  world.work();
  expect(await world.ask('relay')).toMatchObject({ error: { code: 'failed' } });
  expect(world.warnings).toHaveLength(1);
});

test('messages that a full disk keeps out of the index are owed, and found once there is room', async () => {
  const world = await searchWorld();
  world.created(one, 'relay');
  world.work();
  const giveBack = freeRoom(1000);
  // Nothing is missing yet.
  expect(await world.ask('relay')).not.toHaveProperty('unfinished');
  world.say(one, 'relay');
  expect(await world.ask('relay')).toMatchObject({ hits: [{}], unfinished: true });
  giveBack();
  world.work();
  const answer = await world.ask('relay');
  expect(answer).toMatchObject({ hits: [{}, {}] });
  expect(answer).not.toHaveProperty('unfinished');
});
