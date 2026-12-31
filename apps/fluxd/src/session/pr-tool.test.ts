// @full-writes
import type { PullRequest } from '@flux/protocol';
import { expect, test } from 'vitest';

import { detailsAs, seenAs } from '../../test/hand-github.ts';
import { prNow, type PrWorld, prWorld } from '../../test/pr-world.ts';
import { openPullRequest as open } from '../../test/watch-world.ts';
import { whyWorktreeKept } from '../commands/why-worktree-kept.ts';
import type { LookCame } from '../pull-requests/pull-request-looks.ts';
import { fluxTools } from './flux-tools.ts';

const one = 'github.com/team/web#1';
const two = 'github.com/team/web#2';
const minute = 60_000;
const wait = { since: prNow, commit: null, check: null };

const refused = (words: string): object => ({
  failed: true,
  text: expect.stringContaining(words) as unknown,
});
const looksLike = (world: PrWorld, came: LookCame): void => {
  world.github.comes = () => came;
};
const seen = (state: 'open' | 'merged' | 'closed'): LookCame => ({
  at: prNow,
  seen: seenAs({ state }),
  details: detailsAs(),
});

test.each(['ordinary', 'builder', 'lead', 'director'] as const)(
  'also a session that is %s can wait for its own, and is answered at once',
  async (role) => {
    const world = await prWorld(role);
    const { manager, pr, has, now, saw } = world;
    has(manager, [open(two), open(one, { title: 'Fix the clock' })]);
    saw(one, { head: 'abcdef1234' }, detailsAs({ build: 'running' }), 30_000);
    const { text, failed } = await pr({ pr: 'team/web#1' });
    expect(failed).toBe(false);
    expect(text).toBe(
      'You wait for github.com/team/web#1. Now: github.com/team/web#1 is open. Its last commit is abcdef1. 1 check: 1 still running ("build"). GitHub said so less than a minute ago. A message from Flux tells you once its checks have ended, once it is merged or closed, a review asks for changes or it has conflicts, and after 2 hours at the latest. End your turn, and do not ask GitHub yourself meanwhile.',
    );
    expect(now()).toEqual([open(two), open(one, { title: 'Fix the clock', waits: true, wait })]);
    expect(world.looked).toEqual([]);
  },
);

test('one that waits for another commit than the one with those conflicts is answered as usual', async () => {
  const { manager, pr, has } = await prWorld();
  has(manager, [open(one, { conflict: { commit: 'abcdef1234', told: true } })]);
  const { text } = await pr({ pr: one, commit: '1234567' });
  expect(text).toContain('A message from Flux tells you once the checks of 1234567 have ended');
  expect(text).not.toContain('told already');
  expect((await pr({ pr: one, commit: 'ABCDEF1' })).text).toContain('told already');
});

test('a commit and a check can be named, and a new wait takes the place of the old', async () => {
  const { manager, pr, has, now } = await prWorld();
  has(manager, [open(one, { waits: true, wait: { since: 5 } })]);
  const { text } = await pr({ pr: one, commit: 'ABCDEF1234', check: ' e2e\u202E ' });
  expect(text).toContain('once the checks of ABCDEF1 have ended, with "e2e\\u202e" among them,');
  expect(text).not.toContain('Now:');
  expect(now()).toEqual([
    open(one, { waits: true, wait: { since: prNow, commit: 'ABCDEF1234', check: 'e2e\u202E' } }),
  ]);
});

