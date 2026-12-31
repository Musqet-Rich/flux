import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { type WakeWorld, wakeWorld } from '../../test/wake-world.ts';
import type { LogStore } from '../log/log-store.ts';
import { random, type Random } from '../log/test/random.ts';
import { carriedOnEnough } from '../session/carried-on-enough.ts';
import { sessionLog } from '../session/session-log.ts';
import { sinceTurn } from './since-turn.ts';
import { stopperOf } from './stopper-of.ts';
import { whoStopped } from './who-stopped.ts';

interface World extends WakeWorld {
  readonly lead: string;
  readonly builder: string;
}

const newWorld = async (): Promise<World> => {
  const world = await wakeWorld();
  const lead = world.add('lead', 'director');
  return { ...world, lead, builder: world.add('a', lead) };
};

// The same log, with the ends of turns as if other boxes had written them.
const endedBy = (log: LogStore, boxOf: (turn: string) => string | undefined): LogStore => ({
  ...log,
  turns: (session, most) =>
    log
      .turns(session, most)
      .map((one) => Object.assign({}, one, { log: boxOf(one.body.turn) ?? one.log })),
});

// Each by another one: nobody can tell then when a turn began, and all of the log is read.
const unbounded = (log: LogStore): LogStore => endedBy(log, (turn) => turn);

const turnAt = (at: number): string => `turn-${String(at)}`;
const go = { message: { text: 'go on' }, mode: 'queue' };

// Somebody asks something of the Builder. A Stop is of a turn that there was by then, most often the last.
const ask = (world: World, dice: Random, id: string, last: number): void => {
  const { lead, builder, command, result, item } = world;
  const turn = turnAt(Math.max(0, last - dice.pick([0, 0, 0, 1])));
  const [name, args] = dice.pick([
    ['session.stop', { turn }],
    ['session.stop', { turn }],
    ['session.stop', { turn }],
    ['session.send', go],
    ['session.send', { ...go, onlyToKnow: true }],
    ['session.continue', {}],
  ] as const);
  command({ id, to: builder, name, args, ...dice.pick([{}, { by: `session:${lead}`, term: 1 }]) });
  dice.pick([
    () => {
      result(id, 'done');
    },
    () => {
      result(id, 'refused', 'not_possible');
    },
    () => {
      result(id, 'refused', 'not_possible');
    },
    () => {
      item(builder, { id, from: 'operator', status: dice.pick(['given', 'removed']) });
    },
  ])();
};

type Commands = ReturnType<LogStore['commandsTo']>;

const stopsOf = (commands: Commands, turn: string): string[] =>
  [...commands]
    .filter(
      ({ body: { name, args } }) =>
        name === 'session.stop' && JSON.stringify(args) === JSON.stringify({ turn }),
    )
    .map(({ body }) => body.id);

test.each([1, 2, 3, 4, 5, 6])(
  'who stopped it reads as with all commands and all turns: seed %i',
  async (seed) => {
    const [world, dice] = [await newWorld(), random(seed)];
    const { log, builder, state, ended } = world;
    const seen = new Set<string | undefined>();
    const same = <Read>(read: (one: LogStore) => Read): Read => {
      const now = read(log);
      expect(now).toEqual(read(unbounded(log)));
      return now;
    };
    const compare = (last: number): void => {
      const turns = [last - 2, last - 1, last].map((at) => turnAt(at));
      const each = same((one) => turns.map((turn) => stopperOf(one, builder, turn)));
      const [some, all] = [sinceTurn.commands(log, builder, turnAt(last)), log.commandsTo(builder)];
      expect(stopsOf(some, turnAt(last))).toEqual(stopsOf(all, turnAt(last)));
      seen.add(same((one) => whoStopped(one, builder))?.did).add(each.at(-1));
    };
    for (let at = 0; at < 9; at += 1) {
      const turn = turnAt(at);
      state(builder, { run: 'working', doing: 'turn', turn: { id: turn, openedBy: 'message' } });
      for (const part of ['a', 'b']) {
        ask(world, dice, `${turn}-${part}`, at);
        compare(at);
        same((one) => whoStopped(one, builder, turn));
      }
      ended(builder, turn, dice.pick(['stopped', 'stopped', 'finished', 'cut']));
      compare(at);
      state(builder, { turn: { id: turn, openedBy: 'message' } });
      ask(world, dice, `${turn}-c`, at);
      compare(at);
    }
    expect(seen).toEqual(new Set(['stopped', 'started', 'operator', world.lead, undefined]));
  },
);

