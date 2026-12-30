// @full-writes
import type { PullRequest, QueueItem } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { detailsAs, saysOf, seenAs } from '../../test/hand-github.ts';
import { openPullRequest, type WatchWorld, watchWorld } from '../../test/watch-world.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import type { LogStore } from '../log/log-store.ts';

// What becomes of a session that waits for a pull request, from look to look.

const one = 'github.com/team/web#1';
const two = 'github.com/team/web#2';
const passed = detailsAs({ build: 'passed' });

let watch: WatchWorld;

beforeEach(async () => {
  watch = await watchWorld();
});
afterEach(async () => {
  await watch.done();
});

const waiting = (id: string, more: Partial<PullRequest> = {}): PullRequest =>
  openPullRequest(id, { waits: true, wait: { since: watch.time() - 1 }, ...more });
const told = (session = watch.world.session): QueueItem[] =>
  watch.world.store.queue(session).map(({ body }) => body);
const texts = (session?: string): (string | undefined)[] =>
  told(session).map(({ message }) => message?.text);
const passes = (id = one): void => {
  watch.hub.answers = saysOf(id, { checks: 'passed' }, passed);
};

test('it is told once, by a message of its own that waits for its turn', async () => {
  watch.has([waiting(one)]);
  passes();
  await watch.start();
  expect(told()).toEqual([]);
  await watch.pass(1);
  expect(told()).toEqual([
    {
      id: expect.any(String) as string,
      from: 'flux',
      what: 'pull_request',
      mode: 'queue',
      status: 'waiting',
      turn: null,
      reports: null,
      message: { text: expect.stringContaining('1 check: 1 passed.') as string },
    },
  ]);
  expect(watch.now()).toMatchObject([{ checks: 'passed', waits: false, wait: null }]);
  expect(watch.poked).toEqual([watch.world.session]);
  await watch.pass(10);
  expect(told()).toHaveLength(1);
});

test('one that does not wait is told nothing', async () => {
  watch.has([openPullRequest(one)]);
  passes();
  await watch.start();
  await watch.pass(3);
  expect([told(), watch.poked]).toEqual([[], []]);
});

test('the end of the wait and the message are one write', async () => {
  watch.has([waiting(one)]);
  watch.hub.answers = saysOf(one, { state: 'merged' });
  const append = vi.fn<LogStore['append']>(watch.world.store.append);
  await watch.start({ ...watch.world.store, append });
  expect(append.mock.calls.map(([drafts]) => drafts.map(({ kind }) => kind))).toEqual([
    ['session.state', 'queue'],
  ]);
});

test('if that cannot be written neither is there, and it is told after the next look', async () => {
  watch.has([waiting(one)]);
  watch.hub.answers = saysOf(one, { state: 'merged' });
  const append = vi.fn<LogStore['append']>(watch.world.store.append).mockImplementationOnce(() => {
    throw new DiskFullError('full');
  });
  await watch.start({ ...watch.world.store, append });
  expect(watch.now()).toMatchObject([{ state: 'open', waits: true }]);
  expect([told(), watch.poked]).toEqual([[], []]);
  await watch.pass(1);
  expect(watch.now()).toMatchObject([{ state: 'merged', waits: false }]);
  expect(texts()).toEqual([expect.stringContaining('It was merged.')]);
});

test('a fluxd that begins in the middle goes on with the wait, and looks twice anew', async () => {
  const wait = { since: watch.time() - 1, check: 'build' };
  watch.has([waiting(one, { wait })]);
  passes();
  await watch.start();
  await watch.end();
  await watch.start();
  expect(told()).toEqual([]);
  expect(watch.now()[0]?.wait).toEqual(wait);
  await watch.pass(1);
  expect(texts()).toHaveLength(1);
});

test('two that a session waits for are told one by one', async () => {
  watch.has([waiting(one), waiting(two)]);
  const all = (state: 'open' | 'merged') =>
    new Map([
      [one, seenAs({ state: 'merged' })],
      [two, seenAs({ state })],
    ]);
  watch.hub.answers = { seen: all('open') };
  await watch.start();
  expect(texts()).toEqual([expect.stringContaining(one)]);
  expect(watch.now()).toMatchObject([{ waits: false }, { waits: true }]);
  watch.hub.answers = { seen: all('merged') };
  await watch.pass(1);
  expect(texts()).toEqual([expect.stringContaining(one), expect.stringContaining(two)]);
});

test('of two sessions with the same one each is told for its own wait', async () => {
  const other = watch.another('two');
  watch.has([waiting(one)]);
  watch.has([waiting(one, { wait: { since: watch.time() + 90_000 } })], other);
  passes();
  await watch.start();
  await watch.pass(1);
  expect([texts().length, texts(other).length]).toEqual([1, 0]);
  await watch.pass(2);
  expect([texts().length, texts(other).length]).toEqual([1, 1]);
  expect(watch.hub.asked).toHaveLength(4);
});

test('more than go into one question are all told', async () => {
  const all = Array.from({ length: 30 }, (_, at) => `github.com/team/web#${String(at + 1)}`);
  watch.has(all.map((id) => waiting(id)));
  watch.hub.answers = { seen: new Map(all.map((id) => [id, seenAs({ state: 'merged' })])) };
  await watch.start();
  expect(watch.hub.asked.map((ids) => ids.length)).toEqual([25, 5]);
  expect(texts()).toHaveLength(30);
});

