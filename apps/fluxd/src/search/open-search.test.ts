import { expect, test } from 'vitest';

import { freeRoom } from '../../test/free-room.ts';
import { searchWorld, sessionOf } from '../../test/search-world.ts';

const [one, two] = [sessionOf('one'), sessionOf('two')];

test('finds titles, and what the operator and the agent said, the newest first', async () => {
  const world = await searchWorld();
  world.created(one, 'Mend the relay');
  world.say(one, 'Is the relay up?', 'operator');
  world.say(one, 'The Relay is up.\nAll of it.');
  world.say(one, 'relay: the box woke up', 'flux');
  world.work();
  const answer = await world.ask('RELAY');
  expect(answer).toMatchObject({
    hits: [
      {
        session: one,
        by: 'agent',
        text: 'The Relay is up. All of it.',
        found: [{ at: 4, length: 5 }],
      },
      { by: 'operator', text: 'Is the relay up?', title: 'Mend the relay' },
      { by: 'title', text: 'Mend the relay' },
    ],
  });
  expect(answer).not.toHaveProperty('unfinished');
  expect(answer).not.toHaveProperty('more');
  expect(await world.found('relay up')).toHaveLength(2);
  expect(await world.found('layed')).toEqual([]);
});

test('what is typed is never a question to the index', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  world.say(one, 'one "two" near three, and not four');
  world.work();
  const odd = ['"two', 'two"', '"', '""', '*', 'tw*', '-two', 'NEAR(one three)', 'one OR nothing'];
  const more = ['t:two', '^one', '{one} AND', "';--", '(', '\0', 'one + two', 'NOT', '\uD800'];
  const all = await Promise.all([...odd, ...more].map((text) => world.asker()(text)));
  expect(all.filter((answer) => 'error' in answer)).toEqual([]);
  const count = async (text: string): Promise<number> => (await world.found(text)).length;
  expect(await count('"two')).toBe(1);
  expect(await count('NEAR(one three)')).toBe(1);
  expect(await count('one OR nothing')).toBe(0);
  expect(await count('*')).toBe(0);
});

test('Chinese and Japanese are found inside a run of letters', async () => {
  const world = await searchWorld();
  world.created(one, '東京都に行く');
  world.say(one, '京の東');
  world.work();
  expect(await world.found('京都')).toEqual(['one: 東京都に行く']);
  expect(await world.found('東')).toHaveLength(2);
  expect(await world.found('都行')).toEqual([]);
});

test('a title that was replaced is not found, and a session is called by its new one', async () => {
  const world = await searchWorld();
  world.created(one, 'The old name');
  world.say(one, 'some words');
  world.renamed(one, 'The new name');
  world.work();
  expect(await world.found('old')).toEqual([]);
  expect(await world.found('new')).toEqual(['one: The new name']);
  expect(await world.ask('words')).toMatchObject({ hits: [{ title: 'The new name' }] });
});

test('a message that the agent was given twice is found once, as it was given last', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  world.given(one, 'm', 't1', 'the old relay');
  world.given(one, 'other', 't1', 'another relay');
  world.work();
  expect(await world.found('relay')).toHaveLength(2);
  // It is in the queue now, and not in the chat.
  world.back(one, 'm', 'the new relay');
  expect(await world.found('relay')).toEqual(['one: another relay']);
  world.given(one, 'm', 't2', 'the new relay');
  expect(await world.found('relay')).toEqual(['one: the new relay', 'one: another relay']);
  expect(await world.found('old')).toEqual([]);
});

test('a deleted session is out at once, and back if it is brought back', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  world.say(one, 'the relay');
  world.work();
  world.deleted(one);
  expect(await world.found('relay')).toEqual([]);
  world.deleted(one, false);
  expect(await world.found('relay')).toHaveLength(1);
});

test('what was written a moment ago is found', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  world.work();
  world.say(one, 'the relay');
  expect(await world.found('relay')).toEqual(['one: the relay']);
});

test('while older messages are still read it says so, and goes on where it was', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  for (let at = 0; at < 12; at += 1) world.say(one, `relay ${'word '.repeat(2000)}`);
  world.work(2);
  expect(await world.ask('relay')).toMatchObject({ unfinished: true });
  const before = (await world.found('relay')).length;
  expect(before).toBeGreaterThan(0);
  world.stop();
  world.start();
  world.work(1);
  expect((await world.found('relay')).length).toBeGreaterThan(before);
  world.work();
  expect(await world.found('relay')).toHaveLength(12);
  expect(await world.ask('relay')).not.toHaveProperty('unfinished');
});

test('there are never more than 50, and it says that there are more', async () => {
  const world = await searchWorld();
  world.created(one, 'x');
  for (let at = 0; at < 120; at += 1) world.say(one, `relay ${String(at)}`);
  world.work();
  const answer = await world.ask('relay');
  expect(answer).toMatchObject({ more: true });
  const found = await world.found('relay');
  expect(found).toHaveLength(50);
  expect(found[0]).toBe('one: relay 119');
  expect(await world.ask('relay 7')).not.toHaveProperty('more');
});

test('the next question of an app ends the one before, and not that of another', async () => {
  const world = await searchWorld();
  world.created(one, 'relay');
  world.work();
  const [first, second] = [world.asker(), world.asker()];
  const asked = [first('rel'), second('rela'), first('relay')];
  const overtaken = { error: { code: 'overtaken' } };
  expect(await Promise.all(asked)).toMatchObject([overtaken, { hits: [{}] }, { hits: [{}] }]);
});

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

test('a search does not wait for a whole log that has just come', async () => {
  const world = await searchWorld();
  world.created(one, 'relay');
  world.work();
  world.sayAll(
    one,
    Array.from({ length: 80 }, () => 'relay '.repeat(3000)),
  );
  expect(await world.ask('relay')).toMatchObject({ unfinished: true });
  world.work();
  expect(await world.ask('relay')).not.toHaveProperty('unfinished');
});
