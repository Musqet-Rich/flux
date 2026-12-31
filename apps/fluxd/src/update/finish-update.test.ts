// @full-writes
import type { BoxUpdate, EntryBodies } from '@flux/protocol';
import { setImmediate as round } from 'node:timers/promises';
import { beforeEach, expect, test } from 'vitest';

import { APP, BOX } from '../../test/box-log.ts';
import { fullDisk } from '../../test/full-disk.ts';
import { type UpdateWorld, updateWorld } from '../../test/update-world.ts';
import { finishUpdate, type ToFinish } from './finish-update.ts';

// What the next fluxd says of an update that the last one left.

const before = '3.0.0-rc.1';
const next = '3.0.0-rc.2';

let world: UpdateWorld;
beforeEach(async () => {
  world = await updateWorld();
});

const left = (...values: BoxUpdate[]): void => {
  world.log.store.append(values.map((body) => ({ kind: 'box.update', body })));
};
const command = (more: Partial<EntryBodies['command']> = {}, isBegun = true): string => {
  const id = crypto.randomUUID();
  const by = `app:${APP}`;
  const body = { id, to: BOX, name: 'box.update', args: {}, by, until: 60_000, ...more };
  const begun = { kind: 'command.result', body: { id, state: 'started' } } as const;
  world.log.store.append([{ kind: 'command', body }, ...(isBegun ? [begun] : [])]);
  return id;
};
const start = (
  version: string,
  store: ToFinish['store'] = world.log.store,
  went?: ToFinish['went'],
): (() => void) =>
  finishUpdate({
    store,
    went,
    box: BOX,
    version,
    fault: (error) => {
      world.faults.push(error);
    },
  });

test.each(['waiting', 'restarting', 'placed', 'found', 'failed', 'taken_back'] as const)(
  'left at `%s` and it runs now: it was updated',
  (state) => {
    left({
      state,
      version: next,
      checkedAt: 7,
      takenBack: true,
      sessions: [`${BOX}-one`],
      until: 9,
    });
    start(next);
    // When it last looked stays.
    expect(world.said()).toEqual({
      state: 'updated',
      checkedAt: 7,
      version: next,
      takenBack: null,
      sessions: null,
      until: null,
      why: null,
    });
  },
);

test.each(['looking', 'loading', 'waiting', 'restarting'] as const)(
  'left at `%s` and the old one runs: it failed, and turns can begin',
  (state) => {
    left({ state, version: next });
    start(before);
    expect(world.said()).toMatchObject({
      state: 'failed',
      version: next,
      why: `fluxd was ended during the update, and goes on with ${before}. Try again.`,
    });
  },
);

test.each([
  ['there was never one', []],
  ['it is placed, and the old one was started again', [{ state: 'placed', version: next }]],
  ['it was over', [{ state: 'failed', version: next, why: 'No room.' }]],
  ['it was said before', [{ state: 'updated', version: before }]],
] as const)('%s: nothing is said', (_, values) => {
  left(...values);
  start(before);
  expect(world.allSaid()).toHaveLength(values.length);
});

// The world says everything at this moment.
const wentAt = (since: number): ToFinish['went'] => ({ from: next, since });

test.each(['loading', 'waiting', 'restarting', 'placed', 'found', 'failed', 'updated'] as const)(
  'left at `%s` and the operator went back from it since: it was taken back',
  (state) => {
    left({ state, version: next, checkedAt: 7 });
    start(before, undefined, wentAt(1000));
    expect(world.said()).toMatchObject({ state: 'taken_back', version: next, checkedAt: 7 });
    // Once.
    start(before, undefined, wentAt(1000));
    expect(world.allSaid()).toEqual([state, 'taken_back']);
  },
);

test('that nothing is newer was said by the one that was taken back, so it holds no longer', () => {
  left({ state: 'updated', version: next }, { state: 'newest', version: null, checkedAt: 7 });
  start(before, undefined, wentAt(1000));
  expect(world.said()).toMatchObject({ state: 'taken_back', version: next, checkedAt: 7 });
});

test('one that is newer still stays on offer after going back', () => {
  left({ state: 'found', version: '3.0.0-rc.3' });
  start(before, undefined, wentAt(1000));
  expect(world.allSaid()).toEqual(['found']);
});

test('a new try of it that was cut off has failed', () => {
  left({ state: 'waiting', version: next, takenBack: true });
  start(before, undefined, wentAt(999));
  expect(world.said()).toMatchObject({ state: 'failed', version: next, takenBack: true });
});

test('the commands that it had begun are done, and no others', () => {
  const mine = command();
  const others = [
    command({}, false),
    command({ to: 'another-box'.padEnd(22, '_') }),
    command({ name: 'session.open' }),
  ];
  left({ state: 'restarting', version: next });
  start(next);
  expect(world.log.store.results(mine).at(-1)?.body).toMatchObject({
    state: 'done',
    answer: { version: next },
  });
  const states = others.map((id) => world.log.store.results(id).at(-1)?.body.state);
  expect(states).toEqual([undefined, 'started', 'started']);
});

test('with a full disk it is said with the first write that works, once', async () => {
  left({ state: 'restarting', version: next });
  const disk = fullDisk((kinds) => kinds.includes('box.update'));
  start(next, disk.around(world.log.store));
  expect(world.allSaid()).toEqual(['restarting']);
  disk.full = false;
  command();
  await round();
  command();
  await round();
  expect(world.allSaid()).toEqual(['restarting', 'updated']);
  expect(world.faults).toEqual([]);
});

test('ended before that, it says nothing any more', async () => {
  left({ state: 'restarting', version: next });
  const disk = fullDisk(() => true);
  const end = start(next, disk.around(world.log.store));
  disk.full = false;
  command();
  end();
  await round();
  expect(world.allSaid()).toEqual(['restarting']);
});

const breaks = (): never => {
  throw new TypeError('made up');
};

test('what nobody thought of is a fault, and fluxd starts', () => {
  left({ state: 'restarting', version: next });
  start(next, { ...world.log.store, append: breaks });
  expect(world.faults).toMatchObject([{ message: 'made up' }]);
});
