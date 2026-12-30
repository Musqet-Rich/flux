// @full-writes
import { entry } from '@flux/protocol';
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { LogStore } from './log-store.ts';
import type { LogWorld, Writer } from './test/logs.ts';
import { logs } from './test/logs.ts';
import type { Random } from './test/random.ts';
import { random } from './test/random.ts';
import { slowDrive } from './test/slow-drive.ts';

slowDrive();

// What is worked out must follow from the entries alone. So whatever the order in which a box gets
// them, and after working all of it out again, every table is the same.

let world: LogWorld;
beforeEach(() => {
  world = logs.world();
});
afterEach(() => {
  world.close();
});

const boxes = ['a', 'b', 'c', 'limited'];
const tables = ['d_facts', 'd_in_force', 'd_owners', 'd_commands', 'd_writers', 'd_about'];

// Entries as honest, late, mistaken and wicked boxes might write them, in three logs for each.
const anyEntry = (dice: Random, by: Writer, all: readonly Writer[], stamp: number): string => {
  const session = logs.session(dice.pick(boxes), dice.pick(['s1', 's2']));
  const term = 1 + dice.below(4);
  const id = `i${dice.below(4)}`;
  const at = { session, term, stamp };
  const position = { log: dice.pick(all).log, seq: 1 + dice.below(12) };
  const box = logs.boxId(dice.pick(boxes));
  const state = {
    run: 'finished',
    doing: dice.pick(['none', 'turn', 'later']),
    folder: `/${stamp}`,
  };
  return dice.pick([
    () => by.text('session.state', state, at),
    () => by.text('session.state', state, at),
    () => by.text('session.owner', { box, how: 'taken', position }, at),
    () =>
      by.text(
        'queue',
        { id, from: 'operator', mode: 'queue', status: dice.pick(['held', 'given']) },
        at,
      ),
    () => by.text('note', { text: 'n' }, at),
    () => by.text('session.mark', { name: 'title', value: id }, { session, stamp }),
    () => by.text('setting', { name: 'send', value: dice.pick(['queue', 'steer', 5]) }, { stamp }),
    () => by.text('command.result', { id, state: dice.pick(['started', 'done']) }, { stamp }),
    () =>
      by.text(
        'command',
        {
          id,
          to: dice.pick([box, session]),
          name: 'stop',
          args: {},
          by: `app:${logs.boxId('app')}`,
          until: 9,
        },
        { stamp },
      ),
    () => by.text('later.kind', { id }, at),
  ])();
};

const history = (dice: Random): string[][] => {
  const writers = boxes.flatMap((box) => ['x', 'y', 'z'].map((name) => logs.writer(box, name)));
  // Few enough stamps that some are the same.
  const written = writers.map((): string[] => []);
  for (let at = 0; at < 150; at += 1) {
    const which = dice.below(writers.length);
    const by = writers[which];
    const texts = written[which];
    if (by === undefined || texts === undefined) throw new RangeError('no such log');
    const text = anyEntry(dice, by, writers, 1 + dice.below(60) + at);
    texts.push(dice.below(12) === 0 ? entry.writeHole(by.log, texts.length + 1) : text);
  }
  return written;
};

const everything = (store: LogStore): Record<string, unknown> => {
  store.close();
  return Object.fromEntries(tables.map((name) => [name, logs.table(world.folder, name)]));
};

// It waits for the drive a lot, and other tests may keep that busy.
test.each([1, 2, 3, 4, 5, 6, 7, 8])('seed %i', { timeout: 60_000 }, (seed) => {
  const dice = random(seed);
  const written = history(dice);
  const inOrder = world.open();
  logs.give(inOrder, ...written.flat());
  const expected = everything(inOrder);
  expect(expected['d_owners']).not.toHaveLength(0);

  for (let round = 0; round < 6; round += 1) {
    world.close();
    world = logs.world();
    const store = world.open();
    const left = structuredClone(written);
    const next: string[] = [];
    while (left.some((texts) => texts.length > 0)) {
      next.push(...dice.pick(left).splice(0, 1 + dice.below(5)));
    }
    logs.give(store, ...next);
    expect(everything(store)).toEqual(expected);
  }
  expect(everything(world.open({ version: '3.0.1' }))).toEqual(expected);
});
