import { expect, test } from 'vitest';

import { type WakeWorld, wakeWorld } from '../../test/wake-world.ts';
import type { LogStore } from '../log/log-store.ts';
import { random, type Random } from '../log/test/random.ts';
import { lastGiven } from './last-given.ts';
import { stoppedBy } from './stopped-by.ts';

interface World extends WakeWorld {
  readonly lead: string;
  readonly builder: string;
}

const newWorld = async (): Promise<World> => {
  const world = await wakeWorld();
  const lead = world.add('lead', 'director');
  return { ...world, lead, builder: world.add('a', lead) };
};

// The Lead is woken with a report of its Builder. Gives back the stamp of that wake.
const wake = ({ log, report, item, lead, builder }: World, at: number): number => {
  const id = `report-${String(at)}`;
  report(builder, id);
  item(lead, { id: `wake-${String(at)}`, what: 'wake', reports: [{ id }] });
  return Math.max(...log.values('queue', lead).map(({ stamp }) => stamp));
};

// The wake was one of rest only if the operator had stopped the Builder by then.
const wasStopped = ({ log, lead, now }: World): boolean => lastGiven(log, lead, now()).wasRest;

// The same in the plain way: out of all commands that there ever were.
const plainly = ({ log, builder }: World, stamp: number): boolean => {
  const older = [...log.commandsTo(builder)].filter((one) => one.stamp < stamp);
  return stoppedBy({ ...log, commandsTo: () => older }, builder) === 'operator';
};

// Somebody asks something of the Builder, and something or nothing comes of it.
const ask = (world: World, dice: Random, at: number): void => {
  const { lead, builder, command, result, ended, item } = world;
  const id = `asked-${String(at)}`;
  const turn = `turn-${String(dice.below(3))}`;
  const [name, args] = dice.pick([
    ['session.stop', { turn }],
    ['session.stop', { turn }],
    ['session.send', { message: { text: 'go on' }, mode: 'queue' }],
    ['session.send', { message: { text: 'go on' }, mode: 'queue', onlyToKnow: true }],
    ['session.continue', {}],
  ] as const);
  const by = dice.pick([{}, { by: `session:${lead}`, term: 1 }]);
  command({ id, to: builder, name, args, ...by });
  dice.pick([
    () => {
      result(id, 'done');
    },
    () => {
      result(id, 'refused', 'not_possible');
    },
    () => {
      ended(builder, turn, dice.pick(['stopped', 'finished']));
    },
    () => {
      item(builder, { id, from: 'operator', status: dice.pick(['given', 'removed']) });
    },
    () => {
      // Nothing came of it yet.
    },
  ])();
};

test.each([1, 2, 3, 4, 5, 6])(
  'whether the last wake was one of rest reads as with all commands: seed %i',
  async (seed) => {
    const [world, dice] = [await newWorld(), random(seed)];
    const seen = new Set<boolean>();
    for (let round = 0; round < 8; round += 1) {
      for (let at = 0; at < 6; at += 1) ask(world, dice, round * 100 + at);
      const stamp = wake(world, round);
      // What came after it changes nothing.
      for (let at = 10; at < 15; at += 1) {
        expect(wasStopped(world)).toBe(plainly(world, stamp));
        ask(world, dice, round * 100 + at);
      }
      seen.add(wasStopped(world));
    }
    expect(seen).toEqual(new Set([false, true]));
  },
);

// How many commands are read to answer that.
const readFor = (world: World): number => {
  let count = 0;
  const commandsTo: LogStore['commandsTo'] = (session) => ({
    *[Symbol.iterator]() {
      for (const one of world.log.commandsTo(session)) {
        count += 1;
        yield one;
      }
    },
  });
  expect(wasStopped({ ...world, log: { ...world.log, commandsTo } })).toBe(false);
  return count;
};

test('no more is read of a Builder that got a hundred orders than of one that got three', async () => {
  const world = await newWorld();
  const order = (at: number): void => {
    world.write(world.builder, `order-${String(at)}`, world.lead);
  };
  for (let at = 0; at < 3; at += 1) order(at);
  wake(world, 1);
  const few = readFor(world);
  for (let at = 3; at < 100; at += 1) order(at);
  wake(world, 2);
  expect(readFor(world)).toBe(few);
  expect(few).toBeLessThan(3);
});