test('after 2 hours it is told so, and not again', async () => {
  watch.has([waiting(one)]);
  watch.hub.answers = saysOf(one, { checks: 'running' }, detailsAs({ slow: 'running' }));
  await watch.start();
  await watch.pass(119);
  expect(told()).toEqual([]);
  await watch.pass(1);
  expect(texts()).toEqual([expect.stringMatching(/waited for 2 hours.*still running \("slow"\)/u)]);
  await watch.pass(10);
  expect(told()).toHaveLength(1);
});

test('if the box slept that long, it looks once before it says so', async () => {
  watch.has([waiting(one)]);
  watch.hub.answers = saysOf(one, { checks: 'running' });
  await watch.start();
  watch.sleep(300);
  watch.hub.answers = saysOf(one, { state: 'merged' });
  await watch.pass(1);
  expect(texts()).toEqual([expect.stringContaining('It was merged.')]);
});

test('with the budget used up it waits for the next one, but not longer than 2 hours', async () => {
  watch.has([waiting(one)]);
  const left = { questions: 5, until: watch.time() + 180 * 60_000 };
  watch.hub.answers = { ...saysOf(one, { checks: 'running' }), left };
  await watch.start();
  await watch.pass(119);
  expect(told()).toEqual([]);
  await watch.pass(1);
  expect(watch.hub.asked).toHaveLength(1);
  expect(texts()).toEqual([expect.stringContaining('waited for 2 hours')]);
});

test.each(['no_program', 'signed_out'] as const)('%s ends it at once', async (why) => {
  watch.has([waiting(one, { head: 'abc' })]);
  watch.hub.answers = why;
  await watch.start();
  expect(texts()).toEqual([expect.stringMatching(/cannot look at it any more.*commit is abc/u)]);
  expect(watch.now()).toMatchObject([{ trouble: why, waits: false }]);
});

test('no answer ends it only once that is a trouble', async () => {
  watch.has([waiting(one)]);
  watch.hub.answers = 'no_answer';
  await watch.start();
  await watch.pass(29);
  expect(told()).toEqual([]);
  await watch.pass(1);
  expect(texts()).toEqual([expect.stringContaining('GitHub gives no answer')]);
});

test('one that is refused already is looked at once more for a wait', async () => {
  watch.has([openPullRequest(one, { trouble: 'refused', troubleSince: 5 })]);
  watch.hub.answers = { refused: new Set([one]) };
  await watch.start();
  await watch.pass(1);
  expect(watch.hub.asked).toHaveLength(1);
  watch.has([waiting(one, { trouble: 'refused', troubleSince: 5 })]);
  await watch.pass(1);
  expect(texts()).toEqual([expect.stringContaining('GitHub does not show it')]);
  await watch.pass(5);
  expect(watch.hub.asked).toHaveLength(2);
});

test('one that GitHub says nothing of goes on', async () => {
  watch.has([waiting(one)]);
  await watch.start();
  await watch.pass(3);
  expect(told()).toEqual([]);
  expect(watch.now()).toEqual([waiting(one, { wait: { since: 999_999 } })]);
});

test('one that waits since before there was a "wait" is told what comes next', async () => {
  watch.has([openPullRequest(one, { waits: true })]);
  watch.hub.answers = saysOf(one, { checks: 'running' });
  await watch.start();
  await watch.pass(130);
  expect(told()).toEqual([]);
  passes();
  await watch.pass(2);
  expect(texts()).toEqual([expect.stringContaining('Its checks have passed')]);
});

test('settled by hand it waits no more, and is told nothing, also once it goes on', async () => {
  const { session } = watch.world;
  watch.has([waiting(one), openPullRequest(two)]);
  const place = (value: object | null): void => {
    watch.world.append({ kind: 'session.mark', session, body: { name: 'place', value } });
  };
  place({ place: 'settled', at: 1, turn: null });
  passes();
  await watch.start();
  expect(watch.now()).toEqual([openPullRequest(one, { wait: null }), openPullRequest(two)]);
  place(null);
  await watch.pass(5);
  expect([told(), watch.poked]).toEqual([[], []]);
  expect(watch.now()[0]?.checks).toBe('passed');
});

test('nor is one that was deleted', async () => {
  const { session } = watch.world;
  watch.has([waiting(one)]);
  watch.world.append({ kind: 'session.deleted', session, body: { deleted: true } });
  await watch.start();
  expect(watch.now()).toEqual([openPullRequest(one, { wait: null })]);
  expect(told()).toEqual([]);
});

test.each([
  ['held', 'needs_you', 'away'],
  ['held', 'needs_you', 'cut'],
  ['waiting', 'needs_you', 'question'],
  ['waiting', 'finished', null],
] as const)('it is %s in a session that is %s because of %s', async (status, run, why) => {
  const { session } = watch.world;
  const body = { run, why, doing: 'none', pullRequests: [waiting(one)] };
  watch.world.append({ kind: 'session.state', session, term: 1, body });
  watch.hub.answers = saysOf(one, { state: 'merged' });
  await watch.start();
  expect(told()).toMatchObject([{ status }]);
});

test('it is held behind what is held', async () => {
  const { session } = watch.world;
  watch.has([waiting(one)]);
  const item = {
    id: 'mine',
    from: 'operator',
    mode: 'queue',
    status: 'held',
    message: { text: 'x' },
  };
  watch.world.append({ kind: 'queue', session, term: 1, body: item });
  watch.hub.answers = saysOf(one, { state: 'merged' });
  await watch.start();
  expect(told()).toMatchObject([{ id: 'mine' }, { what: 'pull_request', status: 'held' }]);
});
