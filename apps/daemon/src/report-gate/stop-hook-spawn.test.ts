import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';

import { tempWorktree } from '../../test/temp-worktree.ts';
import { createEventLog } from '../create-event-log.ts';
import { createGitService } from '../create-git-service.ts';
import { createSessionStore } from '../create-session-store.ts';
import { createSupervisorPool } from '../create-supervisor-pool.ts';
import { openDatabase } from '../open-database.ts';
import { stopHookSettings } from './stop-hook-settings.ts';

// The report gate is installed at spawn (ADR 0042 § 19): through the real pool, a captain under a
// `chain` manager starts with the Stop hook in `--settings`, a flat session and every session with
// the chain gate off start exactly as before. The fake agent records its argv.

const fakeClaude = join(import.meta.dirname, '../../test/fake-claude.ts');
const fixture = join(import.meta.dirname, '../../test/fixtures/claude/session-two-turns.jsonl');

afterEach(() => {
  delete process.env['FLUX_FAKE_ARGS_FILE'];
  delete process.env['FLUX_FAKE_FIXTURE'];
});

// The argv `session` starts with, the chain gate given as `gate`.
const argv = async (session: string, gate?: boolean): Promise<string[]> => {
  const worktree = await tempWorktree();
  const argsFile = `${worktree}-args.json`;
  process.env['FLUX_FAKE_ARGS_FILE'] = argsFile;
  process.env['FLUX_FAKE_FIXTURE'] = fixture;
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const row = { title: 't', repo: worktree, worktree, branch: 'b', base: 'HEAD' } as const;
  sessions.create({ ...row, session: 'fm', harness: 'claude', manager: true, chain: true });
  sessions.create({ ...row, session: 'cap', harness: 'claude', parent: 'fm' });
  sessions.create({ ...row, session: 'solo', harness: 'claude' });
  const pool = createSupervisorPool({
    log,
    sessions,
    git: createGitService(),
    claudeCommand: fakeClaude,
    claudeDir: `${worktree}-claude`,
    stopHook: stopHookSettings(`${worktree}-control.sock`, gate),
    emit: () => {},
    emitEphemeral: () => {},
    closeGraceMs: 200,
  });
  await pool.get(sessions.get(session)).send('go');
  const args = await vi.waitFor(
    async () => JSON.parse(await readFile(argsFile, 'utf8')) as string[],
  );
  await pool.closeAll();
  return args;
};

test('a captain under a chain manager spawns with the Stop hook in --settings', async () => {
  const args = await argv('cap', true);
  expect(args[args.indexOf('--settings') + 1]).toContain("'--stop-hook' '--session' 'cap'");
});

test('a flat session spawns without --settings', async () => {
  expect(await argv('solo', true)).not.toContain('--settings');
});

test('with the chain gate off, even a chain manager spawns without --settings', async () => {
  expect(await argv('fm', false)).not.toContain('--settings');
});

test('with the chain gate unset it is on: a chain manager spawns with --settings', async () => {
  expect(await argv('fm')).toContain('--settings');
});
