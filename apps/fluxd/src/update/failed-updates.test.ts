// @full-writes
import { setImmediate as round } from 'node:timers/promises';
import { beforeEach, expect, test } from 'vitest';

import { fullDisk } from '../../test/full-disk.ts';
import {
  found,
  type HandUpdate,
  nextVersion as version,
  notPlaced,
  type UpdateStep,
} from '../../test/hand-update.ts';
import { aSession, type UpdateWorld, updateWorld, withoutNulls } from '../../test/update-world.ts';

// What an update leaves behind that did not come to its end.

let world: UpdateWorld;
beforeEach(async () => {
  world = await updateWorld();
});

const finds = (finding: HandUpdate['finding']) => (): void => {
  world.hand.finding = finding;
};
const throws = (step: UpdateStep, code: string) => (): void => {
  world.hand.during[step] = () => {
    throw Object.assign(new Error('made up'), { code });
  };
};
const isAsBefore = (): void => {
  const { updates, mark } = world;
  expect([updates.isPaused, updates.underWay, mark()]).toEqual([false, undefined, undefined]);
};

test.each<[string, () => void, string, readonly UpdateStep[]]>([
  [
    'nothing can be reached',
    finds({ ok: false, why: 'unreachable' }),
    'The releases cannot be reached now. Try again later.',
    ['find'],
  ],
  [
    'it is not signed as it has to be',
    finds({ ok: false, why: 'not_trusted' }),
    'What calls itself a newer version is not signed as a release of fluxd is, so it was not taken.',
    ['find'],
  ],
  [
    'it is not for this box',
    finds({ ok: false, why: 'not_for_this_box', says: 'It is not for you.' }),
    'It is not for you.',
    ['find'],
  ],
  [
    'it cannot be placed',
    () => {
      world.hand.placing = notPlaced('No room.');
    },
    'No room.',
    ['find', 'place'],
  ],
  [
    'the switch does not work',
    () => {
      world.hand.switched = notPlaced('It is another one now.');
    },
    'It is another one now.',
    ['find', 'place', 'switch', 'drop'],
  ],
  [
    'the disk refuses',
    throws('switch', 'EACCES'),
    'Something could not be stored (EACCES).',
    ['find', 'place', 'switch', 'drop'],
  ],
])('if %s, the box goes on as it was and says why', async (_name, breaks, why, did) => {
  breaks();
  const { hand, updates, said, faults } = world;
  const last = await updates.begin({});
  expect(last).toMatchObject({ state: 'failed', why });
  expect(withoutNulls(said())).toEqual(last);
  await round();
  expect([hand.did, faults]).toEqual([did, []]);
  isAsBefore();
  // And it can be tried again.
  hand.did.length = 0;
  Object.assign(hand, { finding: found, during: {}, placing: undefined, switched: { ok: true } });
  expect(await updates.begin({})).toMatchObject({ state: 'restarting' });
});

test('the newest is not signed as it has to be, and there is no older good one: the look says so', async () => {
  finds({ ok: false, why: 'not_trusted' })();
  const { updates, said } = world;
  const last = await updates.begin({ look: true });
  expect(last).toEqual({
    state: 'failed',
    why: 'What calls itself a newer version is not signed as a release of fluxd is, so it was not taken.',
    checkedAt: expect.any(Number),
    passedOver: true,
  });
  expect(withoutNulls(said())).toEqual(last);
  // It is about that look only.
  finds({ ok: false, why: 'unreachable' })();
  await updates.begin({ look: true });
  expect(said()).toMatchObject({ state: 'failed', passedOver: null });
});

test.each<UpdateStep>(['find', 'place', 'switch'])(
  'what nobody thought of in `%s` is a fault, and the box goes on as it was',
  async (step) => {
    throws(step, 'ERR_MADE_UP')();
    const why = 'Something went wrong in fluxd.';
    expect(await world.updates.begin({})).toMatchObject({ state: 'failed', why });
    expect(world.faults).toMatchObject([{ message: 'made up' }]);
    isAsBefore();
  },
);

test('the mark cannot be left: nothing is switched, and turns go on', async () => {
  const { hand, another } = world;
  const updates = another({
    mark: {
      markUpdate: () => {
        throw Object.assign(new Error('full'), { code: 'ENOSPC' });
      },
      removeMark: () => {},
      write: () => {},
    },
  });
  const why = 'Something could not be stored (ENOSPC).';
  expect(await updates.begin({})).toMatchObject({ state: 'failed', why });
  expect(hand.did).toEqual(['find', 'place', 'drop']);
  expect(updates.isPaused).toBe(false);
});

test.each<[UpdateStep, boolean]>([
  ['find', true],
  ['place', true],
  ['place', false],
])(
  'fluxd ends during `%s`: nothing is switched or written any more (as a service: %s)',
  async (step, isService) => {
    world = await updateWorld(isService);
    const { hand, updates, mark, allSaid } = world;
    let closing: Promise<void> | undefined;
    hand.during[step] = () => {
      closing = updates.close();
    };
    await updates.begin({});
    await closing;
    await round();
    expect(hand.did).not.toContain('switch');
    expect(hand.did).not.toContain('restart');
    expect(mark()).toBeUndefined();
    expect(allSaid()).not.toContain('failed');
    expect(updates.begin({})).toBeUndefined();
  },
);

test('fluxd ends while it waits: nothing is switched', async () => {
  const { hand, updates, mark, faults } = world;
  world.atWork = [aSession];
  const going = updates.begin({});
  await expect.poll(() => updates.isPaused).toBe(true);
  await updates.close();
  expect(await going).toMatchObject({ state: 'failed' });
  expect([hand.did, mark(), faults]).toEqual([['find', 'place', 'drop'], undefined, []]);
});

test('fluxd ends during the switch: that is done, and the mark stays for it', async () => {
  const { hand, updates, mark } = world;
  let closing: Promise<void> | undefined;
  hand.during.switch = () => {
    closing = updates.close();
  };
  await updates.begin({});
  await closing;
  expect(mark()).toBe(`${version}\n`);
});

test('a full disk of the log does not stop it', async () => {
  const { another, log, allSaid, faults } = world;
  const updates = another({ store: fullDisk(() => true).around(log.store) });
  const told: string[] = [];
  const last = await updates.begin({
    tell: ({ state }) => {
      told.push(state);
    },
  });
  expect(last).toMatchObject({ state: 'restarting' });
  expect(told).toEqual(['looking', 'loading', 'restarting']);
  expect([allSaid(), faults]).toEqual([[], []]);
});
