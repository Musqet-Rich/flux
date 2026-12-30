import type { PullRequest } from '@flux/protocol';
import { expect, test } from 'vitest';

import { BOX } from '../../test/box-log.ts';
import { handAgent } from '../../test/hand-agent.ts';
import type { HandRepos } from '../../test/hand-repos.ts';
import { handRepos } from '../../test/hand-repos.ts';
import { rounds } from '../../test/rounds.ts';
import { runningBox } from '../../test/running-box.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { sessionLog } from '../session/session-log.ts';

const minute = 60_000;
const day = 24 * 60 * minute;
// Each session has its own, as Flux gives them.
const folderOf = (name: string): string => `/worktrees/${name}`;
const folder = folderOf('a');
const merged = (number: number): PullRequest => ({
  id: `github.com/team/web#${String(number)}`,
  state: 'merged',
  head: `head${String(number)}`,
  waits: false,
});

interface World extends HandRepos {
  readonly box: RunningBox;
  // One that has a worktree and these pull requests, and did its work.
  readonly add: (name: string, pullRequests: readonly PullRequest[]) => string;
  readonly settle: (session: string) => void;
  // Until the next look at what is due is over.
  readonly pass: (time?: number) => Promise<void>;
}

const world = async (): Promise<World> => {
  let time = 1000 * day;
  const now = (): number => time;
  const repos = handRepos();
  const box = await runningBox(handAgent().agent, { repos: repos.repos, now });
  return {
    ...repos,
    box,
    add: (name, pullRequests) => {
      const session = `${BOX}-${name}`;
      const log = sessionLog({ box: BOX, log: box.store, now }, session);
      const body = { agent: 'claude', title: 'A title', message: { text: 'one' } };
      const turn = { id: 't1', openedBy: 'message' as const, how: 'finished' as const };
      box.store.append([
        { kind: 'session.created', session, body },
        log.change({ run: 'finished', doing: 'none', turn }),
        log.change({ folder: folderOf(name), branch: 'flux-1', pullRequests: [...pullRequests] }),
      ]);
      return session;
    },
    settle: (session) => {
      const value = { place: 'settled' as const, turn: 't1', at: time };
      box.store.append([{ kind: 'session.mark', session, body: { name: 'place', value } }]);
    },
    pass: async (more = minute) => {
      time += more;
      box.sessions.look();
      await rounds();
    },
  };
};

test('settling removes the worktree of one whose pull requests are all merged', async () => {
  const { box, add, settle, pass, looked, found, did } = await world();
  const session = add('a', [merged(1), merged(2)]);
  await pass();
  expect(looked).toEqual([]);
  settle(session);
  await pass();
  expect(looked).toEqual([
    { session: 'a', folder, merged: ['head1', 'head2'], isMergedOnly: true },
  ]);
  found([]);
  await rounds();
  found(['.env']);
  await rounds();
  expect(did).toEqual(['take', 'clear', 'forget']);
  expect(box.state(session)?.folder).toBeNull();
  expect(box.bodies('note', session)).toHaveLength(1);
  await pass();
  expect(looked).toHaveLength(2);
});

test('one that is open, or none at all, keeps it', async () => {
  const { add, settle, pass, looked } = await world();
  settle(add('a', []));
  settle(add('b', [merged(1), { ...merged(2), state: 'closed' }]));
  settle(add('c', [merged(1), { ...merged(2), state: 'open' }]));
  await pass();
  expect(looked).toEqual([]);
});

test('one that has to stay is not tried again until it is settled again, and nobody is told', async () => {
  const { box, add, settle, pass, looked, found } = await world();
  const session = add('a', [merged(1)]);
  settle(session);
  await pass();
  found('It has changes.');
  await rounds();
  await pass();
  expect(looked).toHaveLength(1);
  expect(box.bodies('note', session)).toEqual([]);
  settle(session);
  await pass();
  expect(looked).toHaveLength(2);
  found('It has changes.');
});

test('they go one after the other, and one that is busy later', async () => {
  const { box, add, settle, pass, looked, found } = await world();
  const busy = add('a', [merged(1)]);
  const log = sessionLog({ box: BOX, log: box.store, now: () => 0 }, busy);
  box.store.append([log.change({ background: [{ id: 'x', title: 'a build' }] })]);
  for (const one of [busy, add('b', [merged(1)]), add('c', [merged(1)])]) settle(one);
  await pass();
  expect(looked.map(({ session }) => session)).toEqual(['b']);
  await pass();
  expect(looked).toHaveLength(1);
  found('It has changes.');
  await rounds();
  expect(looked.map(({ session }) => session)).toEqual(['b', 'c']);
  found('It has changes.');
  await rounds();
  box.store.append([log.change({ background: null })]);
  await pass();
  expect(looked.map(({ session }) => session)).toEqual(['b', 'c', 'a']);
  found('It has changes.');
});

test('with the setting off, or once the session is deleted, settling removes none', async () => {
  const { box, add, settle, pass, looked } = await world();
  const session = add('a', [merged(1)]);
  const body = { name: 'remove-merged-worktrees', value: false };
  box.store.append([{ kind: 'setting', body }]);
  settle(session);
  await pass();
  expect(looked).toEqual([]);
  box.store.append([{ kind: 'setting', body: { ...body, value: true } }]);
  box.store.append([{ kind: 'session.deleted', session, body: { deleted: true } }]);
  await pass();
  expect(looked).toEqual([]);
  expect(box.state(session)?.folder).toBe(folder);
});

test('one that was deleted and may come back keeps it', async () => {
  const { box, add, settle, pass, looked } = await world();
  const session = add('a', [merged(1)]);
  settle(session);
  box.store.append([{ kind: 'session.deleted', session, body: { deleted: true } }]);
  await pass();
  expect(looked).toEqual([]);
});

test('turned on again it goes for what is settled from then on, not for what was settled before', async () => {
  const { box, add, settle, pass, looked, found } = await world();
  const body = { name: 'remove-merged-worktrees', value: false };
  box.store.append([{ kind: 'setting', body }]);
  settle(add('a', [merged(1)]));
  const later = add('b', [merged(2)]);
  await pass();
  box.store.append([{ kind: 'setting', body: { ...body, value: null } }]);
  await pass();
  expect(looked).toEqual([]);
  settle(later);
  await pass();
  expect(looked.map(({ session }) => session)).toEqual(['b']);
  found('It has changes.');
});
