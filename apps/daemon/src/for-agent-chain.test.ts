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

// The operator-reply line (flux-prompt.ts), as a session with no live parent gets it.
const operatorReply =
  'Your reply is your status, whether or not the operator is watching: say in it when the task ' +
  'is complete or you cannot proceed. No tool call is needed to end a turn.';

// The role card a top-level session that opens nothing gets (chain-floor/role-card.ts); the pool
// here names no manual, so the card has no manual line.
const soloCard = [
  'Your role: a top-level session: the operator manages you directly. You open nothing.',
  'Your tools: flux_pr, flux_choices, flux_push.',
  'You have no report tool: your reply is your status to the operator, and flux_push rings ' +
    'their phone when they are needed now.',
].join('\n');

// A spawn reads the session's place in the tree (ADR 0042): `fm` and `fm2` are `chain` managers,
// `cap` a captain under `fm`, `solo` outside the tree. The fake agents record their argv, so the
// appended prompt is seen as the agent gets it; opencode's is what its config is written with.

const fakeClaude = join(import.meta.dirname, '../test/fake-claude.ts');
const fakePi = join(import.meta.dirname, '../test/fake-pi.ts');
const claudeFixture = join(import.meta.dirname, '../test/fixtures/claude/session-two-turns.jsonl');

afterEach(() => {
  delete process.env['FLUX_FAKE_ARGS_FILE'];
  delete process.env['FLUX_FAKE_FIXTURE'];
});

const setup = async (
  solo: 'claude' | 'pi' | 'opencode' = 'claude',
  gate: { chainGate?: boolean } = {},
) => {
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
    mcpConfig: (id, manager, managed) => {
      configs.push(`${id} manager=${String(manager)} managed=${String(managed)}`);
      return `${worktree}-mcp.json`;
    },
    emit: () => {},
    emitEphemeral: () => {},
    closeGraceMs: 200,
    ...gate,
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

test('a captain spawns with the chain lines before its role, and lists flux_report', async () => {
  const { sessions, pool, configs, prompt } = await setup();
  await pool.get(sessions.get('cap')).send('go');
  const text = await prompt();
  expect(text).toMatch(/flux_report[^]*You report to manager session fm\.[^]*\n\nROLE$/u);
  expect(text).not.toContain(operatorReply);
  expect(text).not.toMatch(/flux_ask|flux_notify/u);
  expect(configs).toEqual(['cap manager=false managed=true']);
  await pool.closeAll();
});

test('a chain manager spawns with its manager server and the reply-is-status prompt', async () => {
  const { sessions, pool, configs, prompt } = await setup();
  await pool.get(sessions.get('fm')).send('go');
  const text = await prompt();
  expect(text).toContain('You are the field marshal');
  expect(text).toContain('do not guess: ask in your reply');
  expect(text).not.toMatch(/flux_ask|flux_notify/u);
  expect(configs).toEqual(['fm manager=true managed=false']);
  await pool.closeAll();
});

test("the pool's chain gate reaches the role card: closed, the Director gets a plain manager's", async () => {
  const open = await setup();
  await open.pool.get(open.sessions.get('fm')).send('go');
  expect(await open.prompt()).toContain('\n\nYour role: Director,');
  await open.pool.closeAll();
  const closed = await setup('claude', { chainGate: false });
  await closed.pool.get(closed.sessions.get('fm')).send('go');
  expect(await closed.prompt()).toContain('\n\nYour role: a manager outside the tiers.');
  await closed.pool.closeAll();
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
// ADR 0063 § 10.2: its role card comes first.
test('a pi session outside the tree gets its card, the operator-reply line, then its role', async () => {
  const { sessions, pool, prompt } = await setup('pi');
  await pool.get(sessions.get('solo')).send('go');
  expect(await prompt()).toMatch(/\n\nROLE$/u);
  expect(await prompt()).toContain(`as well.\n\n${soloCard}\n\n${operatorReply}\n\nROLE`);
  await pool.closeAll();
});

test('an opencode session outside the tree writes its config with the line before its role', async () => {
  const { sessions, pool, configs } = await setup('opencode');
  await pool
    .get(sessions.get('solo'))
    .send('go')
    .catch(() => {});
  expect(configs).toEqual([`solo role=${soloCard}\n\n${operatorReply}\n\nROLE`]);
  await pool.closeAll();
});
