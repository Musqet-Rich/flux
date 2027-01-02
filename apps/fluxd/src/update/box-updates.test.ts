import type { BoxUpdate } from '@flux/protocol';
import { setImmediate as round } from 'node:timers/promises';
import { beforeEach, expect, test } from 'vitest';

import { found, nextVersion as version } from '../../test/hand-update.ts';
import { aSession, type UpdateWorld, updateWorld, withoutNulls } from '../../test/update-world.ts';
import type { Finding } from './find-release.ts';

let world: UpdateWorld;
beforeEach(async () => {
  world = await updateWorld();
});

const states: string[] = [];
const tell = ({ state }: BoxUpdate): void => {
  states.push(state);
};
beforeEach(() => {
  states.length = 0;
});

test('all that can go wrong comes first, while turns may begin, and then the mark and the switch', async () => {
  const { hand, updates, mark, allSaid } = world;
  const seen: unknown[] = [];
  const look = (): void => {
    seen.push([hand.did.at(-1), updates.isPaused, mark()]);
  };
  hand.during = { find: look, place: look, switch: look, restart: look };
  expect(await updates.begin({})).toEqual({ state: 'restarting', version, checkedAt: 1000 });
  expect(hand.did).toEqual(['find', 'place', 'switch', 'drop']);
  await round();
  expect(seen).toEqual([
    ['find', false, undefined],
    ['place', false, undefined],
    ['switch', true, `${version}\n`],
    ['restart', true, `${version}\n`],
  ]);
  expect(allSaid()).toEqual(['looking', 'loading', 'restarting']);
  // None begins between the switch and the end.
  expect(updates.isPaused).toBe(true);
  expect(updates.begin({})).toBeUndefined();
});

test('it waits for what runs, says for what and until when, and goes on once that is over', async () => {
  const { hand, updates, mark, said, log } = world;
  world.atWork = [aSession];
  const going = updates.begin({ tell });
  await expect.poll(() => updates.isPaused).toBe(true);
  const until = 1000 + 10 * 60_000;
  expect(said()).toMatchObject({ state: 'waiting', sessions: [aSession], until, version });
  expect(updates.cutsAt).toBe(until);
  expect([mark(), hand.did]).toEqual([undefined, ['find', 'place']]);
  world.atWork = [];
  log.store.append([{ kind: 'setting', body: { name: 'send', value: 'queue' } }]);
  expect(await going).toMatchObject({ state: 'restarting' });
  expect(states).toEqual(['looking', 'loading', 'waiting', 'restarting']);
  expect(updates.cutsAt).toBeUndefined();
  // What it waited for is not said any more.
  expect(withoutNulls(said())).toEqual({ state: 'restarting', version, checkedAt: 1000 });
});

test('there is nothing newer, and when it last looked stays while it cannot look', async () => {
  const { hand, updates, said } = world;
  hand.finding = { ok: false, why: 'none' };
  expect(await updates.begin({})).toEqual({ state: 'newest', checkedAt: 1000 });
  expect(withoutNulls(said())).toEqual({ state: 'newest', checkedAt: 1000 });
  hand.finding = { ok: false, why: 'unreachable' };
  await updates.begin({});
  const [last] = world.log.store.values('box.update');
  expect(last?.body).toMatchObject({ state: 'failed', checkedAt: 1000 });
});

test('a look only looks, and is not made into an update', async () => {
  const { hand, updates } = world;
  hand.during.find = () => {
    expect(updates.hurry()).toBe(false);
  };
  expect(await updates.begin({ look: true })).toEqual({ state: 'found', version, checkedAt: 1000 });
  expect([hand.did, updates.underWay]).toEqual([['find'], undefined]);
});

test('a second one does not begin while one is under way, and is told which', async () => {
  const { hand, updates } = world;
  world.atWork = [aSession];
  const gate = Promise.withResolvers<void>();
  hand.during.find = () => gate.promise;
  void updates.begin({});
  expect(updates.underWay).toEqual({ version: null });
  expect(updates.begin({})).toBeUndefined();
  gate.resolve();
  await expect.poll(() => updates.isPaused).toBe(true);
  expect(updates.underWay).toEqual({ version });
  expect(updates.begin({ now: true })).toBeUndefined();
  expect(hand.did).toEqual(['find', 'place']);
  await updates.close();
});

