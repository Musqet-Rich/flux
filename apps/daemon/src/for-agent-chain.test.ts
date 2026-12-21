import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';

import { piFixture } from '../test/pi-harness.ts';
import { tempWorktree } from '../test/temp-worktree.ts';
import { createEventLog } from './create-event-log.ts';
import { createGitService } from './create-git-service.ts';
import { createSessionStore } from './create-session-store.ts';
import { createSupervisorPool } from './create-supervisor-pool.ts';
import { openDatabase } from './open-database.ts';

// A spawn reads the session's place in the tree (ADR 0042): `fm` and `fm2` are `chain` managers,
// `cap` a captain under `fm`, `solo` outside the tree. The fake agents record their argv, so the
// appended prompt is seen as the agent gets it; opencode's is what its config is written with.

// The operator-reply line (flux-prompt.ts), as a session with no live parent gets it.
const operatorReply =
  "When you are answering the operator's own message, your reply is the status: you need no " +
  'flux_notify, and a question in it reaches the operator. Use flux_notify on the turns nobody ' +
  'is watching.';

const fakeClaude = join(import.meta.dirname, '../test/fake-claude.ts');
const fakePi = join(import.meta.dirname, '../test/fake-pi.ts');
const claudeFixture = join(import.meta.dirname, '../test/fixtures/claude/session-two-turns.jsonl');

afterEach(() => {
  delete process.env['FLUX_FAKE_ARGS_FILE'];
  delete process.env['FLUX_FAKE_FIXTURE'];
});

const setup = async (solo: 'claude' | 'pi' | 'opencode' = 'claude') => {
  const worktree = await tempWorktree();
  const argsFile = `${worktree}-args.json`;
  process.env['FLUX_FAKE_ARGS_FILE'] = argsFile;
  process.env['FLUX_FAKE_FIXTURE'] = solo === 'pi' ? piFixture('text-reply') : claudeFixture;
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const row = { title: 't', repo: worktree, worktree, branch: 'b', base: 'HEAD' } as const;
  sessions.create({ ...row, session: 'fm', harness: 'claude', manager: true, chain: true });
  sessions.create({ ...row, session: 'fm2', harness: 'claude', manager: true, chain: true });
  sessions.create({ ...row, session: 'cap', harness: 'claude', parent: 'fm', role: 'ROLE' });
  sessions.create({ ...row, session: 'solo', harness: solo, role: 'ROLE' });
  const configs: string[] = [];
  const pool = createSupervisorPool({
    log,
    sessions,
    git: createGitService(),
    claudeCommand: fakeClaude,
    claudeDir: `${worktree}-claude`,
    pi: { command: fakePi, sessionDir: `${worktree}-pi`, extension: '/ext/flux-pi-extension.ts' },
    opencode: {
      command: '/nonexistent/opencode',
      config: (id, role) => {
        configs.push(`${id} role=${String(role)}`);
        return `${worktree}-opencode.json`;
      },
    },
    mcpConfig: (id, manager, chain, ask) => {
      configs.push(`${id} manager=${String(manager)} chain=${String(chain)} ask=${String(ask)}`);
      return `${worktree}-mcp.json`;
    },
    emit: () => {},
    emitEphemeral: () => {},
    closeGraceMs: 200,
  });
  // The argv the agent was last started with, waiting for this start's write.
  const prompt = async (): Promise<string> => {
    const args = await vi.waitFor(
      async () => JSON.parse(await readFile(argsFile, 'utf8')) as string[],
    );
    return args[args.indexOf('--append-system-prompt') + 1] ?? '';
  };
  return { db, sessions, pool, configs, prompt, argsFile };
};

test('a captain spawns with the chain lines before its role, and keeps flux_ask', async () => {
  const { sessions, pool, configs, prompt } = await setup();
  await pool.get(sessions.get('cap')).send('go');
  expect(await prompt()).toMatch(
    /call flux_ask[^]*You report to manager session fm\.[^]*\n\nROLE$/u,
  );
  expect(await prompt()).not.toContain(operatorReply);
  expect(configs).toEqual(['cap manager=false chain=false ask=true']);
  await pool.closeAll();
});

test('a chain manager spawns with its servers told it is chain', async () => {
  const { sessions, pool, configs, prompt } = await setup();
  await pool.get(sessions.get('fm')).send('go');
  const text = await prompt();
  expect(text).toContain('You are the field marshal');
  // It never gets flux_ask, so its prompt has the off decision line (ADR 0050).
  expect(text).toContain('do not guess: raise it in your reply');
  expect(text).not.toContain('call flux_ask');
  expect(configs).toEqual(['fm manager=true chain=true ask=false']);
  await pool.closeAll();
});

test('a re-parented captain respawns with its new parent, from the same supervisor', async () => {
  const { db, sessions, pool, prompt, argsFile } = await setup();
  const supervisor = pool.get(sessions.get('cap'));
  await supervisor.send('go');
  expect(await prompt()).toContain('You report to manager session fm.');
  await supervisor.close();
  db.prepare('UPDATE sessions SET parent = ? WHERE session = ?').run('fm2', 'cap');
  process.env['FLUX_FAKE_ARGS_FILE'] = `${argsFile}.2`;
  // Parsed, as `prompt` does, so a file caught mid-write is read again rather than taken empty.
  const respawned = vi.waitFor(async () => {
    const args = JSON.parse(await readFile(`${argsFile}.2`, 'utf8')) as string[];
    return args.join('\n');
  });
  await supervisor.send('again');
  expect(await respawned).toContain('You report to manager session fm2.');
  await pool.closeAll();
});

// ADR 0049: a session with no live parent is told its reply to the operator is the status.
test('a pi session outside the tree gets the operator-reply line, then its role', async () => {
  const { sessions, pool, prompt } = await setup('pi');
  await pool.get(sessions.get('solo')).send('go');
  expect(await prompt()).toMatch(/\n\nROLE$/u);
  expect(await prompt()).toContain(`Otherwise, you decide.\n\n${operatorReply}\n\nROLE`);
  await pool.closeAll();
});

test('an opencode session outside the tree writes its config with the line before its role', async () => {
  const { sessions, pool, configs } = await setup('opencode');
  await pool
    .get(sessions.get('solo'))
    .send('go')
    .catch(() => {});
  expect(configs).toEqual([`solo role=${operatorReply}\n\nROLE`]);
  await pool.closeAll();
});
