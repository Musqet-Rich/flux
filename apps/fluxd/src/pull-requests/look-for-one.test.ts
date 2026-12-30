// @full-writes
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { saysOf, seenAs } from '../../test/hand-github.ts';
import { openPullRequest, type WatchWorld, watchWorld } from '../../test/watch-world.ts';
import type { LogStore } from '../log/log-store.ts';
import type { LookCame } from './pull-request-looks.ts';

// A look at a pull request that no session of the box has.

const one = 'github.com/team/web#1';
const mine = 'github.com/team/web#2';

let watch: WatchWorld;

beforeEach(async () => {
  watch = await watchWorld();
});
afterEach(async () => {
  await watch.done();
});

// What it came to, as soon as it is there.
const looking = async (id = one): Promise<LookCame[]> => {
  const came: LookCame[] = [];
  void watch.looks.look(id).then((it) => came.push(it));
  await vi.advanceTimersByTimeAsync(0);
  return came;
};

test('with nothing else to ask about it is looked at at once', async () => {
  await watch.start();
  watch.hub.answers = saysOf(one, { title: 'A script made it' });
  expect(await looking()).toMatchObject([{ at: watch.time(), seen: { state: 'open' } }]);
  expect(watch.hub.asked).toEqual([[one]]);
  expect(watch.looks.last(one.toUpperCase())).toMatchObject({ at: watch.time() });
});

test('GitHub is asked once a minute all the same, for all of them together', async () => {
  watch.has([openPullRequest(mine)]);
  await watch.start();
  watch.hub.answers = {
    seen: new Map([
      [one, seenAs()],
      [mine, seenAs()],
    ]),
  };
  const came = await Promise.all([looking(), looking(one.replace('team', 'Team'))]);
  expect(came).toEqual([[], []]);
  expect(watch.hub.asked).toHaveLength(1);
  await watch.pass(1);
  expect(came.map((all) => all.length)).toEqual([1, 1]);
  expect(watch.hub.asked).toEqual([[mine], [one, mine]]);
});

test('after one that came early the next look is a minute later', async () => {
  await watch.start();
  await vi.advanceTimersByTimeAsync(30_000);
  await looking();
  watch.has([openPullRequest(mine)]);
  await vi.advanceTimersByTimeAsync(59_000);
  expect(watch.hub.asked).toEqual([[one]]);
  await vi.advanceTimersByTimeAsync(1000);
  expect(watch.hub.asked).toEqual([[one], [mine]]);
});

test('it hears if GitHub does not show it, or says nothing of it', async () => {
  await watch.start();
  watch.hub.answers = { refused: new Set([one]) };
  expect(await looking()).toEqual(['refused']);
  await watch.pass(1);
  watch.hub.answers = {};
  expect(await looking()).toEqual(['no_answer']);
});

test('it does not wait for a GitHub that does not answer', async () => {
  await watch.start();
  watch.hub.answers = 'signed_out';
  expect(await looking()).toEqual(['signed_out']);
  await watch.pass(1);
  expect(await looking()).toEqual(['later']);
  expect(watch.hub.asked).toHaveLength(1);
});

test('nor for the next budget', async () => {
  watch.has([openPullRequest(mine)]);
  await watch.start();
  watch.hub.answers = { left: { questions: 5, until: watch.time() + 1_000_000 } };
  const all = Array.from({ length: 30 }, (_, at) => `github.com/team/web#${String(at + 10)}`);
  const came = await Promise.all(all.map((id) => looking(id)));
  await watch.pass(1);
  expect(came.slice(0, 25).flat()).toEqual(Array.from({ length: 25 }, () => 'no_answer'));
  expect(came.slice(25).flat()).toEqual(Array.from({ length: 5 }, () => 'later'));
});

test('however many are wanted at once, they are one question', async () => {
  await watch.start();
  await looking();
  const all = Array.from({ length: 60 }, (_, at) => `github.com/team/web#${String(at + 10)}`);
  const came = await Promise.all([...all.slice(0, 5), ...all].map((id) => looking(id)));
  await watch.pass(1);
  expect(watch.hub.asked).toEqual([[one], all.slice(0, 25)]);
  expect(came.slice(30).flat()).toEqual(Array.from({ length: 35 }, () => 'later'));
});

test('asked again and again meanwhile it does not put off the next question', async () => {
  watch.has([openPullRequest(mine)]);
  watch.hub.answers = { left: { questions: 5, until: watch.time() + 119_000 } };
  await watch.start();
  await vi.advanceTimersByTimeAsync(50_000);
  expect(await looking()).toEqual(['later']);
  watch.sleep(2);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(watch.hub.asked).toEqual([[mine], [mine]]);
});

test('one that comes while GitHub is asked waits for the next question', async () => {
  const answer = Promise.withResolvers<'no_answer'>();
  watch.has([openPullRequest(mine)]);
  vi.spyOn(watch.hub, 'ask').mockReturnValueOnce(answer.promise);
  await watch.start();
  await watch.pass(2);
  expect(await looking()).toEqual([]);
  answer.resolve('no_answer');
  await vi.advanceTimersByTimeAsync(0);
  expect(await looking()).toEqual(['later']);
});

test('if fluxd goes wrong or ends it is not left waiting', async () => {
  const faults = watch.keepFaults();
  const values = vi.fn<LogStore['values']>(watch.world.store.values);
  await watch.start({ ...watch.world.store, values: values as LogStore['values'] });
  values.mockImplementationOnce(() => {
    throw new Error('wrong');
  });
  expect(await looking()).toEqual(['later']);
  expect(faults).toHaveLength(1);
  watch.has([openPullRequest(mine)]);
  await watch.pass(1);
  const came = await looking();
  expect(came).toEqual([]);
  await watch.end();
  expect(came).toEqual(['later']);
  expect(await looking()).toEqual(['later']);
});

test('only so many looks are kept, and the oldest goes first', () => {
  const look = {
    at: 1,
    seen: seenAs(),
    details: { tests: [], hasMore: false, hasConflicts: false },
  };
  const ids = Array.from({ length: 1000 }, (_, at) => `github.com/team/web#${String(at)}`);
  for (const id of ids) watch.looks.keep(id, look);
  watch.looks.keep('github.com/team/web#0', look);
  watch.looks.keep('github.com/team/web#1000', look);
  const kept = ['#0', '#1', '#2', '#1000'].map((at) =>
    watch.looks.last(`github.com/team/web${at}`),
  );
  expect(kept.map((it) => it !== undefined)).toEqual([true, false, true, true]);
});