test('one that waits can be told not to', async () => {
  const { updates } = world;
  world.atWork = [aSession];
  expect([updates.hurry(), updates.cutsAt]).toEqual([false, undefined]);
  const going = updates.begin({});
  await expect.poll(() => updates.isPaused).toBe(true);
  expect([updates.hurry(), updates.cutsAt]).toEqual([true, undefined]);
  expect(await going).toMatchObject({ state: 'restarting' });
});

test.each([
  ['from the start', { now: true }, (): boolean => true],
  ['before it waits', {}, (): boolean => world.updates.hurry()],
])('one that is told so %s never waits', async (_when, how, during) => {
  const { hand, updates } = world;
  world.atWork = [aSession];
  hand.during.find = during;
  expect(await updates.begin({ ...how, tell })).toMatchObject({ state: 'restarting' });
  expect(states).toEqual(['looking', 'loading', 'restarting']);
});

test('not run as a service: it is in force from the next start, and nothing is held for it', async () => {
  world = await updateWorld(false);
  const { hand, updates, mark, said } = world;
  world.atWork = [aSession];
  hand.during.switch = () => {
    expect([updates.isPaused, mark()]).toEqual([false, undefined]);
  };
  expect(await updates.begin({})).toMatchObject({ state: 'placed', version });
  await round();
  expect(hand.did).toEqual(['find', 'place', 'switch', 'drop']);
  expect([said()?.state, updates.underWay]).toEqual(['placed', undefined]);
});

test.each<[string, () => Finding]>([
  ['finds the same one', () => found],
  ['finds nothing', () => ({ ok: false, why: 'none' })],
  ['cannot look', () => ({ ok: false, why: 'unreachable' })],
])('a look that %s does not hide that a version waits for the next start', async (_, finding) => {
  world = await updateWorld(false);
  const { hand, updates, said, allSaid } = world;
  await updates.begin({});
  hand.finding = finding();
  await updates.begin({ look: true });
  expect(withoutNulls(said())).toEqual({ state: 'placed', version, checkedAt: 1000 });
  // Not for a moment either, as fluxd may be ended in it.
  expect(allSaid()).toEqual(['looking', 'loading', 'placed', 'placed']);
});

test('a look says so if there is one that is newer than the one that waits for the next start', async () => {
  world = await updateWorld(false);
  const { hand, updates, said } = world;
  await updates.begin({});
  const { release } = found;
  const manifest = { ...release.manifest, version: '3.0.9' };
  hand.finding = { ...found, release: { ...release, manifest } };
  await updates.begin({ look: true });
  expect(said()).toMatchObject({ state: 'found', version: '3.0.9' });
});

test.each<[string, Finding]>([
  ['found', found],
  ['newest', { ok: false, why: 'none' }],
])(
  'one that waited is forgotten once fluxd started as another: a look says `%s`',
  async (state, finding) => {
    world = await updateWorld(false);
    const { hand, updates, another, said } = world;
    await updates.begin({});
    hand.finding = finding;
    await another().begin({ look: true });
    expect(said()?.state).toBe(state);
  },
);

test('it has not heard which releases there are if they cannot be reached', async () => {
  const { hand, updates, said } = world;
  hand.finding = { ok: false, why: 'unreachable' };
  expect(await updates.begin({})).not.toHaveProperty('checkedAt');
  expect(withoutNulls(said())).not.toHaveProperty('checkedAt');
});

test('with the mark it notes that the box was awake, for the next start', async () => {
  const { hand, updates, noted } = world;
  hand.during.place = () => {
    expect(noted()).toBeUndefined();
  };
  await updates.begin({});
  expect(noted()).toBe(1000);
});

test('a look says no longer that a version waits for the next start once the operator went back from it', async () => {
  world = await updateWorld(false);
  const { hand, updates, said } = world;
  await updates.begin({});
  hand.went = { from: version, since: 0 };
  await updates.begin({ look: true });
  expect(said()).toMatchObject({ state: 'found', version, takenBack: true });
});

test('one that the operator went back from is found and taken as that, and no other one is', async () => {
  const { hand, updates, said } = world;
  hand.went = { from: version, since: 0 };
  expect(await updates.begin({ look: true })).toMatchObject({ state: 'found', takenBack: true });
  expect(await updates.begin({})).toMatchObject({ state: 'restarting', version, takenBack: true });
  const other = await updateWorld();
  other.hand.went = { from: '3.0.0-rc.1', since: 0 };
  await other.updates.begin({ look: true });
  expect(other.said()).toMatchObject({ state: 'found', takenBack: null });
  expect(said()).toMatchObject({ takenBack: true });
});
