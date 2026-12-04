import { expect, test } from 'vitest';

import { createEventLog } from './create-event-log.ts';
import { createSessionStore } from './create-session-store.ts';
import { createSettingsStore } from './create-settings-store.ts';
import type { HandlerContext } from './handler-context.ts';
import { openDatabase } from './open-database.ts';
import { sessionCreateOps } from './session-create-ops.ts';

// ADR 0042 § 1: a session is `chain` when its Agent is in `chainAgents` and the chain gate is on,
// resolved at create and persisted; a `chain` session on a harness other than Claude is refused.

const context = (chainGate: boolean) => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const settings = createSettingsStore({ db, reposDir: '/r' });
  settings.setAgents([{ name: 'marshal', manager: true }, { name: 'worker' }]);
  // Written straight to the store, as a box that had the gate on would have left it.
  settings.setChainAgents(['marshal']);
  const worktrees: string[] = [];
  const ctx = {
    chainGate,
    agents: ['claude', 'pi'],
    worktreesDir: '/w',
    git: {
      branches: () => Promise.resolve([]),
      revParse: () => Promise.resolve('abc123'),
      addWorktree: (_repo: string, worktree: string) => {
        worktrees.push(worktree);
        return Promise.resolve();
      },
    },
    sessions,
    settings,
    log,
  } as unknown as HandlerContext;
  return { ctx, sessions, worktrees };
};

const params = { repo: 'app', branch: 'feat', harness: 'claude' as const };

test('with the gate on a chain Agent makes a persisted chain session; others are not', async () => {
  const { ctx, sessions } = context(true);
  const chain = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' });
  const plain = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'worker' });
  expect(chain.chain).toBe(true);
  expect(sessions.get(chain.session)).toMatchObject({ manager: true, chain: true });
  expect(plain).not.toHaveProperty('chain');
});

test('with the gate on a chain session on another harness is refused before a worktree', () => {
  const { ctx, worktrees } = context(true);
  // Thrown while resolving, as an unknown Agent name is, before the create starts.
  expect(() =>
    sessionCreateOps.fromParams(ctx, { ...params, harness: 'pi', agent: 'marshal' }),
  ).toThrow(expect.objectContaining({ code: 'bad_params' }));
  expect(worktrees).toEqual([]);
});

test('with the gate off a listed Agent opens an ordinary session, on any harness', async () => {
  const { ctx, sessions } = context(false);
  const summary = await sessionCreateOps.fromParams(ctx, { ...params, agent: 'marshal' });
  expect(summary).not.toHaveProperty('chain');
  expect(sessions.get(summary.session)).not.toHaveProperty('chain');
  const pi = await sessionCreateOps.fromParams(ctx, { ...params, harness: 'pi', agent: 'marshal' });
  expect(pi).not.toHaveProperty('chain');
});
