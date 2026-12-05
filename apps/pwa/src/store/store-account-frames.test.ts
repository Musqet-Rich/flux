import type { SessionSummary } from '@flux/protocol';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';

// The session's Claude account and usage stay current between lists: a `session.account` frame
// restates both for its session, and a live `rate_limit` event reaches every session the store
// knows to be on the logging session's account.

const summary = (session: string, extra: Partial<SessionSummary> = {}): SessionSummary => ({
  session,
  title: session,
  repo: '/repos/r',
  branch: 'flux/one',
  harness: 'claude',
  state: 'idle',
  lastSeq: 0,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...extra,
});

const alice = { kind: 'oauth', email: 'alice@example.com' };
const window = { name: 'five_hour', utilisation: 0.4, resetsAt: '2999-01-01T00:00:00.000Z' };

test('a session.account frame and a later rate_limit reach the account’s sessions', async () => {
  const sessions = [summary('a1', { account: alice }), summary('new')];
  const box = await pairedStore([], { hello: () => ({ protocol: 1, daemon: 'box', sessions }) });
  const { store, relay } = box;
  await until(() => store.state.sessions.length === 2);
  await relay.ephemeral({ type: 'session.account', session: 'new', account: alice });
  await until(() => store.state.sessions[1]?.account !== undefined);
  const ts = '2026-01-01T00:00:00Z';
  const payload = { windows: [window] };
  await relay.emit({ seq: 1, ts, session: 'new', type: 'rate_limit', payload });
  await until(() => store.state.sessions[0]?.usage !== undefined);
  expect(store.state.sessions.map((s) => [s.account, s.usage])).toEqual([
    [alice, [window]],
    [alice, [window]],
  ]);
  store.stop();
});