test('with conflicts that it was told of it hears that nothing more comes of them', async () => {
  const { manager, pr, has, now } = await prWorld();
  const conflict = { commit: 'abcdef1234', told: true };
  has(manager, [open(one, { conflict })]);
  const { text, failed } = await pr({ pr: one });
  expect(failed).toBe(false);
  expect(text).toMatch(
    /If you have pushed since, all is as usual: .* If not, you were told already/u,
  );
  expect(text).toContain('conflicts with its base branch with abcdef1 as its last commit. While');
  expect(text).not.toContain('A message from Flux tells you');
  expect(text).toContain('End your turn, and do not ask GitHub yourself meanwhile.');
  expect(now()).toEqual([open(one, { conflict, waits: true, wait })]);
  has(manager, [open(one, { conflict: { told: true } })]);
  expect((await pr({ pr: one })).text).toContain('conflicts with its base branch. While');
  has(manager, [open(one, { conflict: { ...conflict, told: false } })]);
  expect((await pr({ pr: one })).text).toContain('A message from Flux tells you');
});

test('a number alone is one of the repo that the session works in', async () => {
  const world = await prWorld();
  const { box, manager, pr, has, now } = world;
  expect(await pr({ pr: 1 })).toEqual(refused('Its number alone is enough only if'));
  has(manager, [open(one)]);
  const body = { ...box.state(manager), repo: { remote: 'github.com/team/web' } };
  box.store.append([{ kind: 'session.state', session: manager, term: 1, body }]);
  expect(await pr({ pr: 1 })).toMatchObject({ failed: false });
  expect(now()).toMatchObject([{ id: one, waits: true }]);
});

test('one that no session has is added once GitHub has shown it', async () => {
  const { pr, now, looked, github } = await prWorld();
  const came = Promise.withResolvers<LookCame>();
  github.comes = () => came.promise;
  const asking = pr({ pr: 'https://github.com/team/web/pull/1/files' });
  expect(now()).toEqual([]);
  came.resolve(seen('open'));
  expect(await asking).toMatchObject({ failed: false });
  expect(looked).toEqual([one]);
  const fine = { trouble: null, troubleSince: null };
  expect(now()).toEqual([{ id: one, ...seenAs(), ...fine, waits: true, wait }]);
});

test('it can only keep a worktree, as all that a session has must be merged', async () => {
  const { box, manager, pr, has, team } = await prWorld();
  has(manager, [open(two, { state: 'merged' })]);
  const kept = (): string | undefined => whyWorktreeKept.why({ log: box.store }, team.row(manager));
  expect(kept()).toBeUndefined();
  await pr({ pr: one });
  expect(kept()).toBe('Not all of its pull requests are merged.');
});

test.each<[LookCame, string]>([
  ['refused', 'GitHub does not show it to the sign-in of this box, or it is not there.'],
  ['no_program', 'this box does not have `gh`'],
  ['signed_out', '`gh` is not signed in'],
  ['no_answer', 'GitHub gives no answer.'],
  ['later', 'Flux cannot ask GitHub at the moment'],
  ['limited', 'Flux cannot ask GitHub at the moment'],
])('if that comes to %s nothing is written', async (came, words) => {
  const world = await prWorld();
  looksLike(world, came);
  expect(await world.pr({ pr: one })).toEqual(refused(words));
  expect(world.now()).toEqual([]);
});

test('there is nothing to wait for with one that is over', async () => {
  const world = await prWorld();
  const { manager, pr, has, now, looked } = world;
  const all = [open(one, { state: 'merged' }), open(two, { state: 'closed' })];
  has(manager, all);
  expect(await pr({ pr: one })).toEqual({
    text: `${one} is merged already, so there is nothing to wait for.`,
    failed: false,
  });
  expect(looked).toEqual([]);
  // Somebody may have opened it again.
  looksLike(world, seen('closed'));
  expect((await pr({ pr: two })).text).toContain('was closed without a merge already');
  expect(now()).toEqual(all);
  looksLike(world, seen('open'));
  await pr({ pr: two });
  expect(looked).toEqual([two, two]);
  expect(now()[1]).toMatchObject({ id: two, state: 'open', waits: true });
});

const another = async (
  role: 'lead' | 'director' | 'builder',
  under?: string,
): Promise<PrWorld & { other: string }> => {
  const world = await prWorld(role);
  const other = world.under('The "door"', under);
  world.has(other, [open(one.replace('team', 'Team'))]);
  return { ...world, other };
};

