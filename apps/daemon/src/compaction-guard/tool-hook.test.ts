import { spawn } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { agentHookSettings } from '../agent-hook-settings.ts';
import type { ControlRequest, ControlSocket } from '../create-control-socket.ts';
import { createControlSocket } from '../create-control-socket.ts';
import { createSessionStore } from '../create-session-store.ts';
import { openDatabase } from '../open-database.ts';

// The compaction guard's PreToolUse hook end to end (ADR 0063 § 6.5): the `--settings` every
// Claude spawn gets, its command run through the shell as Claude runs it (the real flux-mcp
// entry), against a real control socket in a directory with a space in its name. The hook input
// is as captured in fixtures/claude/pre-tool-hook.hook-input.jsonl: a Bash call, then a Write.

let socketPath: string;
let control: ControlSocket | null;
let requests: ControlRequest[];
let answer: () => Promise<unknown>;

beforeEach(async () => {
  socketPath = join(await mkdtemp(join(tmpdir(), 'flux hook ')), 'control.sock');
  requests = [];
  answer = () => Promise.resolve({});
  control = createControlSocket({
    path: socketPath,
    handle: (request) => {
      requests.push(request);
      return answer();
    },
  });
  await control.listen();
});

afterEach(async () => {
  await control?.close();
});

const store = () => {
  const sessions = createSessionStore({ db: openDatabase(':memory:'), lastSeq: () => 0 });
  const row = { title: 't', repo: '/r', worktree: '/w', branch: 'b', base: 'HEAD' } as const;
  sessions.create({ ...row, session: 'solo', harness: 'claude' });
  sessions.create({ ...row, session: 'pi', harness: 'pi' });
  return sessions;
};

interface Settings {
  hooks: { PreToolUse: [{ matcher?: string; hooks: [{ type: string; command: string }] }] };
}

const settingsOf = (session: string): Settings =>
  JSON.parse(String(agentHookSettings(socketPath, true)(store(), session))) as Settings;

const fixture = async (name = 'pre-tool-hook'): Promise<string[]> =>
  (
    await readFile(
      new URL(`../../test/fixtures/claude/${name}.hook-input.jsonl`, import.meta.url),
      'utf8',
    )
  )
    .split('\n')
    .filter((line) => line !== '');

// Runs the hook once; resolves with its exit code and its stdout.
const run = (input: string): Promise<{ code: number | null; out: string }> => {
  const command = settingsOf('solo').hooks.PreToolUse[0].hooks[0].command;
  const child = spawn('sh', ['-c', command], { stdio: ['pipe', 'pipe', 'inherit'] });
  let out = '';
  child.stdout.on('data', (chunk: Buffer) => {
    out += chunk.toString();
  });
  child.stdin.end(input);
  return new Promise((resolve) => {
    child.on('exit', (code) => {
      resolve({ code, out });
    });
  });
};

test('every Claude session has the hook before every tool; another harness has no settings', () => {
  const [group] = settingsOf('solo').hooks.PreToolUse;
  expect(group.matcher).toBeUndefined();
  expect(group.hooks[0].command).toContain("'--tool-hook' '--session' 'solo' '--socket'");
  expect(agentHookSettings(socketPath, true)(store(), 'pi')).toBeUndefined();
});

test("a denial from the daemon is Claude's PreToolUse denial; the hook sends the tool", async () => {
  answer = () => Promise.resolve({ deny: 'compaction due: report and end your turn' });
  const [bash = ''] = await fixture();
  const result = await run(bash);
  expect(result.code).toBe(0);
  expect(JSON.parse(result.out)).toEqual({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: 'compaction due: report and end your turn',
    },
  });
  expect(requests).toEqual([{ type: 'tool.check', session: 'solo', tool: 'Bash' }]);
});

test('a write sends its file_path, and an allow prints nothing', async () => {
  const [, write = ''] = await fixture();
  const result = await run(write);
  expect([result.code, result.out]).toEqual([0, '']);
  expect(requests).toEqual([
    {
      type: 'tool.check',
      session: 'solo',
      tool: 'Write',
      path: expect.stringMatching(/\/\.flux\/state\.md$/u) as unknown as string,
    },
  ]);
});

test("a subagent's call is sent as one; the main thread's is not", async () => {
  const [main = '', sub = ''] = await fixture('subagent-tool-hook');
  await run(main);
  await run(sub);
  expect(requests).toEqual([
    { type: 'tool.check', session: 'solo', tool: 'Agent' },
    { type: 'tool.check', session: 'solo', tool: 'Bash', subagent: true },
  ]);
});

test('it fails open on an unreachable daemon, and on unreadable input', async () => {
  await control?.close();
  control = null;
  const [bash = ''] = await fixture();
  expect(await run(bash)).toEqual({ code: 0, out: '' });
  expect(await run('not json')).toEqual({ code: 0, out: '' });
});
