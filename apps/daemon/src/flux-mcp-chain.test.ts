import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { ControlRequest, ControlSocket } from './create-control-socket.ts';
import { createControlSocket } from './create-control-socket.ts';

// The real flux-mcp binary started with --chain (ADR 0042 §§ 3, 6, 8), against a real control
// socket, so every forwarded request also passes the socket's guard.

const binary = fileURLToPath(new URL('./flux-mcp.ts', import.meta.url));
let socketPath: string;
let control: ControlSocket;
let requests: ControlRequest[];

beforeEach(async () => {
  socketPath = join(await mkdtemp(join(tmpdir(), 'flux-chain-mcp-')), 'control.sock');
  requests = [];
  control = createControlSocket({
    path: socketPath,
    handle: (request) => {
      requests.push(request);
      return Promise.resolve({ seq: 3, session: 'new1', digest: 'brief', results: [] });
    },
  });
  await control.listen();
});

afterEach(async () => {
  await control.close();
});

// One JSON-RPC call to a fresh server started with `args`; resolves with its `result`.
const call = (args: string[], method: string, params: unknown = {}): Promise<unknown> => {
  const child = spawn(process.execPath, [binary, ...args], {
    env: { ...process.env, FLUX_CONTROL_SOCKET: socketPath, FLUX_SESSION: 'fm' },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  return new Promise((resolve) => {
    createInterface({ input: child.stdout }).on('line', (line) => {
      const reply: Record<string, unknown> = JSON.parse(line);
      child.stdin.end();
      child.kill();
      resolve(reply['result']);
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })}\n`);
  });
};

interface Tool {
  name: string;
  inputSchema: { properties: Record<string, unknown> };
}

const listed = async (args: string[]): Promise<Tool[]> =>
  ((await call(args, 'tools/list')) as { tools: Tool[] }).tools;

const paramsOf = (tools: Tool[], name: string): string[] =>
  Object.keys(tools.find((t) => t.name === name)?.inputSchema.properties ?? {});

// One tool call to a chain manager's server.
const tool = (name: string, input: Record<string, unknown>): Promise<unknown> =>
  call(['--manager', '--chain'], 'tools/call', { name, arguments: input });

test('the floor drops flux_ask for a chain manager and keeps the rest', async () => {
  const names = (await listed(['--chain'])).map((t) => t.name);
  expect(names).not.toContain('flux_ask');
  expect(names).toContain('flux_notify');
  expect((await listed([])).map((t) => t.name)).toContain('flux_ask');
});

test('--no-ask (the ask-tool switch off) drops flux_ask from the floor and keeps the rest', async () => {
  const names = (await listed(['--no-ask'])).map((t) => t.name);
  expect(names).not.toContain('flux_ask');
  expect(names).toContain('flux_notify');
});

// The `report: each | batch` modes are gone (ADR 0063 § 5.1): no manager tool takes them.
test('a chain manager’s read takes brief and no tool takes report; a plain manager’s are unchanged', async () => {
  const chain = await listed(['--manager', '--chain']);
  expect(paramsOf(chain, 'flux_open')).not.toContain('report');
  expect(paramsOf(chain, 'flux_session_send')).toEqual(['target', 'text']);
  expect(paramsOf(chain, 'flux_session_broadcast')).not.toContain('report');
  expect(paramsOf(chain, 'flux_session_read')).toContain('brief');
  const plain = await listed(['--manager']);
  expect(paramsOf(plain, 'flux_session_send')).toEqual(['target', 'text']);
  expect(paramsOf(plain, 'flux_session_read')).toEqual(['target', 'limit']);
});

test('brief is forwarded to the box; an old report argument is not', async () => {
  await tool('flux_session_send', {
    target: 'c1',
    text: 'go',
    report: 'batch',
  });
  await tool('flux_open', {
    repo: '/r',
    branch: 'b',
    harness: 'claude',
    report: 'batch',
  });
  await tool('flux_session_read', { target: 'c1', brief: true });
  await tool('flux_session_broadcast', { text: 'go', targets: ['c1'], report: 'each' });
  expect(requests).toEqual([
    { type: 'session.send', session: 'fm', target: 'c1', text: 'go' },
    {
      type: 'session.open',
      session: 'fm',
      repo: '/r',
      branch: 'b',
      harness: 'claude',
    },
    { type: 'session.read', session: 'fm', target: 'c1', brief: true },
    { type: 'session.broadcast', session: 'fm', text: 'go', targets: ['c1'] },
  ]);
});

test('a bad report value is dropped the same way on open and on send', async () => {
  await tool('flux_session_send', { target: 'c1', text: 'go', report: 'sometimes' });
  await tool('flux_open', {
    repo: '/r',
    branch: 'b',
    harness: 'claude',
    report: 'sometimes',
  });
  expect(requests).toEqual([
    { type: 'session.send', session: 'fm', target: 'c1', text: 'go' },
    { type: 'session.open', session: 'fm', repo: '/r', branch: 'b', harness: 'claude' },
  ]);
});
