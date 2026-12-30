import type { SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { orderWorld, type OrderWorld } from '../../test/order-world.ts';
import { watchedSessions } from '../pull-requests/watched-sessions.ts';
import { sessionLog } from '../session/session-log.ts';

const folder = '/worktrees/web';
const merged = {
  id: 'github.com/team/web#1',
  state: 'merged',
  head: 'head1',
  waits: false,
} as const;

// One of the team that has a worktree, and more.
const withWorktree = ({ box, under }: OrderWorld, more: Partial<SessionState> = {}): string => {
  const web = under('web');
  const log = sessionLog({ box: BOX, log: box.store, now: () => 1000 }, web);
  box.store.append([log.change({ folder, branch: 'flux-1', pullRequests: [merged], ...more })]);
  return web;
};

test('the worktree goes if all was merged, and the manager hears it', async () => {
  const world = await orderWorld();
  const { box, update, hand } = world;
  const web = withWorktree(world);
  const updating = update({ session: web, close: true });
  await box.until(() => hand.looked.length === 1);
  expect(hand.looked[0]).toMatchObject({ folder, isMergedOnly: true });
  hand.found([]);
  await box.until(() => hand.looked.length === 2);
  hand.found([]);
  expect((await updating).text).toMatch(
    /Its worktree was removed, with all in it that git ignores, and its branch stays in the repo\.$/u,
  );
  expect(box.state(web)?.folder).toBeNull();
  expect(hand.did).toContain('take');
});

const firstLook = ({ box, hand }: OrderWorld): Promise<void> =>
  box.until(() => hand.looked.length === 1);
const secondLook = async (world: OrderWorld): Promise<void> => {
  await firstLook(world);
  world.hand.found([]);
  await world.box.until(() => world.hand.looked.length === 2);
};

test.each([
  ['first', firstLook],
  ['second', secondLook],
])('it stays if the session is brought back during the %s look', async (_, look) => {
  const world = await orderWorld();
  const { box, update, hand } = world;
  const web = withWorktree(world);
  const updating = update({ session: web, close: true });
  await look(world);
  const value = { place: 'normal', turn: null, at: 1000 };
  box.store.append([{ kind: 'session.mark', session: web, body: { name: 'place', value } }]);
  hand.found(['.env']);
  expect((await updating).text).toMatch(
    /: It was closed, and somebody has brought it back since\. Its worktree stays at "\/worktrees\/web": The session was brought back\.$/u,
  );
  expect(hand.did).toEqual([]);
  expect(box.state(web)).toMatchObject({ folder });
});

test('it stays if something in it would be lost, and the manager hears where and why', async () => {
  const world = await orderWorld();
  const { box, update, hand, team } = world;
  const web = withWorktree(world);
  const updating = update({ session: web, close: true });
  await box.until(() => hand.looked.length === 1);
  hand.found('It has changes that are not committed.');
  expect(await updating).toMatchObject({ failed: false });
  expect((await updating).text).toMatch(
    /Its worktree stays at "\/worktrees\/web": It has changes that are not committed\.$/u,
  );
  expect(team.row(web).place?.place).toBe('settled');
});

test.each([
  ['no pull request', { pullRequests: [] }, 'It has no pull request that was merged.'],
  [
    'one that is not merged',
    { pullRequests: [merged, { ...merged, id: 'github.com/team/web#2', state: 'open' as const }] },
    'Not all of its pull requests are merged.',
  ],
])('nobody looks into the worktree of one with %s', async (_, more, why) => {
  const world = await orderWorld();
  const web = withWorktree(world, more);
  expect((await world.update({ session: web, close: true })).text).toContain(
    `Its worktree stays at "/worktrees/web": ${why}`,
  );
  expect(world.hand.looked).toEqual([]);
});

test('the setting of the operator counts', async () => {
  const world = await orderWorld();
  const web = withWorktree(world);
  const body = { name: 'remove-merged-worktrees', value: false };
  world.box.store.append([{ kind: 'setting', body }]);
  expect((await world.update({ session: web, close: true })).text).toContain(
    'The operator has set that worktrees stay.',
  );
});

test('no pull request of it is watched any more, and a report that waits is still to be read', async () => {
  const world = await orderWorld();
  const { box, update } = world;
  const web = withWorktree(world, { pullRequests: [{ ...merged, state: 'open' }] });
  const report = { id: 'r1', kind: 'done', needs: 'none', status: 'I am done.' };
  box.store.append([{ kind: 'report', session: web, term: 1, body: report }]);
  expect(watchedSessions(box.store, BOX)).toHaveLength(1);
  await update({ session: web, close: true });
  expect(watchedSessions(box.store, BOX)).toEqual([]);
  const { text } = await world.read({ session: web });
  expect(text).toContain('Settled by you.');
  expect(text).toContain('Report r1, just now, new to you');
});

test('a command from an app is refused, and changes nothing', async () => {
  const { box, under, team } = await orderWorld();
  const web = under('web');
  const id = box.command('session.update', { title: 'x', closed: true }, { to: web });
  expect(box.result(id)).toMatchObject({ state: 'refused', code: 'not_allowed' });
  expect(team.row(web)).toMatchObject({ title: 'web' });
});