test('a manager does not wait for one of its Builder, and is told to ask that', async () => {
  const world = await another('lead');
  const { pr, now, looked, team, other } = world;
  const answer = await pr({ pr: one });
  expect(answer).toEqual(refused('Your Builder "The \'door\'" has it, waits for it and reports'));
  expect([now(), looked]).toEqual([[], []]);
  // Nobody is told of it any more.
  team.settle(other);
  expect(await pr({ pr: one })).toMatchObject({ failed: false });
});

test('nor the Director for one further down', async () => {
  const world = await prWorld('director');
  const lead = world.under('a lead');
  const builder = world.under('a builder', lead);
  world.has(builder, [open(one)]);
  expect(await world.pr({ pr: one })).toEqual(refused('The session of your team "a builder" has'));
});

test('nor any session for one of a session that it does not lead', async () => {
  const world = await another('builder', 'director');
  expect(await world.pr({ pr: one })).toEqual(refused('and only that one can wait for it.'));
  // What both have was the own of each.
  world.has(world.manager, [open(one)]);
  expect(await world.pr({ pr: one })).toMatchObject({ failed: false });
});

test('one that another session gets while GitHub is asked is left to that', async () => {
  const world = await prWorld();
  world.github.comes = () => {
    world.has(world.under('quick'), [open(one)]);
    return seen('open');
  };
  expect(await world.pr({ pr: one })).toEqual(refused('Your Builder "quick" has it'));
  expect(world.now()).toEqual([]);
});

test('and one that its own agent opens meanwhile is there once', async () => {
  const world = await prWorld();
  world.github.comes = () => {
    world.has(world.manager, [open(one)]);
    return seen('open');
  };
  await world.pr({ pr: one });
  expect(world.now()).toMatchObject([{ id: one, waits: true }]);
});

test('"stop" ends the wait, and nothing else', async () => {
  const { manager, pr, has, now } = await prWorld();
  has(manager, [open(two, { waits: true, wait }), open(one, { waits: true, wait })]);
  expect(await pr({ pr: one, stop: true })).toEqual({
    text: `You do not wait for ${one} any more.`,
    failed: false,
  });
  const left = [open(two, { waits: true, wait }), open(one, { wait: null })];
  expect(now()).toEqual(left);
  expect((await pr({ pr: one, stop: true })).text).toContain('so nothing was changed');
  expect((await pr({ pr: 'team/web#9', stop: true })).text).toContain('so nothing was changed');
  expect(now()).toEqual(left);
});

test('"look" only says how it stands, whoever has it, and asks nobody if that is new', async () => {
  const { pr, now, saw, looked } = await another('lead');
  saw(one, { review: 'approved' }, detailsAs({ build: 'passed' }), 90_000);
  expect(await pr({ pr: one, look: true })).toEqual({
    text: `${one} is open. Its last commit is abc. 1 check: 1 passed. It is approved. GitHub said so a minute ago.`,
    failed: false,
  });
  expect([now(), looked]).toEqual([[], []]);
});

test('"look" asks about one that was seen long ago or never, but not once it is merged', async () => {
  const world = await prWorld();
  const { pr, now, saw, looked } = world;
  expect((await pr({ pr: one, look: true })).text).toContain('1 still running ("build")');
  saw(one, { review: 'approved' }, detailsAs(), 5 * minute);
  expect((await pr({ pr: one, look: true })).text).toContain('1 still running ("build")');
  looksLike(world, 'signed_out');
  expect(await pr({ pr: one, look: true })).toEqual({
    text: `Flux cannot look at it now: \`gh\` is not signed in on this box. When it was last seen: ${one} is open. Its last commit is abc. Nothing tests it. It is approved. GitHub said so 5 minutes ago.`,
    failed: true,
  });
  expect((await pr({ pr: two, look: true })).text).toMatch(/signed in on this box\.$/u);
  saw(two, { state: 'merged' }, detailsAs(), 500 * minute);
  expect((await pr({ pr: two, look: true })).text).toContain('is merged.');
  expect(looked).toEqual([one, one, one, two]);
  expect(now()).toEqual([]);
});

