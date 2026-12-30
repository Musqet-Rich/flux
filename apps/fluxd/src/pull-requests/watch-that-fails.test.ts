// @full-writes
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { seenAs } from '../../test/hand-github.ts';
import { openPullRequest as open, type WatchWorld, watchWorld } from '../../test/watch-world.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import type { LogStore } from '../log/log-store.ts';
import type { NoAnswer } from './open-github.ts';
import type { GithubAnswer } from './pull-request-answer.ts';

const one = 'github.com/team/web#1';
const minute = 60_000;

let watch: WatchWorld;

beforeEach(async () => {
  watch = await watchWorld();
});
afterEach(async () => {
  await watch.done();
});

test('what goes wrong in fluxd itself is told as such, and it goes on', async () => {
  const faults = watch.keepFaults();
  watch.has([open(one)]);
  const wrong = new Error('wrong');
  vi.spyOn(watch.hub, 'ask').mockRejectedValueOnce(wrong);
  await watch.start();
  expect(faults).toEqual([wrong]);
  await watch.pass(1);
  expect(watch.hub.asked).toEqual([[one]]);
});

test('a log that cannot be read ends nothing: it is told, and looked at again', async () => {
  const faults = watch.keepFaults();
  watch.has([open(one)]);
  const wrong = new Error('wrong');
  const values = vi.fn<LogStore['values']>(watch.world.store.values).mockImplementationOnce(() => {
    throw wrong;
  });
  await watch.start({ ...watch.world.store, values: values as LogStore['values'] });
  expect([faults, watch.hub.asked]).toEqual([[wrong], []]);
  await watch.pass(1);
  expect(watch.hub.asked).toEqual([[one]]);
});

test('one session that cannot be written keeps no other from it, and is written later', async () => {
  const faults = watch.keepFaults();
  const other = watch.another('two');
  watch.has([open(one)]);
  watch.has([open(one)], other);
  watch.hub.answers = { seen: new Map([[one, seenAs()]]) };
  const wrong = new Error('wrong');
  const append = vi.fn<LogStore['append']>(watch.world.store.append).mockImplementationOnce(() => {
    throw wrong;
  });
  await watch.start({ ...watch.world.store, append });
  // A full disk is told by the sessions, and is no fault.
  expect(faults).toEqual([wrong]);
  const told = (): number =>
    [watch.now(), watch.now(other)].filter(([first]) => first?.title === 'Fix the clock').length;
  expect(told()).toBe(1);
  append.mockImplementationOnce(() => {
    throw new DiskFullError(new Error('made up'));
  });
  await watch.pass(1);
  expect(told()).toBe(1);
  await watch.pass(1);
  expect(told()).toBe(2);
  expect(faults).toEqual([wrong]);
});

test('after an answer it counts anew what goes wrong', async () => {
  watch.has([open(one)]);
  const { hub } = watch;
  const good = hub.answers;
  hub.answers = 'no_answer';
  await watch.start();
  hub.answers = good;
  await watch.pass(2);
  hub.answers = 'no_answer';
  await watch.pass(1);
  expect(hub.asked).toHaveLength(3);
  // So long as after a first time, and no longer.
  await watch.pass(1);
  expect(hub.asked).toHaveLength(3);
  await watch.pass(1);
  expect(hub.asked).toHaveLength(4);
});

test('a session that another box runs by now is left to that one', async () => {
  watch.has([open(one)]);
  const { store, session } = watch.world;
  const position = { log: store.log, seq: 1000 };
  const body = { box: 'another'.padEnd(22, '_'), how: 'taken', position };
  store.append([{ kind: 'session.owner', session, term: 2, body }]);
  await watch.start();
  expect(watch.hub.asked).toEqual([]);
});

test('an id that is none is never asked about, as it would spoil the question for all', async () => {
  watch.has([open('example.invalid/team/web#1'), open(one)]);
  await watch.start();
  expect(watch.hub.asked).toEqual([[one]]);
});

test('one that was closed meanwhile stays as it is', async () => {
  const other = open('github.com/team/web#2');
  watch.has([open(one), other]);
  const answer = Promise.withResolvers<GithubAnswer>();
  vi.spyOn(watch.hub, 'ask').mockReturnValueOnce(answer.promise);
  await watch.start();
  const closed = open(one, { state: 'closed' });
  watch.has([closed, other]);
  answer.resolve({ seen: new Map([[one, seenAs()]]), details: new Map(), refused: new Set() });
  await vi.advanceTimersByTimeAsync(0);
  expect(watch.now()).toEqual([closed, other]);
});

test('it is closed only once the last question is over', async () => {
  watch.has([open(one)]);
  const answer = Promise.withResolvers<NoAnswer>();
  vi.spyOn(watch.hub, 'ask').mockReturnValueOnce(answer.promise);
  await watch.start();
  const steps: string[] = [];
  const closing = watch.end().then(() => steps.push('closed'));
  await vi.advanceTimersByTimeAsync(minute);
  steps.push('answered');
  answer.resolve('no_answer');
  await closing;
  expect(steps).toEqual(['answered', 'closed']);
});
