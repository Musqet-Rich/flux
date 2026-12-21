import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';

import { tempWorktree } from '../../test/temp-worktree.ts';
import { createEventLog } from '../create-event-log.ts';
import { createGitService } from '../create-git-service.ts';
import { createSessionStore } from '../create-session-store.ts';
import { createSupervisorPool } from '../create-supervisor-pool.ts';
import { openDatabase } from '../open-database.ts';
import { agentHookSettings } from '../agent-hook-settings.ts';

// The report gate is installed at spawn (ADR 0063 § 4.1): through the real pool, a managed session
// starts with the Stop hook in `--settings`; a top-level session, the Director included, and every
// session with the chain gate off start with no Stop hook. The fake agent records its argv.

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
  sessions.create({
    ...row,
    session: 'lead',
    harness: 'claude',
    manager: true,
    chain: true,
    parent: 'fm',
  });
  sessions.create({ ...row, session: 'cap', harness: 'claude', parent: 'lead' });
  sessions.create({ ...row, session: 'solo', harness: 'claude' });
  const pool = createSupervisorPool({
    log,
    sessions,
    git: createGitService(),
    claudeCommand: fakeClaude,
    claudeDir: `${worktree}-claude`,
    hookSettings: agentHookSettings(`${worktree}-control.sock`, gate),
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

test('a Builder under a Lead spawns with the Stop hook in --settings', async () => {
  const args = await argv('cap', true);
  expect(args[args.indexOf('--settings') + 1]).toContain("'--stop-hook' '--session' 'cap'");
});

// Every Claude session has the compaction guard's hook (ADR 0063 § 6.5); only the Stop hook is
// the gate's.
const settingsOf = (args: string[]): string => args[args.indexOf('--settings') + 1] ?? '';

test('a top-level session, the Director included, spawns without the Stop hook', async () => {
  const solo = settingsOf(await argv('solo', true));
  expect(solo).toContain("'--tool-hook' '--session' 'solo'");
  expect(solo).not.toContain("'--stop-hook'");
  expect(settingsOf(await argv('fm', true))).not.toContain("'--stop-hook'");
});

test('with the chain gate off, even a Lead spawns without the Stop hook', async () => {
  expect(settingsOf(await argv('lead', false))).not.toContain("'--stop-hook'");
});

test('with the chain gate unset it is on: a Lead spawns with the Stop hook', async () => {
  expect(settingsOf(await argv('lead'))).toContain("'--stop-hook'");
});
