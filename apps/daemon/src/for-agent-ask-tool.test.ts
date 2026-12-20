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
// the switch at that spawn, and whether it gets flux_report, read from the session's parent
// (ADR 0063 § 4). Claude's and opencode's Flux server configs are recorded; pi is a one-line
// script that records the FLUX_ASK_TOOL and FLUX_REPORT_TOOL its extension would read, then exits.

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
    reportFile: `${worktree}-pi-report`,
    piArgs: `${worktree}-pi-args`,
    claudeArgs: `${worktree}-claude-args.json`,
  };
  await writeFile(
    files.fakePi,
    `#!/bin/sh\nprintf '%s' "$*" > '${files.piArgs}'\nprintf '%s' "$FLUX_REPORT_TOOL" > '${files.reportFile}'\nprintf '%s' "$FLUX_ASK_TOOL" > '${files.envFile}'\n`,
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

// One session per harness; `parent` puts each under that manager, so each is managed (ADR 0063
// § 1.5) unless `archived` archives it.
const seeded = (worktree: string, parent?: string, archived = false) => {
  const db = openDatabase(':memory:');
  const log = createEventLog({ db });
  const sessions = createSessionStore({ db, lastSeq: log.lastSeq });
  const row = { title: 't', repo: worktree, worktree, branch: 'b', base: 'HEAD' } as const;
  const under = parent === undefined ? {} : { parent };
  if (parent !== undefined) {
    sessions.create({ ...row, session: parent, harness: 'claude', manager: true, chain: true });
    sessions.setArchived(parent, archived);
  }
  sessions.create({ ...row, ...under, session: 'c', harness: 'claude' });
  sessions.create({ ...row, ...under, session: 'p', harness: 'pi' });
  sessions.create({ ...row, ...under, session: 'o', harness: 'opencode' });
  return { log, sessions };
};

const setup = async (on: boolean, parent?: string, archived = false) => {
  const state = { on };
  const worktree = await tempWorktree();
  process.env['FLUX_FAKE_FIXTURE'] = claudeFixture;
  const { fakePi, envFile, reportFile, piArgs, claudeArgs } = await recorders(worktree);
  const { log, sessions } = seeded(worktree, parent, archived);
  const configs: string[] = [];
  const managed: string[] = [];
  const pool = createSupervisorPool({
    log,
    sessions,
    git: createGitService(),
    claudeCommand: fakeClaude,
    claudeDir: `${worktree}-claude`,
    pi: { command: fakePi, sessionDir: `${worktree}-pi`, extension: '/ext/flux-pi-extension.ts' },
    opencode: {
      command: '/nonexistent/opencode',
      config: (id, _role, ask, report) => {
        configs.push(`${id} ask=${String(ask)}`);
        managed.push(`${id} managed=${String(report)}`);
        return `${worktree}-opencode.json`;
      },
    },
    mcpConfig: (id, _manager, _chain, ask, report) => {
      configs.push(`${id} ask=${String(ask)}`);
      managed.push(`${id} managed=${String(report)}`);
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
  // Written before the ask file, so it is there once piEnv has answered.
  const piReport = (): Promise<string> => readFile(reportFile, 'utf8');
  const started = (): Promise<string[]> => argvOf(claudeArgs, piArgs);
  return { pool, configs, managed, send, piEnv, piReport, state, started };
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

// ADR 0063 § 4: flux_report is listed on every harness for a session with a manager, and only then.
// Each spawns all three agents, pi last behind the other two, so they get longer than the default.
test('a session with a parent gets flux_report on every harness', async () => {
  const { pool, managed, send, piEnv, piReport } = await setup(true, 'lead');
  await send('c');
  await send('o');
  await send('p');
  expect(managed).toEqual(['c managed=true', 'o managed=true']);
  await piEnv();
  expect(await piReport()).toBe('on');
  await pool.closeAll();
}, 20_000);

test('a top-level session gets none, whatever the daemon environment says', async () => {
  vi.stubEnv('FLUX_REPORT_TOOL', 'on');
  const { pool, managed, send, piEnv, piReport } = await setup(true);
  await send('c');
  await send('o');
  await send('p');
  expect(managed).toEqual(['c managed=false', 'o managed=false']);
  await piEnv();
  expect(await piReport()).toBe('');
  await pool.closeAll();
}, 20_000);

test('a session whose manager is archived is top-level and gets none', async () => {
  const { pool, managed, send, piEnv, piReport } = await setup(true, 'lead', true);
  await send('c');
  await send('p');
  expect(managed).toEqual(['c managed=false']);
  await piEnv();
  expect(await piReport()).toBe('');
  await pool.closeAll();
}, 20_000);
