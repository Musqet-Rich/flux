import { chmod, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';

import { tempWorktree } from '../test/temp-worktree.ts';
import { createEventLog } from './create-event-log.ts';
import { fluxPrompt } from './flux-prompt.ts';
import { createGitService } from './create-git-service.ts';
import { createSessionStore } from './create-session-store.ts';
import { createSupervisorPool } from './create-supervisor-pool.ts';
import { openDatabase } from './open-database.ts';

// The ask-tool switch at spawn: each harness is told whether its agent gets flux_ask, read from
// the switch at that spawn. Claude's and opencode's Flux server configs are recorded; pi is a
// one-line script that records the FLUX_ASK_TOOL its extension would read, then exits.

const fakeClaude = join(import.meta.dirname, '../test/fake-claude.ts');
const claudeFixture = join(import.meta.dirname, '../test/fixtures/claude/session-two-turns.jsonl');

afterEach(() => {
  delete process.env['FLUX_FAKE_FIXTURE'];
  delete process.env['FLUX_FAKE_ARGS_FILE'];
  vi.unstubAllEnvs();
});

// pi is a script that records its argv and the FLUX_ASK_TOOL its extension would read, then exits;
// the fake Claude records its argv.
const recorders = async (worktree: string) => {
  const files = {
    fakePi: `${worktree}-pi.sh`,
    envFile: `${worktree}-pi-env`,
    piArgs: `${worktree}-pi-args`,
    claudeArgs: `${worktree}-claude-args.json`,
  };
  await writeFile(
    files.fakePi,
    `#!/bin/sh\nprintf '%s' "$*" > '${files.piArgs}'\nprintf '%s' "$FLUX_ASK_TOOL" > '${files.envFile}'\n`,
  );
  await chmod(files.fakePi, 0o755);
  process.env['FLUX_FAKE_ARGS_FILE'] = files.claudeArgs;
  return files;
};

// What each agent was started with: Claude's argv and pi's, joined.
const argvOf = (claudeArgs: string, piArgs: string): Promise<string[]> =>
  vi.waitFor(
    async () => [
      (JSON.parse(await readFile(claudeArgs, 'utf8')) as string[]).join(' '),
      await readFile(piArgs, 'utf8'),
    ],
    { timeout: 10_000 },
  );

const setup = async (on: boolean) => {
  const state = { on };
  const worktree = await tempWorktree();
  process.env['FLUX_FAKE_FIXTURE'] = claudeFixture;
  const { fakePi, envFile, piArgs, claudeArgs } = await recorders(worktree);
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const row = { title: 't', repo: worktree, worktree, branch: 'b', base: 'HEAD' } as const;
  sessions.create({ ...row, session: 'c', harness: 'claude' });
  sessions.create({ ...row, session: 'p', harness: 'pi' });
  sessions.create({ ...row, session: 'o', harness: 'opencode' });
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
      config: (id, _role, ask) => {
        configs.push(`${id} ask=${String(ask)}`);
        return `${worktree}-opencode.json`;
      },
    },
    mcpConfig: (id, _manager, _chain, ask) => {
      configs.push(`${id} ask=${String(ask)}`);
      return `${worktree}-mcp.json`;
    },
    askToolOn: () => state.on,
    emit: () => {},
    emitEphemeral: () => {},
    closeGraceMs: 200,
  });
  const send = async (session: string): Promise<void> => {
    await pool
      .get(sessions.get(session))
      .send('go')
      .catch(() => {});
  };
  // The script starts behind the claude and opencode spawns, so it gets longer than the default.
  const piEnv = (): Promise<string> =>
    vi.waitFor(async () => readFile(envFile, 'utf8'), { timeout: 10_000 });
  return { pool, configs, send, piEnv, state, started: () => argvOf(claudeArgs, piArgs) };
};

test('with the switch off every harness spawns without flux_ask, and the handler is told', async () => {
  const { pool, configs, send, piEnv, started } = await setup(false);
  await send('c');
  await send('o');
  await send('p');
  expect(configs).toEqual(['c ask=false', 'o ask=false']);
  expect(await piEnv()).toBe('off');
  expect(['c', 'o', 'p'].map((s) => pool.askWithheld(s))).toEqual([true, true, true]);
  // Each prompt agrees with its tools: the off decision line, no flux_ask (opencode's is written
  // by create-opencode-config.ts, tested there).
  for (const argv of await started()) {
    expect(argv).toContain(fluxPrompt.decisions.off);
    expect(argv).not.toContain('flux_ask');
  }
  await pool.closeAll();
});

test('with the switch on every harness spawns as before', async () => {
  const { pool, configs, send, piEnv } = await setup(true);
  await send('c');
  await send('o');
  await send('p');
  expect(configs).toEqual(['c ask=true', 'o ask=true']);
  expect(await piEnv()).toBe('');
  expect(pool.askWithheld('c')).toBe(false);
  await pool.closeAll();
});

test('an off inherited from the daemon environment never reaches pi while the switch is on', async () => {
  // Stubbed, so the afterEach restores whatever the shell had.
  vi.stubEnv('FLUX_ASK_TOOL', 'off');
  const { pool, send, piEnv } = await setup(true);
  await send('p');
  expect(await piEnv()).toBe('');
  await pool.closeAll();
});

test('a respawn after the switch goes off is withheld; closing the session forgets it', async () => {
  const { pool, configs, send, state } = await setup(true);
  await send('c');
  expect(pool.askWithheld('c')).toBe(false);
  await pool.close('c');
  state.on = false;
  await send('c');
  expect(configs).toEqual(['c ask=true', 'c ask=false']);
  expect(pool.askWithheld('c')).toBe(true);
  await pool.close('c');
  expect(pool.askWithheld('c')).toBe(false);
  await pool.closeAll();
});

test('a fresh spawn made while the old agent is still closing keeps its record', async () => {
  const { pool, configs, send, state } = await setup(true);
  await send('c');
  const closing = pool.close('c');
  state.on = false;
  await send('c');
  await closing;
  expect(configs).toEqual(['c ask=true', 'c ask=false']);
  expect(pool.askWithheld('c')).toBe(true);
  await pool.closeAll();
});
