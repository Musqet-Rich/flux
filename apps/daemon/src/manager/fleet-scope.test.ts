import { afterEach, expect, test } from 'vitest';

import { createAskRegistry } from '../create-ask-registry.ts';
import { createSessionStore } from '../create-session-store.ts';
import { openDatabase } from '../open-database.ts';
import { resolveRepoName } from '../resolve-repo-name.ts';
import { listFleet } from './list-fleet.ts';
import type { FleetFilter } from './fleet-filter.ts';
import type { ManagerControlOptions } from './manager-types.ts';

// `flux_sessions_list`'s scope and filters (ADR 0046 § 4). `mgr` works in /r/app and opened
// `kid` (idle, /r/other), `run` (running, /r/app) and `old` (archived, /r/app). `mate` (idle,
// /r/app) and `busy` (running, /r/other) are someone else's, and so is `gone` (archived, /r/other).

const asks = createAskRegistry();

afterEach(() => {
  asks.close();
});

const known = ['/r/app', '/r/other'];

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
    };
    return { shown: result.sessions.map((s) => s.session).toSorted(), hidden: result.hidden };
  };
};

test('the default scope is the sessions the caller opened, archived ones left out', async () => {
  const list = setup();
  // Hidden: what `all: true` would add, the caller itself, others' sessions and the archived.
  expect(await list({})).toEqual({ shown: ['kid', 'run'], hidden: 5 });
  expect(await list({ children: true })).toEqual({ shown: ['kid', 'run'], hidden: 5 });
});

test('all: true is the whole fleet, archived sessions included', async () => {
  const list = setup();
  const every = ['busy', 'gone', 'kid', 'mate', 'mgr', 'old', 'run'];
  expect(await list({ all: true })).toEqual({ shown: every, hidden: 0 });
});

test('a filter narrows within the scope and never widens it', async () => {
  const list = setup();
  // My running sessions; `busy` is hidden by the scope, not by the filter.
  expect(await list({ state: ['running'] })).toEqual({ shown: ['run'], hidden: 1 });
  expect(await list({ all: true, state: ['running'] })).toEqual({
    shown: ['busy', 'run'],
    hidden: 0,
  });
  expect(await list({ repo: 'other' })).toEqual({ shown: ['kid'], hidden: 2 });
  expect(await list({ all: true, repo: '/r/app/', state: ['idle', 'running'] })).toEqual({
    shown: ['mate', 'mgr', 'run'],
    hidden: 0,
  });
});

test('archived matches an archived session, whatever its stored state, and only those', async () => {
  const list = setup();
  expect(await list({ state: ['archived'] })).toEqual({ shown: ['old'], hidden: 1 });
  expect(await list({ all: true, state: ['archived', 'idle'] })).toEqual({
    shown: ['gone', 'kid', 'mate', 'mgr', 'old'],
    hidden: 0,
  });
});

test('an unknown repository is refused with the candidates, as the open refuses it', async () => {
  const list = setup();
  await expect(list({ repo: 'nope' })).rejects.toThrow(
    'repo "nope" is not a git repository under /r and matches none; known repositories: app, other',
  );
});
