import { expect, test } from 'vitest';

import { detailsAs, saysOf } from '../test/hand-github.ts';
import { openPullRequest } from '../test/watch-world.ts';
import { watchedOne, type WatchedTeam, watchedTeam } from '../test/watched-team.ts';

// When a manager is woken (6-director, 3.3), if it or one of its members waits for a pull request
// (4-session-life, 2.1).

const nothing = { do: 'nothing' };
const runs = saysOf(watchedOne, { checks: 'running' }, detailsAs({ build: 'running' }));
const merged = saysOf(watchedOne, { state: 'merged' });

interface World extends WatchedTeam {
  readonly lead: string;
  readonly builder: string;
}

const world = async (): Promise<World> => {
  const all = await watchedTeam();
  const lead = all.add('lead', 'director');
  const builder = all.add('builder', lead);
  all.state(lead);
  all.state(builder);
  all.hub.answers = runs;
  return { ...all, lead, builder };
};

// Its question was given to the Lead, and has no answer.
const askedIn = async (): Promise<World> => {
  const all = await world();
  all.report(all.builder, 'asked', { kind: 'question', needs: 'manager' });
  all.item(all.lead, { id: 'given', what: 'wake', reports: [{ id: 'asked' }] });
  return all;
};

test('a member that waits for a pull request is not at rest until it was told, and is then', async () => {
  const { lead, builder, hub, waits, news, takes, pass, now, asks, wakes } = await askedIn();
  waits(builder);
  await pass(40);
  expect(asks(lead)).toEqual(nothing);
  hub.answers = merged;
  await pass(40);
  expect(news(builder)).toMatchObject([{ status: 'waiting' }]);
  expect(asks(lead)).toEqual(nothing);
  takes(builder);
  expect(asks(lead)).toEqual({ do: 'look', at: now() + 30 * 60_000 });
  await pass(30);
  expect(wakes(lead)).toContain('Still waiting for your answer');
});

// What was held before it is taken back by the operator, so that nothing but the news is held.
const holdsNews = async (all: World, session: string): Promise<void> => {
  const earlier = { id: 'earlier', from: 'operator' };
  all.item(session, { ...earlier, status: 'held' });
  all.waits(session);
  all.hub.answers = merged;
  await all.pass(2);
  all.item(session, { ...earlier, status: 'removed' });
};

test('a member for which such news is held is not at rest', async () => {
  const all = await askedIn();
  const { lead, builder, news, takes, pass, asks } = all;
  await holdsNews(all, builder);
  expect(news(builder)).toMatchObject([{ status: 'held' }]);
  await pass(60);
  expect(asks(lead)).toEqual(nothing);
  takes(builder);
  expect(asks(lead)).toMatchObject({ do: 'look' });
});

test('a manager for which such news is held is not woken before it was told', async () => {
  const all = await world();
  const { lead, builder, news, report, takes, pass, asks, wakes } = all;
  await holdsNews(all, lead);
  expect(news(lead)).toMatchObject([{ status: 'held' }]);
  report(builder, 'cause');
  await pass(60);
  expect(asks(lead)).toEqual(nothing);
  takes(lead);
  await pass(3);
  expect(wakes(lead)).toContain('Report cause');
});

test('a member that settles no conflicts has a turn after 2 hours, though its Lead has had its report', async () => {
  const { lead, builder, hub, now, news, state, pass, report, item, wakes, takes } = await world();
  hub.answers = saysOf(watchedOne, {}, detailsAs({ build: 'passed' }, { hasConflicts: true }));
  const conflict = { commit: 'abc', told: true };
  const wait = { since: now() };
  state(builder, { pullRequests: [openPullRequest(watchedOne, { waits: true, wait, conflict })] });
  report(builder, 'waits', { kind: 'progress' });
  item(lead, { id: 'given', what: 'wake', reports: [{ id: 'waits' }] });
  await pass(118);
  expect(news(builder)).toEqual([]);
  await pass(3);
  expect(news(builder)).toHaveLength(1);
  expect(news(builder)[0]?.message?.text).toContain('You have waited for 2 hours');
  // With that turn comes a new report, which its Lead hears of.
  takes(builder);
  report(builder, 'stuck', { kind: 'blocked', needs: 'manager' });
  await pass(3);
  expect(wakes(lead)).toContain('Report stuck');
});
