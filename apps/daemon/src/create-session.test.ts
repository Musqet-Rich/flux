import { expect, test } from 'vitest';

import { createEventLog } from './create-event-log.ts';
import { createSession } from './create-session.ts';
import { createSessionStore } from './create-session-store.ts';
import { DaemonError } from './daemon-error.ts';
import type { HandlerContext } from './handler-context.ts';
import { openDatabase } from './open-database.ts';

// The opener (ADR 0042 § 9) is written with the session row, so a create that fails after the
// insert (here the `session.created` append) still leaves a row its opening manager may answer.

const context = (failAppend: boolean) => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const append: typeof log.append = (session, input) => {
    if (failAppend) throw new DaemonError('internal', 'disk full');
    return log.append(session, input);
  };
  const ctx = {
    agents: ['claude'],
    worktreesDir: '/w',
    git: {
      branches: () => Promise.resolve([]),
      revParse: () => Promise.resolve('abc123'),
      fetchOrigin: () => Promise.resolve(null),
      addWorktree: () => Promise.resolve(),
    },
    sessions,
    log: { ...log, append },
  } as unknown as HandlerContext;
  return { ctx, sessions };
};

const spec = { repo: '/r', branch: 'feat', harness: 'claude' as const, resolution: {} };

test('the opener is on the row even when the create fails after the insert', async () => {
  const { ctx, sessions } = context(true);
  await expect(createSession(ctx, { ...spec, opener: 'mgr' })).rejects.toThrow(/disk full/u);
  expect(sessions.list().map((row) => sessions.get(row.session).opener)).toEqual(['mgr']);
});

test('a session the operator opens has no opener', async () => {
  const { ctx, sessions } = context(false);
  const summary = await createSession(ctx, spec);
  expect('opener' in sessions.get(summary.session)).toBe(false);
});

// Friction F13: a manager's new branch fetches origin first and, with no base given, starts from
// what fetchOrigin names for it (origin/<branch>, else the default branch); an explicit base is
// still fetched for; the operator's keeps HEAD.
test.each([
  [{ opener: 'mgr' }, ['fetch feat'], 'origin/main'],
  [{ opener: 'mgr', base: 'origin/dev' }, ['fetch feat'], 'origin/dev'],
  [{}, [], 'HEAD'],
  [{ base: 'v1' }, [], 'v1'],
])('a create with %o fetches %o and reads its base from %s', async (extra, fetched, rev) => {
  const { ctx } = context(false);
  const calls: string[] = [];
  const read: string[] = [];
  const git = {
    ...ctx.git,
    fetchOrigin: (_repo: string, branch: string) => {
      calls.push(`fetch ${branch}`);
      return Promise.resolve('origin/main');
    },
    revParse: (_repo: string, r: string) => {
      read.push(r);
      return Promise.resolve('abc123');
    },
  };
  await createSession({ ...ctx, git }, { ...spec, ...extra });
  expect([calls, read]).toEqual([fetched, [rev]]);
});

test("a manager's open falls back to HEAD when origin names no default branch", async () => {
  const { ctx } = context(false);
  const read: string[] = [];
  const git = {
    ...ctx.git,
    revParse: (_repo: string, r: string) => {
      read.push(r);
      return Promise.resolve('abc123');
    },
  };
  await createSession({ ...ctx, git }, { ...spec, opener: 'mgr' });
  expect(read).toEqual(['HEAD']);
});
