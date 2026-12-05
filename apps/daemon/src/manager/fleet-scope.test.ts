import { afterEach, expect, test } from 'vitest';

import { createAskRegistry } from '../create-ask-registry.ts';
import { createSessionStore } from '../create-session-store.ts';
import { openDatabase } from '../open-database.ts';
import { resolveRepoName } from '../resolve-repo-name.ts';
import { listFleet } from './list-fleet.ts';
import type { FleetFilter } from './fleet-filter.ts';
import type { ManagerControlOptions } from './manager-types.ts';

// `flux_sessions_list`'s scope and filters (ADR 0046 § 4). The default scope, also named by
// `children: true`, is the caller's children by opener or parent. `mgr` works in /r/app and opened
// `kid` (idle, /r/other), `run` (running, /r/app) and `old` (archived, /r/app). `mate` (idle,
// /r/app) and `busy` (running, /r/other) are someone else's, and so is `gone` (archived, /r/other).

const asks = createAskRegistry();

afterEach(() => {
  asks.close();
});

const known = ['/r/app', '/r/far', '/r/other'];

// The open's own resolver over a box that knows two repositories.
const sources = {
  reposDir: '/r',
  isRepo: (path: string) => Promise.resolve(known.includes(path)),
  reposIn: () => Promise.resolve(null),
  known: () => Promise.resolve(known),
};

const setup = () => {
  const db = openDatabase(':memory:');
  const sessions = createSessionStore({ db, lastSeq: () => 0, worktreeExists: () => true });
  const add = (session: string, repo: string, extra: object = {}): void => {
    const row = { title: session, worktree: `/w/${session}`, branch: 'b', base: 'HEAD' };
    sessions.create({ ...row, repo, harness: 'claude', session, ...extra });
  };
  add('mgr', '/r/app', { manager: true });
  add('kid', '/r/other', { opener: 'mgr' });
  add('run', '/r/app', { opener: 'mgr' });
  add('old', '/r/app', { opener: 'mgr' });
  add('mate', '/r/app');
  add('busy', '/r/other');
  add('gone', '/r/other');
  sessions.setState('run', 'running');
  sessions.setState('busy', 'running');
  sessions.setArchived('old', true);
  sessions.setArchived('gone', true);
  const options = {
    sessions,
    asks,
    resolveRepo: (repo: string) => resolveRepoName(repo, sources),
  } as unknown as ManagerControlOptions;
  return async (filter: FleetFilter) => {
    const result = (await listFleet(options, sessions.get('mgr'), filter)) as {
      sessions: { session: string }[];
      hidden: number;
      hiddenArchived: number;
    };
    const shown = result.sessions.map((s) => s.session).toSorted();
    return { shown, hidden: result.hidden, hiddenArchived: result.hiddenArchived };
  };
};

test("the default scope and children: true are the caller's children, archived ones out", async () => {
  const list = setup();
  // Hidden: what `all: true` would add, the caller and others' live sessions apart from the
  // archived (`old`, `gone`).
  const scoped = { shown: ['kid', 'run'], hidden: 3, hiddenArchived: 2 };
  expect(await list({})).toEqual(scoped);
  expect(await list({ children: true })).toEqual(scoped);
});

test('all: true is the whole fleet, archived sessions included', async () => {
  const list = setup();
  const every = ['busy', 'gone', 'kid', 'mate', 'mgr', 'old', 'run'];
  expect(await list({ all: true })).toEqual({ shown: every, hidden: 0, hiddenArchived: 0 });
});

test('a filter narrows within the scope and never widens it', async () => {
  const list = setup();
  // My running sessions; `busy` is hidden by the scope, not by the filter.
  expect(await list({ state: ['running'] })).toEqual({
    shown: ['run'],
    hidden: 1,
    hiddenArchived: 0,
  });
  expect(await list({ all: true, state: ['running'] })).toEqual({
    shown: ['busy', 'run'],
    hidden: 0,
    hiddenArchived: 0,
  });
  expect(await list({ repo: 'other' })).toEqual({ shown: ['kid'], hidden: 1, hiddenArchived: 1 });
  expect(await list({ all: true, repo: '/r/app/', state: ['idle', 'running'] })).toEqual({
    shown: ['mate', 'mgr', 'run'],
    hidden: 0,
    hiddenArchived: 0,
  });
});

test('archived matches an archived session, whatever its stored state, and only those', async () => {
  const list = setup();
  expect(await list({ state: ['archived'] })).toEqual({
    shown: ['old'],
    hidden: 0,
    hiddenArchived: 1,
  });
  expect(await list({ all: true, state: ['archived', 'idle'] })).toEqual({
    shown: ['gone', 'kid', 'mate', 'mgr', 'old'],
    hidden: 0,
    hiddenArchived: 0,
  });
});

test('an unknown repository is refused with the candidates, as the open refuses it', async () => {
  const list = setup();
  await expect(list({ repo: 'nope' })).rejects.toThrow(
    'repo "nope" is not a git repository under /r and matches none; known repositories: app, far, other',
  );
});

// #232: a general lists only its descendants, so a refused `repo` names only its own and their
// repositories; a real repository past its reach still resolves, and simply lists nothing.
test("a general's refusal names only the repositories within its reach", async () => {
  const db = openDatabase(':memory:');
  const sessions = createSessionStore({ db, lastSeq: () => 0, worktreeExists: () => true });
  const add = (session: string, repo: string, extra: object): void => {
    const row = { title: session, worktree: `/w/${session}`, branch: 'b', base: 'HEAD' };
    sessions.create({ ...row, repo, harness: 'claude', session, ...extra });
  };
  add('fm', '/r/other', { manager: true, chain: true });
  add('gen', '/r/other', { manager: true, chain: true, parent: 'fm', opener: 'fm' });
  add('cap', '/r/app', { parent: 'gen', opener: 'gen' });
  add('elsewhere', '/r/far', { parent: 'fm', opener: 'fm' });
  const options = {
    sessions,
    asks,
    resolveRepo: (repo: string, reach?: readonly string[]) =>
      resolveRepoName(repo, { ...sources, reach }),
  } as unknown as ManagerControlOptions;
  const list = (caller: string, filter: FleetFilter) =>
    listFleet(options, sessions.get(caller), filter);
  await expect(list('gen', { repo: 'nope' })).rejects.toThrow(
    'repo "nope" is not a git repository under /r and matches none; repositories in your reach: app, other',
  );
  await expect(list('gen', { repo: 'far' })).resolves.toMatchObject({ sessions: [] });
  await expect(list('gen', { repo: 'app' })).resolves.toMatchObject({
    sessions: [{ session: 'cap' }],
  });
  // The field marshal's list is the whole fleet, so its refusal names every repository.
  await expect(list('fm', { repo: 'nope' })).rejects.toThrow('known repositories: app, far, other');
});
