import { readFile } from 'node:fs/promises';

import { afterEach, expect, test, vi } from 'vitest';

import { piFixture } from '../test/pi-harness.ts';
import { tempWorktree } from '../test/temp-worktree.ts';
import { createAccountUsage } from './account/create-account-usage.ts';
import { createEventLog } from './create-event-log.ts';
import { createGitService } from './create-git-service.ts';
import { createSessionStore } from './create-session-store.ts';
import { createSupervisorPool } from './create-supervisor-pool.ts';
import { openDatabase } from './open-database.ts';

// Each Claude spawn records the account its reader returns at that moment (a reading records it
// too, create-account-usage.test.ts); a pi spawn records none. The fake agents write their argv, which is
// how the test knows a spawn happened.

const fakeClaude = `${import.meta.dirname}/../test/fake-claude.ts`;
const fakePi = `${import.meta.dirname}/../test/fake-pi.ts`;
const claudeFixture = `${import.meta.dirname}/../test/fixtures/claude/session-two-turns.jsonl`;

afterEach(() => {
  delete process.env['FLUX_FAKE_ARGS_FILE'];
  delete process.env['FLUX_FAKE_FIXTURE'];
});

const alice = { kind: 'oauth', email: 'alice@example.com' };
const bob = { kind: 'oauth', email: 'bob@example.com', org: 'Example Org' };

const setup = async (harness: 'claude' | 'pi', fixture: string) => {
  const worktree = await tempWorktree();
  const argsFile = `${worktree}-args.json`;
  process.env['FLUX_FAKE_ARGS_FILE'] = argsFile;
  process.env['FLUX_FAKE_FIXTURE'] = fixture;
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  sessions.create({
    session: 's',
    title: 't',
    repo: worktree,
    worktree,
    branch: 'b',
    base: 'HEAD',
    harness,
  });
  const usage = createAccountUsage(db);
  const logins = [alice, bob];
  usage.connect({ read: () => logins.shift() ?? null, emitEphemeral: () => {} });
  const pool = createSupervisorPool({
    log,
    sessions,
    git: createGitService(),
    claudeCommand: fakeClaude,
    claudeDir: `${worktree}-claude`,
    pi: { command: fakePi, sessionDir: `${worktree}-pi`, extension: '/ext/flux-pi-extension.ts' },
    claudeAccount: usage.spawned,
    emit: () => {},
    emitEphemeral: () => {},
    closeGraceMs: 200,
  });
  const spawned = (): Promise<unknown> =>
    vi.waitFor(async () => JSON.parse(await readFile(argsFile, 'utf8')) as unknown);
  return { sessions, pool, spawned, logins };
};

test('a Claude spawn records the account, and the next spawn re-reads it', async () => {
  const { sessions, pool, spawned } = await setup('claude', claudeFixture);
  await pool.get(sessions.get('s')).send('go');
  await spawned();
  expect(sessions.get('s').account).toEqual(alice);
  await pool.close('s');
  await pool.get(sessions.get('s')).send('again');
  await vi.waitFor(() => {
    expect(sessions.get('s').account).toEqual(bob);
  });
  await pool.closeAll();
});

test('a pi spawn records no account', async () => {
  const { sessions, pool, spawned, logins } = await setup('pi', piFixture('text-reply'));
  await pool.get(sessions.get('s')).send('go');
  await spawned();
  expect(logins).toHaveLength(2);
  expect(sessions.get('s')).not.toHaveProperty('account');
  await pool.closeAll();
});
