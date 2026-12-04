import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';

import { tempWorktree } from '../test/temp-worktree.ts';
import { createEventLog } from './create-event-log.ts';
import { createGitService } from './create-git-service.ts';
import { createSessionStore } from './create-session-store.ts';
import { createSupervisorPool } from './create-supervisor-pool.ts';
import { openDatabase } from './open-database.ts';

// A spawn reads the session's place in the tree (ADR 0042): `fm` is a `chain` manager, `cap` a
// captain under it. The fake agent records its argv, so the appended prompt is seen as Claude gets it.

const fake = join(import.meta.dirname, '../test/fake-claude.ts');
const fixture = join(import.meta.dirname, '../test/fixtures/claude/session-two-turns.jsonl');

afterEach(() => {
  delete process.env['FLUX_FAKE_ARGS_FILE'];
  delete process.env['FLUX_FAKE_FIXTURE'];
});

const spawned = async (session: string) => {
  const worktree = await tempWorktree();
  const argsFile = `${worktree}-args.json`;
  process.env['FLUX_FAKE_ARGS_FILE'] = argsFile;
  process.env['FLUX_FAKE_FIXTURE'] = fixture;
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const row = { title: 't', repo: worktree, worktree, branch: 'b', base: 'HEAD' } as const;
  sessions.create({ ...row, session: 'fm', harness: 'claude', manager: true, chain: true });
  sessions.create({ ...row, session: 'cap', harness: 'claude', parent: 'fm', role: 'ROLE' });
  const configs: string[] = [];
  const pool = createSupervisorPool({
    log,
    sessions,
    git: createGitService(),
    claudeCommand: fake,
    claudeDir: `${worktree}-claude`,
    mcpConfig: (id, manager, chain) => {
      configs.push(`${id} manager=${String(manager)} chain=${String(chain)}`);
      return `${worktree}-mcp.json`;
    },
    emit: () => {},
    emitEphemeral: () => {},
  });
  await pool.get(sessions.get(session)).send('go');
  const args = await vi.waitFor(
    async () => JSON.parse(await readFile(argsFile, 'utf8')) as string[],
  );
  await pool.closeAll();
  return { prompt: args[args.indexOf('--append-system-prompt') + 1] ?? '', configs };
};

test('a captain spawns with the chain lines before its role, and keeps flux_ask', async () => {
  const { prompt, configs } = await spawned('cap');
  expect(prompt).toMatch(/call flux_ask[^]*You report to manager session fm\.[^]*\n\nROLE$/u);
  expect(configs).toEqual(['cap manager=false chain=false']);
});

test('a chain manager spawns with its servers told it is chain', async () => {
  const { prompt, configs } = await spawned('fm');
  expect(prompt).toContain('You are the field marshal');
  expect(configs).toEqual(['fm manager=true chain=true']);
});