test('a subagent can look, but neither wait nor end that', async () => {
  const { manager, pr, has, now } = await prWorld();
  has(manager, [open(one)]);
  const no = refused('Only the main agent can wait');
  expect([await pr({ pr: one }, true), await pr({ pr: one, stop: true }, true)]).toEqual([no, no]);
  expect(await pr({ pr: one, look: true }, true)).toMatchObject({ failed: false });
  expect(now()).toEqual([open(one)]);
});

test.each<[string, object, string]>([
  ['nothing', {}, 'The pull request could not be read'],
  ['words', { pr: 'hunter2' }, 'The pull request could not be read'],
  ['an address elsewhere', { pr: 'https://hunter2.invalid/a/b/pull/1' }, 'could not be read'],
  ['a short commit', { pr: one, commit: 'abc' }, 'The commit could not be read'],
  ['a branch', { pr: one, commit: 'hunter2' }, 'The commit could not be read'],
  ['an empty check', { pr: one, check: ' ' }, 'The check could not be read'],
  ['a check too long', { pr: one, check: 'x'.repeat(301) }, 'The check could not be read'],
  ['a check that is none', { pr: one, check: 5 }, 'The check could not be read'],
  ['a word for a switch', { pr: one, stop: 'hunter2' }, 'are true or left out'],
  ['a number for a switch', { pr: one, look: 1 }, 'are true or left out'],
  ['both', { pr: one, look: true, stop: true }, 'not both'],
  ['a check to look', { pr: one, look: true, check: 'e2e' }, 'only for a wait'],
  ['a commit to stop', { pr: one, stop: true, commit: 'abcdef1' }, 'only for a wait'],
])('of %s it says what is wrong, without repeating it', async (_, input, words) => {
  const { manager, pr, has, now } = await prWorld();
  has(manager, [open(one)]);
  const answer = await pr(input);
  expect(answer).toEqual(refused(words));
  expect(answer.text).not.toContain('hunter2');
  expect(now()).toEqual([open(one)]);
});

const fifty = (waits: (at: number) => boolean): PullRequest[] =>
  Array.from({ length: 50 }, (_, at) =>
    open(`github.com/team/api#${String(at)}`, { waits: waits(at), wait }),
  );

test.each<[string, PullRequest[], string]>([
  ['one that is over', fifty(() => true).with(7, open(two, { state: 'closed' })), two],
  ['one that it does not wait for', fifty((at) => at < 5), 'github.com/team/api#5'],
])('of more than 50 the first to go is %s', async (_, all, gone) => {
  const { manager, pr, has, now } = await prWorld();
  has(manager, all);
  await pr({ pr: one });
  const left = all.map(({ id }) => id).filter((id) => id !== gone);
  expect(now().map(({ id }) => id)).toEqual([...left, one]);
});

test('with 50 that it waits for one more is refused, and none of them goes', async () => {
  const { manager, pr, has, now } = await prWorld();
  const all = fifty(() => true);
  has(manager, all);
  expect(await pr({ pr: one })).toEqual(refused('You wait for as many as one session can.'));
  expect(now()).toEqual(all);
  // One of them can still be waited for anew, and makes room if it is not waited for any more.
  expect(await pr({ pr: 'github.com/team/api#3' })).toMatchObject({ failed: false });
  await pr({ pr: 'github.com/team/api#3', stop: true });
  expect(await pr({ pr: one })).toMatchObject({ failed: false });
  expect(now()).toHaveLength(50);
});

test('a Builder is told of it on its card, as it is the one that waits', () => {
  expect(fluxTools.onCard('builder').tools.join(' ')).toContain('call `flux_pr` and end your turn');
  expect(fluxTools.onCard('lead').tools.join(' ')).not.toContain('flux_pr');
});
