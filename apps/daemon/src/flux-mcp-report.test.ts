import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { ControlRequest, ControlSocket } from './create-control-socket.ts';
import { createControlSocket } from './create-control-socket.ts';

// flux_report (ADR 0063 § 4) on the real flux-mcp binary, against a real control socket, so a
// forwarded report also passes the socket's guard. Listed only with --managed.

const binary = fileURLToPath(new URL('./flux-mcp.ts', import.meta.url));
let socketPath: string;
let control: ControlSocket;
let requests: ControlRequest[];

beforeEach(async () => {
  socketPath = join(await mkdtemp(join(tmpdir(), 'flux-report-mcp-')), 'control.sock');
  requests = [];
  control = createControlSocket({
    path: socketPath,
    handle: (request) => {
      requests.push(request);
      return Promise.resolve({});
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
    env: { ...process.env, FLUX_CONTROL_SOCKET: socketPath, FLUX_SESSION: 'b1' },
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

const report = (args: string[], input: Record<string, unknown>): Promise<Result> =>
  call(args, 'tools/call', { name: 'flux_report', arguments: input }) as Promise<Result>;

const done = { kind: 'done', status: 'merged #12', needs: 'none', next: 'nothing' };

test('only a managed session lists flux_report, beside the rest of the floor', async () => {
  expect(await names(['--managed'])).toContain('flux_report');
  expect(await names(['--managed', '--chain'])).toContain('flux_report');
  expect(await names(['--managed'])).toContain('flux_notify');
  expect(await names([])).not.toContain('flux_report');
  expect(await names(['--chain'])).not.toContain('flux_report');
});

test('a report is forwarded with its typed fields and tells the agent to end its turn', async () => {
  const result = await report(['--managed'], done);
  expect(result.isError).toBeUndefined();
  expect(result.content[0]?.text).toBe('Reported. End your turn now.');
  expect(requests).toEqual([{ type: 'report', session: 'b1', ...done }]);
});

test('a missing next is sent as empty', async () => {
  await report(['--managed'], { kind: 'progress', status: 'half way', needs: 'none' });
  expect(requests).toEqual([
    {
      type: 'report',
      session: 'b1',
      kind: 'progress',
      status: 'half way',
      needs: 'none',
      next: '',
    },
  ]);
});

test.each([
  [{ ...done, kind: 'info' }, 'kind must be one of progress, done, blocked, question'],
  [{ ...done, needs: 'you' }, 'needs must be one of none, manager, operator'],
  [{ ...done, status: '  ' }, 'status is required'],
])('a bad report %j is refused and nothing is sent', async (input, message) => {
  const result = await report(['--managed'], input);
  expect(result.isError).toBe(true);
  expect(result.content[0]?.text).toBe(message);
  expect(requests).toEqual([]);
});

test('a session started without --managed has no flux_report to call', async () => {
  const result = await report([], done);
  expect(result.isError).toBe(true);
  expect(result.content[0]?.text).toBe('unknown tool flux_report');
  expect(requests).toEqual([]);
});
