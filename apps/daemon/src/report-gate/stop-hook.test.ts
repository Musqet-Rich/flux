import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { ControlRequest, ControlSocket } from '../create-control-socket.ts';
import { createControlSocket } from '../create-control-socket.ts';
import { createSessionStore } from '../create-session-store.ts';
import { openDatabase } from '../open-database.ts';
import { agentHookSettings } from '../agent-hook-settings.ts';

// The report gate's Stop hook end to end (ADR 0063 § 4.1): the `--settings` a gated spawn gets,
// its command run through the shell as Claude runs it (the real flux-mcp entry), against a real
// control socket in a directory with a space in its name. The hook input is shaped as captured in
// fixtures/claude/stop-hook.hook-input.jsonl.

let socketPath: string;
let control: ControlSocket | null;
let requests: ControlRequest[];
let answer: () => Promise<unknown>;

const listen = async (): Promise<void> => {
  control = createControlSocket({
    path: socketPath,
    handle: (request) => {
      requests.push(request);
      return answer();
    },
  });
  await control.listen();
};

beforeEach(async () => {
  socketPath = join(await mkdtemp(join(tmpdir(), 'flux hook ')), 'control.sock');
  requests = [];
  answer = () => Promise.resolve({});
  await listen();
});

afterEach(async () => {
  await control?.close();
});

const store = () => {
  const sessions = createSessionStore({ db: openDatabase(':memory:'), lastSeq: () => 0 });
  const row = { title: 't', repo: '/r', worktree: '/w', branch: 'b', base: 'HEAD' } as const;
  const manager = { harness: 'claude', manager: true, chain: true } as const;
  sessions.create({ ...row, ...manager, session: 'dir' });
  sessions.create({ ...row, ...manager, session: 'lead', parent: 'dir' });
  sessions.create({ ...row, session: 'cap', harness: 'claude', parent: 'lead' });
  sessions.create({ ...row, session: 'solo', harness: 'claude' });
  return sessions;
};

interface Settings {
  hooks: { Stop?: [{ hooks: [{ type: string; command: string }] }] };
}

const stopOf = (settings: string | undefined) =>
  (JSON.parse(String(settings)) as Settings).hooks.Stop;

const commandOf = (settings: string | undefined): string => {
  return String(stopOf(settings)?.[0].hooks[0].command);
};

const hookInput = (over: Record<string, unknown> = {}): string =>
  JSON.stringify({
    hook_event_name: 'Stop',
    stop_hook_active: false,
    last_assistant_message: 'ok',
    background_tasks: [],
    ...over,
  });

// Runs the hook once; resolves with its exit code and its stdout.
const run = (input: string): Promise<{ code: number | null; out: string }> => {
  const command = commandOf(agentHookSettings(socketPath, true)(store(), 'cap'));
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

test('the gate covers managed sessions only, and only with the chain gate on (the default)', () => {
  const sessions = store();
  const settings = agentHookSettings(socketPath, true);
  expect(commandOf(settings(sessions, 'lead'))).toContain(
    "'--stop-hook' '--session' 'lead' '--socket'",
  );
  expect(commandOf(agentHookSettings(socketPath)(sessions, 'cap'))).toContain("'--session' 'cap'");
  expect(stopOf(settings(sessions, 'dir'))).toBeUndefined();
  expect(stopOf(settings(sessions, 'solo'))).toBeUndefined();
  expect(stopOf(agentHookSettings(socketPath, false)(sessions, 'lead'))).toBeUndefined();
});

test("a block from the daemon is Claude's block decision; the hook sends only the session", async () => {
  answer = () => Promise.resolve({ block: 'Report first.' });
  const result = await run(hookInput({ background_tasks: [{ id: 't1' }] }));
  expect(result.code).toBe(0);
  expect(JSON.parse(result.out)).toEqual({ decision: 'block', reason: 'Report first.' });
  expect(requests).toEqual([{ type: 'stop.check', session: 'cap' }]);
});

test('a pass prints nothing', async () => {
  const result = await run(hookInput());
  expect([result.code, result.out]).toEqual([0, '']);
  expect(requests).toHaveLength(1);
});

test('a second stop passes without asking the daemon', async () => {
  answer = () => Promise.resolve({ block: 'Report first.' });
  const result = await run(hookInput({ stop_hook_active: true }));
  expect([result.code, result.out, requests]).toEqual([0, '', []]);
});

test('it fails open on an unreachable daemon', async () => {
  await control?.close();
  control = null;
  const result = await run(hookInput());
  expect([result.code, result.out]).toEqual([0, '']);
});

test('it fails open on a daemon slower than 2 seconds', async () => {
  answer = () => new Promise(() => {});
  const result = await run(hookInput());
  expect(requests).toHaveLength(1);
  expect([result.code, result.out]).toEqual([0, '']);
}, 10_000);

test('it fails open on unreadable input', async () => {
  const result = await run('not json');
  expect([result.code, result.out, requests]).toEqual([0, '', []]);
});
