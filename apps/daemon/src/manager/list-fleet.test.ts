import { expect, test } from 'vitest';

import { createAccountUsage } from '../account/create-account-usage.ts';
import { createAskRegistry } from '../create-ask-registry.ts';
import { createSessionStore } from '../create-session-store.ts';
import { openDatabase } from '../open-database.ts';
import { renderAccountUsage } from './render-account-usage.ts';
import { listFleet } from './list-fleet.ts';
import type { ManagerControlOptions } from './manager-types.ts';

// The list a manager gets carries each session's Claude account and that account's usage, which
// `flux_sessions_list` renders onto the session's line; a session with neither carries neither.

test('the list carries the account and usage, and the line shows them', () => {
  const db = openDatabase(':memory:');
  const sessions = createSessionStore({ db, lastSeq: () => 0, worktreeExists: () => true });
  const row = { title: 't', repo: '/r', worktree: '/w', branch: 'b', base: 'HEAD' } as const;
  sessions.create({ ...row, session: 'mgr', harness: 'claude', manager: true });
  sessions.create({ ...row, session: 'c1', harness: 'claude' });
  sessions.create({ ...row, session: 'p1', harness: 'pi' });
  const usage = createAccountUsage(db);
  const account = { kind: 'oauth', email: 'someone@example.com', org: 'Example Org' };
  usage.record('mgr', account);
  usage.record('c1', account);
  const windows = [{ name: 'five_hour', utilisation: 0.42, resetsAt: '2026-12-04T22:10:00.000Z' }];
  usage.observe({ seq: 1, ts: 'x', session: 'mgr', type: 'rate_limit', payload: { windows } });
  const options = { sessions, asks: createAskRegistry() } as unknown as ManagerControlOptions;
  const listed = listFleet(options, sessions.get('mgr')) as { sessions: { session: string }[] };
  const c1 = listed.sessions.find((s) => s.session === 'c1') as object;
  expect(c1).toMatchObject({ account, usage: windows });
  expect(listed.sessions.find((s) => s.session === 'p1')).not.toHaveProperty('account');
  expect(renderAccountUsage(c1, Date.parse('2026-12-04T20:00:00.000Z'))).toBe(
    '  acct someone@example.com (Example Org) 5h 42% (resets 2h10m)',
  );
});
