import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { ControlRequest, ControlSocket } from './create-control-socket.ts';
import { createControlSocket } from './create-control-socket.ts';

// The real flux-mcp binary started with --chain (ADR 0042 § 3), against a real control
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

test('the floor drops flux_ask for a chain manager and keeps the rest', async () => {
  const names = (await listed(['--chain'])).map((t) => t.name);
  expect(names).not.toContain('flux_ask');
  expect(names).toContain('flux_notify');
  expect((await listed([])).map((t) => t.name)).toContain('flux_ask');
});
