// @full-writes
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { seenAs } from '../../test/hand-github.ts';
import { openPullRequest as open, type WatchWorld, watchWorld } from '../../test/watch-world.ts';

const one = 'github.com/team/web#1';
const two = 'github.com/team/web#2';
const minute = 60_000;

let watch: WatchWorld;

beforeEach(async () => {
  watch = await watchWorld();
});
afterEach(async () => {
  await watch.done();
});

test('while no pull request is open nobody is asked', async () => {
  watch.has([open(one, { state: 'merged' }), open(two, { state: 'closed' })]);
  await watch.start();
  await watch.pass(10);
  expect(watch.hub.asked).toEqual([]);
});

test('an open one is looked at at once and every minute, and what is new is written', async () => {
  watch.has([open(one, { waits: true }), open(two, { state: 'merged' })]);
  watch.hub.answers = { seen: new Map([[one, seenAs({ checks: 'running' })]]) };
  await watch.start();
  const fine = { conflict: null, trouble: null, troubleSince: null };
  const seen = { ...seenAs({ checks: 'running' }), id: one, waits: true, ...fine };
  expect(watch.now()).toEqual([seen, open(two, { state: 'merged' })]);
  watch.hub.answers = { seen: new Map([[one, seenAs({ checks: 'passed' })]]) };
  await watch.pass(1);
  expect(watch.now()[0]?.checks).toBe('passed');
  expect(watch.hub.asked).toEqual([[one], [one]]);
});

test('what is not new is not written', async () => {
  watch.has([open(one)]);
  watch.hub.answers = { seen: new Map([[one, seenAs()]]) };
  await watch.start();
  const before = watch.written();
  await watch.pass(5);
  expect(watch.hub.asked).toHaveLength(6);
  expect(watch.written()).toBe(before);
});

test('one that was merged is not asked about again', async () => {
  watch.has([open(one)]);
  watch.hub.answers = { seen: new Map([[one, seenAs({ state: 'merged' })]]) };
  await watch.start();
  await watch.pass(5);
  expect(watch.now()[0]?.state).toBe('merged');
  expect(watch.hub.asked).toHaveLength(1);
});

test('two sessions that have the same one ask once, and both hear of it', async () => {
  const other = watch.another('two');
  watch.has([open(one)]);
  watch.has([open(one.toUpperCase().replace('GITHUB.COM', 'github.com'))], other);
  watch.hub.answers = { seen: new Map([[one, seenAs()]]) };
  await watch.start();
  expect(watch.hub.asked).toEqual([[one]]);
  expect(watch.now()[0]?.title).toBe('Fix the clock');
  expect(watch.now(other)[0]?.title).toBe('Fix the clock');
});

test('those of a deleted session and of one settled by hand are left alone', async () => {
  const other = watch.another('two');
  watch.has([open(one)]);
  watch.has([open(two)], other);
  watch.world.append(
    { kind: 'session.deleted', session: other, body: { deleted: true } },
    {
      kind: 'session.mark',
      session: watch.world.session,
      body: { name: 'place', value: { place: 'settled', at: 1, turn: null } },
    },
  );
  await watch.start();
  expect(watch.hub.asked).toEqual([]);
  // It is taken out again.
  const body = { name: 'place', value: null };
  watch.world.append({ kind: 'session.mark', session: watch.world.session, body });
  await watch.pass(1);
  expect(watch.hub.asked).toEqual([[one]]);
});

test('more than 25 are asked about one part after the other', async () => {
  const all = Array.from({ length: 60 }, (_, at) => `github.com/team/web#${String(at + 1)}`);
  watch.has(all.slice(0, 40).map((id) => open(id)));
  watch.has(
    all.slice(40).map((id) => open(id)),
    watch.another('two'),
  );
  await watch.start();
  expect(watch.hub.asked.map((ids) => ids.length)).toEqual([25, 25, 10]);
  expect(watch.hub.asked.flat().toSorted()).toEqual(all.toSorted());
});

test('with little left of the budget it waits for the next one', async () => {
  watch.has([open(one)]);
  const until = watch.time() + 20 * minute;
  watch.hub.answers = { left: { questions: 199, until } };
  await watch.start();
  await watch.pass(20);
  expect(watch.hub.asked).toHaveLength(1);
  watch.hub.answers = { left: { questions: 200, until } };
  await watch.pass(2);
  expect(watch.hub.asked).toHaveLength(3);
});

