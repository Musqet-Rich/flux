// @full-writes
import type { PullRequest } from '@flux/protocol';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { detailsAs, saysOf } from '../../test/hand-github.ts';
import { openPullRequest, type WatchWorld, watchWorld } from '../../test/watch-world.ts';
import type { Seen, SeenDetails } from './pull-request-answer.ts';

// An agent that settles nothing, and waits again each time that it is told of something.

const one = 'github.com/team/web#1';
const conflicts = detailsAs({ build: 'passed' }, { hasConflicts: true });
const unknown = detailsAs({ build: 'passed' });
const settled = detailsAs({ build: 'passed' }, { isMergeable: true });

let watch: WatchWorld;

beforeEach(async () => {
  watch = await watchWorld();
});
afterEach(async () => {
  await watch.done();
});

const told = (): string[] =>
  watch.world.store.queue(watch.world.session).map(({ body }) => body.message?.text ?? '');
const shows = (details: SeenDetails, seen: Partial<Seen> = {}): void => {
  watch.hub.answers = saysOf(one, { checks: 'passed', ...seen }, details);
};
const waitAgain = (commit: string | null = null): void => {
  const [known = openPullRequest(one)] = watch.now();
  watch.has([{ ...known, waits: true, wait: { since: watch.time(), commit } }]);
};
// So many minutes, in each of which it waits again if it does not wait.
const stubborn = async (minutes: number, commit?: string): Promise<void> => {
  if (minutes === 0) return;
  if (watch.now()[0]?.waits !== true) waitAgain(commit);
  await watch.pass(1);
  await stubborn(minutes - 1, commit);
};
const conflict = (): PullRequest['conflict'] => watch.now()[0]?.conflict;
const begin = async (): Promise<void> => {
  shows(conflicts);
  waitAgain();
  await watch.start();
  await stubborn(5);
};
const words = expect.stringContaining('it cannot be merged as it is.') as string;

test('the same conflicts are one turn, however often it waits again', async () => {
  await begin();
  await stubborn(20);
  expect(told()).toEqual([words]);
  expect(watch.poked).toHaveLength(1);
});

test('the end of the 2 hours is told as for any other wait, and says that they stand', async () => {
  await begin();
  await watch.pass(110);
  expect(told()).toEqual([words]);
  await watch.pass(10);
  expect(watch.now()).toMatchObject([{ waits: false, wait: null, conflict: { told: true } }]);
  const over = expect.stringMatching(
    /waited for 2 hours.*conflicts with its base branch/u,
  ) as string;
  expect(told()).toEqual([words, over]);
  // Then it is quiet again for as long.
  await stubborn(20);
  expect(told()).toEqual([words, over]);
});

test('and it stays so with GitHub at a loss, and over a restart', async () => {
  await begin();
  shows(unknown);
  await stubborn(5);
  await watch.end();
  await watch.start();
  await stubborn(5);
  shows(conflicts);
  await stubborn(5);
  expect(told()).toEqual([words]);
  expect(conflict()).toEqual({ commit: 'abc', told: true });
});

// It hears that its push did not arrive only at the end of the 2 hours (6-director, 6).
test('one that waits for a commit that never arrives is not told of them again before then', async () => {
  shows(conflicts);
  watch.has([openPullRequest(one)]);
  await watch.start();
  await stubborn(20, 'def');
  expect(told()).toEqual([expect.stringMatching(/you waited for.*conflicts with its base/u)]);
  await watch.pass(120);
  expect(told()).toEqual([
    expect.any(String),
    expect.stringMatching(/waited for 2 hours.*conflicts with its base/u),
  ]);
});

test('it can be read in the state also if nobody waits, and is told once somebody does', async () => {
  shows(conflicts);
  watch.has([openPullRequest(one)]);
  await watch.start();
  await watch.pass(3);
  expect([told(), conflict()]).toEqual([[], { commit: 'abc', told: false }]);
  await stubborn(5);
  expect(told()).toEqual([words]);
});

test('another commit that has conflicts is told of', async () => {
  await begin();
  shows(conflicts, { head: 'def' });
  await stubborn(10);
  expect(told()).toEqual([words, words]);
  expect(conflict()).toEqual({ commit: 'def', told: true });
});

test('and so are new ones of the same commit, once it had none', async () => {
  await begin();
  watch.has([{ ...openPullRequest(one), ...watch.now()[0], waits: false, wait: null }]);
  shows(settled);
  await watch.pass(1);
  expect(conflict()).toBeNull();
  shows(conflicts);
  await stubborn(10);
  expect(told()).toEqual([words, words]);
});

test('once they are settled its checks count again', async () => {
  await begin();
  shows(settled, { head: 'def' });
  await watch.pass(2);
  expect(told()).toEqual([words, expect.stringContaining('Its checks have passed')]);
});

test.each<[string, Partial<Seen>, SeenDetails]>([
  ['It was merged.', { state: 'merged' }, unknown],
  ['A review asks for changes.', { review: 'changes' }, { ...conflicts, changesAt: 1_290_000 }],
])('while they stand it still hears: %s', async (text, seen, details) => {
  await begin();
  shows(details, seen);
  await stubborn(5);
  expect(told()).toEqual([words, expect.stringContaining(text)]);
});

test('a message that does not name them does not count as told', async () => {
  shows(conflicts);
  watch.has([openPullRequest(one)]);
  await watch.start();
  shows(unknown);
  await stubborn(2);
  expect(told()).toEqual([expect.not.stringContaining('conflicts')]);
  expect(conflict()).toEqual({ commit: 'abc', told: false });
  shows(conflicts);
  await stubborn(5);
  expect(told()).toEqual([expect.any(String), words]);
});
