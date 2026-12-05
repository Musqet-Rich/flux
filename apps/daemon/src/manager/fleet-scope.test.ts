import { afterEach, expect, test } from 'vitest';

import { createAskRegistry } from '../create-ask-registry.ts';
import { createSessionStore } from '../create-session-store.ts';
import { openDatabase } from '../open-database.ts';
import { resolveRepoName } from '../resolve-repo-name.ts';
import { listFleet } from './list-fleet.ts';
import type { FleetFilter } from './fleet-filter.ts';
import type { ManagerControlOptions } from './manager-types.ts';

// `flux_sessions_list`'s scope (ADR 0046 § 4). `mgr` works in /r/app and opened `kid` in
// /r/other; `mate` shares mgr's repository; `asker`, in a third, has an open ask; `far` and `busy`
// are someone else's in /r/other; `gone` is archived in mgr's own repository.

const asks = createAskRegistry();

afterEach(() => {
  asks.close();
});

const known = ['/r/app', '/r/other', '/r/third'];

// The open's own resolver over a box that knows three repositories.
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
    sessions.create({
      title: session,
      repo,
      worktree: `/w/${session}`,
      branch: 'b',
      base: 'HEAD',
      harness: 'claude',
      session,
      ...extra,
    });
  };
  add('mgr', '/r/app', { manager: true });
  add('kid', '/r/other', { opener: 'mgr' });
  add('mate', '/r/app');
  add('asker', '/r/third');
  add('far', '/r/other');
  add('busy', '/r/other');
  add('gone', '/r/app');
  sessions.setState('busy', 'running');
  sessions.setArchived('gone', true);
  void asks.ask({ askId: 'a1', session: 'asker', question: 'Which region?' }, 60_000);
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

test('the default lists children, the own repository and open asks, counting the rest', async () => {
  const list = setup();
  expect(await list({})).toEqual({ shown: ['asker', 'kid', 'mate', 'mgr'], hidden: 2 });
});

test('all lifts the default scope but never lists an archived session', async () => {
  const list = setup();
  const every = ['asker', 'busy', 'far', 'kid', 'mate', 'mgr'];
  expect(await list({ all: true })).toEqual({ shown: every, hidden: 0 });
});

test('the filters combine with AND and replace the default scope', async () => {
  const list = setup();
  expect(await list({ repo: 'other' })).toEqual({ shown: ['busy', 'far', 'kid'], hidden: 0 });
  expect(await list({ repo: '/r/other/', state: ['running'] })).toEqual({
    shown: ['busy'],
    hidden: 0,
  });
  expect(await list({ state: ['idle', 'running'], children: true })).toEqual({
    shown: ['kid'],
    hidden: 0,
  });
  expect(await list({ children: true, state: ['ended'], all: true })).toEqual({
    shown: [],
    hidden: 0,
  });
});

test('an unknown repository is refused with the candidates, as the open refuses it', async () => {
  const list = setup();
  await expect(list({ repo: 'nope' })).rejects.toThrow(
    'repo "nope" is not a git repository under /r and matches none; known repositories: app, other, third',
  );
});