// The minutes at which it was asked in this time, from the first on.
const askedAt = async (minutes: number): Promise<number[]> => {
  const at: number[] = [];
  const begin = watch.time();
  const { ask } = watch.hub;
  vi.spyOn(watch.hub, 'ask').mockImplementation((ids) => {
    at.push((watch.time() - begin) / minute);
    return ask(ids);
  });
  await watch.start();
  await watch.pass(minutes);
  return at;
};

test('without an answer it waits longer each time, and tells after half an hour', async () => {
  watch.has([open(one, { title: 'As before' })]);
  watch.hub.answers = 'no_answer';
  const troubleSince = watch.time();
  expect(await askedAt(20)).toEqual([0, 2, 6, 14]);
  expect(watch.now()).toEqual([open(one, { title: 'As before' })]);
  await watch.pass(10);
  expect(watch.now()).toEqual([
    open(one, { title: 'As before', trouble: 'no_answer', troubleSince }),
  ]);
  watch.hub.answers = { seen: new Map([[one, seenAs()]]) };
  await watch.pass(30);
  expect(watch.now()[0]).toMatchObject({
    title: 'Fix the clock',
    trouble: null,
    troubleSince: null,
  });
  watch.hub.answers = 'signed_out';
  await watch.pass(1);
  expect(watch.now()[0]).toMatchObject({ trouble: 'signed_out', troubleSince: watch.time() });
});

test('one trouble after another, or after a restart, holds since the first', async () => {
  watch.has([open(one, { trouble: 'refused', troubleSince: 5 })]);
  watch.hub.answers = 'signed_out';
  await watch.start();
  expect(watch.now()[0]).toMatchObject({ trouble: 'signed_out', troubleSince: 5 });
});

test('at a limit it waits a quarter of an hour at least, and half an hour at most', async () => {
  watch.has([open(one)]);
  watch.hub.answers = 'limited';
  expect(await askedAt(110)).toEqual([0, 15, 30, 45, 61, 91]);
});

test.each(['no_program', 'signed_out'] as const)(
  '%s is told at once, and looked at again every 5 minutes at most',
  async (why) => {
    watch.has([open(one)]);
    watch.hub.answers = why;
    expect(await askedAt(17)).toEqual([0, 2, 6, 11, 16]);
    expect(watch.now()[0]?.trouble).toBe(why);
  },
);

test('one that is refused is told, and asked for every half hour while the others go on', async () => {
  watch.has([open(one), open(two)]);
  watch.hub.answers = { refused: new Set([one]), seen: new Map([[two, seenAs()]]) };
  await watch.start();
  expect(watch.now()[0]).toEqual(open(one, { trouble: 'refused', troubleSince: watch.time() }));
  await watch.pass(29);
  expect(watch.hub.asked.filter((ids) => ids.includes(one))).toHaveLength(1);
  expect(watch.hub.asked).toHaveLength(30);
  watch.hub.answers = { seen: new Map([one, two].map((id) => [id, seenAs()])) };
  await watch.pass(1);
  expect(watch.now()[0]).toMatchObject({ title: 'Fix the clock', trouble: null });
});

test('what the session went through meanwhile stays', async () => {
  watch.has([open(one)]);
  const answer = Promise.withResolvers<never>();
  vi.spyOn(watch.hub, 'ask').mockReturnValueOnce(answer.promise);
  await watch.start();
  watch.has([open(one, { waits: true }), open(two)]);
  await watch.pass(3);
  expect(watch.hub.asked).toEqual([]);
  answer.resolve({
    seen: new Map([[one, seenAs()]]),
    details: new Map(),
    refused: new Set(),
  } as never);
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.now()).toMatchObject([{ id: one, waits: true, title: 'Fix the clock' }, open(two)]);
});

test('closing it waits for the last question, writes nothing more and asks no more', async () => {
  watch.has([open(one)]);
  const answer = Promise.withResolvers<never>();
  vi.spyOn(watch.hub, 'ask').mockReturnValueOnce(answer.promise);
  await watch.start();
  const closed = watch.end();
  expect(watch.hub.isClosed).toBe(true);
  answer.resolve({
    seen: new Map([[one, seenAs()]]),
    details: new Map(),
    refused: new Set(),
  } as never);
  await closed;
  await watch.pass(5);
  expect(watch.now()).toEqual([open(one)]);
  expect(watch.hub.asked).toEqual([]);
});
