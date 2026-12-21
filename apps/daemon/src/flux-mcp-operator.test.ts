import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { ControlRequest, ControlSocket } from './create-control-socket.ts';
import { createControlSocket } from './create-control-socket.ts';

// flux_choices and flux_push (ADR 0063 § 3) on the real flux-mcp binary, against a real control
// socket, so a forwarded call also passes the socket's guard. Listed only without --managed.

const binary = fileURLToPath(new URL('./flux-mcp.ts', import.meta.url));
let socketPath: string;
let control: ControlSocket;
let requests: ControlRequest[];

beforeEach(async () => {
  socketPath = join(await mkdtemp(join(tmpdir(), 'flux-operator-mcp-')), 'control.sock');
  requests = [];
  control = createControlSocket({
    path: socketPath,
    handle: (request) => {
      requests.push(request);
      if (request.type !== 'push') return Promise.resolve({});
      return Promise.resolve({
        pushed: request.text !== 'still down',
        held: request.text === 'night',
      });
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
    env: { ...process.env, FLUX_CONTROL_SOCKET: socketPath, FLUX_SESSION: 'd' },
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

interface Result {
  content: { text: string }[];
  isError?: boolean;
}

const names = async (args: string[]): Promise<string[]> =>
  ((await call(args, 'tools/list')) as { tools: { name: string }[] }).tools.map((t) => t.name);

const use = (args: string[], name: string, input: Record<string, unknown>): Promise<Result> =>
  call(args, 'tools/call', { name, arguments: input }) as Promise<Result>;

test('only a top-level session lists flux_choices and flux_push, never with flux_report', async () => {
  const top = await names(['--chain']);
  expect(top).toEqual(expect.arrayContaining(['flux_notify', 'flux_choices', 'flux_push']));
  expect(top).not.toContain('flux_report');
  expect(await names([])).toContain('flux_push');
  const managed = await names(['--managed']);
  expect(managed).not.toContain('flux_choices');
  expect(managed).not.toContain('flux_push');
});

test('choices and a push are forwarded, and the push says whether it rang', async () => {
  const pushed = await use([], 'flux_push', { text: 'prod is down' });
  expect(pushed.content[0]?.text).toBe('Pushed.');
  const held = await use([], 'flux_push', { text: 'still down' });
  expect(held.content[0]?.text).toContain('Not pushed');
  const night = await use([], 'flux_push', { text: 'night' });
  expect(night.content[0]?.text).toBe(
    'Held for quiet hours; it will ring when they end, and it is on the feed.',
  );
  const shown = await use(['--chain'], 'flux_choices', { options: ['Yes', 'No'] });
  expect(shown.content[0]?.text).toBe('Choices shown.');
  expect(requests).toEqual([
    { type: 'push', session: 'd', text: 'prod is down' },
    { type: 'push', session: 'd', text: 'still down' },
    { type: 'push', session: 'd', text: 'night' },
    { type: 'choices', session: 'd', options: ['Yes', 'No'] },
  ]);
});

test.each([
  ['flux_choices', { options: [] }, 'options must be 1 to 6 different answers'],
  ['flux_choices', { options: ['a', 'a'] }, 'options must be 1 to 6 different answers'],
  ['flux_push', { text: ' ' }, 'text is required, at most 500 characters'],
  ['flux_push', { text: 'x'.repeat(501) }, 'text is required, at most 500 characters'],
])('a bad %s %j is refused and nothing is sent', async (name, input, message) => {
  const result = await use([], name, input);
  expect(result.isError).toBe(true);
  expect(result.content[0]?.text).toContain(message);
  expect(requests).toEqual([]);
});

test.each(['flux_choices', 'flux_push'])(
  'a session started with --managed has no %s to call',
  async (name) => {
    const result = await use(['--managed'], name, { options: ['a'], text: 'x' });
    expect(result.content[0]?.text).toBe(`unknown tool ${name}`);
    expect(requests).toEqual([]);
  },
);