// How many commands and ends of turns are read to say it.
const readFor = ({ log }: World, act: (log: LogStore) => unknown): number => {
  let count = 0;
  const counted: LogStore = {
    ...log,
    commandsTo: (session) => ({
      *[Symbol.iterator]() {
        for (const one of log.commandsTo(session)) {
          count += 1;
          yield one;
        }
      },
    }),
    turns: (session, most) => {
      const ends = log.turns(session, most);
      count += ends.length;
      return ends;
    },
  };
  act(counted);
  return count;
};

test('no more is read after a long history than after a short one', async () => {
  const world = await newWorld();
  const { log, lead, builder, ended, write, stop, result } = world;
  const live = (from: number, to: number): void => {
    for (let at = from; at < to; at += 1) {
      write(builder, `order-${String(at)}`, lead);
      ended(builder, turnAt(at), 'finished');
    }
  };
  const readOf = (at: number): number[] => {
    const turn = turnAt(at);
    write(builder, `order-${String(at)}`, lead);
    stop(builder, turn, lead);
    ended(builder, turn, 'stopped');
    // It came too late, and counts all the same.
    stop(builder, turn);
    result(`stop-${turn}-operator`, 'refused', 'not_possible');
    expect(stopperOf(log, builder, turn)).toBe('operator');
    expect(whoStopped(log, builder)).toMatchObject({ did: 'stopped', by: 'operator' });
    return [
      readFor(world, (one) => stopperOf(one, builder, turn)),
      readFor(world, (one) => whoStopped(one, builder)),
    ];
  };
  live(0, 4);
  const few = readOf(4);
  live(5, 80);
  expect(readOf(80)).toEqual(few);
  expect(Math.max(...few)).toBeLessThan(20);
});

test('the ends of turns come the newest first, each once, however many there are', async () => {
  const { log, builder, ended } = await newWorld();
  for (let at = 0; at < 45; at += 1) {
    expect([...sinceTurn.ends(log, builder)]).toEqual(log.turns(builder).toReversed());
    ended(builder, turnAt(at), 'finished');
  }
});

test('whether it carried on often enough takes no more after many turns', async () => {
  const world = await newWorld();
  const { log, builder, item, now } = world;
  const live = (from: number, to: number, what: string): void => {
    for (let at = from; at < to; at += 1) {
      item(builder, { id: `item-${String(at)}`, what });
      const body = { turn: turnAt(at), how: 'finished', read: [`item-${String(at)}`] };
      log.append([{ kind: 'turn.ended', session: builder, term: 1, body }]);
    }
  };
  const isEnough = (one: LogStore): boolean =>
    carriedOnEnough(sessionLog({ log, box: BOX, now }, builder), one);
  live(0, 10, 'background');
  live(10, 12, 'carry_on');
  expect(isEnough(log)).toBe(false);
  live(12, 13, 'carry_on');
  expect(isEnough(log)).toBe(true);
  const few = readFor(world, isEnough);
  live(13, 80, 'background');
  live(80, 83, 'carry_on');
  expect(isEnough(log)).toBe(true);
  expect(readFor(world, isEnough)).toBe(few);
});

test('the end of a turn that another box wrote says nothing of when this one began', async () => {
  const { log, builder, ended, stop } = await newWorld();
  stop(builder, turnAt(1));
  ended(builder, turnAt(0), 'cut');
  ended(builder, turnAt(1), 'stopped');
  const taken = endedBy(log, (turn) => new Map([[turnAt(0), 'another']]).get(turn));
  expect(stopperOf(taken, builder, turnAt(1))).toBe('operator');
});

test('nor does one that this box wrote late, before it had the session back', async () => {
  const { log, builder, ended, stop } = await newWorld();
  // In the second term another box ran this turn, and was gone before it could end it.
  stop(builder, turnAt(1));
  ended(builder, turnAt(0), 'finished');
  const body = { turn: turnAt(1), how: 'cut', read: [] };
  log.append([{ kind: 'turn.ended', session: builder, term: 3, body }]);
  expect(stopperOf(log, builder, turnAt(1))).toBe('operator');
});
