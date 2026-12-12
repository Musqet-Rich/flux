import { afterEach, expect, test, vi } from 'vitest';

import { tempWorktree } from '../test/temp-worktree.ts';
import { createEventLog } from './create-event-log.ts';
import { createGitService } from './create-git-service.ts';
import { createSessionStore } from './create-session-store.ts';
import { createSupervisorPool } from './create-supervisor-pool.ts';
import { openDatabase } from './open-database.ts';

// The pool's agents log each stage of their end to the daemon's stderr (for-agent.ts): an
// interrupt as interrupting the agent, so it does not read as the session closing.

const fakeClaude = `${import.meta.dirname}/../test/fake-claude.ts`;
const claudeFixture = `${import.meta.dirname}/../test/fixtures/claude/session-two-turns.jsonl`;

afterEach(() => {
  delete process.env['FLUX_FAKE_FIXTURE'];
  vi.restoreAllMocks();
});

test('an interrupt logs as interrupting the agent, a close as closing it', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
  const worktree = await tempWorktree();
  process.env['FLUX_FAKE_FIXTURE'] = claudeFixture;
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const row = { title: 't', repo: worktree, worktree, branch: 'b', base: 'HEAD' } as const;
  sessions.create({ ...row, session: 's', harness: 'claude' });
  const pool = createSupervisorPool({
    log,
    sessions,
    git: createGitService(),
    claudeCommand: fakeClaude,
    claudeDir: `${worktree}-claude`,
    emit: () => {},
    emitEphemeral: () => {},
    closeGraceMs: 200,
  });
  const supervisor = pool.get(sessions.get('s'));
  await supervisor.send('go');
  await vi.waitFor(() => {
    expect(supervisor.state()).toBe('idle');
  });
  supervisor.interrupt();
  await vi.waitFor(() => {
    expect(supervisor.state()).toBe('ended');
  });
  // The fresh agent's turn ends before the close, so it leaves at the EOF stage.
  await supervisor.send('again');
  await vi.waitFor(() => {
    expect(supervisor.state()).toBe('idle');
  });
  await pool.closeAll();
  const lines = logged.mock.calls.map(([line]) => String(line));
  expect(lines).toContain('flux daemon: session s: interrupting agent, SIGTERM');
  expect(lines).toContain('flux daemon: session s: closing agent, stdin closed');
  expect(lines.filter((line) => line.includes('closing agent, SIGTERM'))).toEqual([]);
});
