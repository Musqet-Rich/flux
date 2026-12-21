import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, test } from 'vitest';

import type { ControlRequest, ControlSocket } from './create-control-socket.ts';
import { createControlSocket } from './create-control-socket.ts';

// The real MCP binary as a child process, speaking JSON-RPC over stdio, against a real control
// socket whose handler the test controls.

const binary = fileURLToPath(new URL('./flux-mcp.ts', import.meta.url));
let socketPath: string;
let control: ControlSocket;
let requests: ControlRequest[];
const floorNames = [
  'flux_help',
  'flux_pr',
  // A server started without --managed is a top-level session's (ADR 0063 § 3).
  'flux_choices',
  'flux_push',
];
const prAnswer = { repo: 'o/r', number: 7, outcome: 'pending', sighting: null };

beforeEach(async () => {
  socketPath = join(await mkdtemp(join(tmpdir(), 'flux-mcp-')), 'control.sock');
  requests = [];
  control = createControlSocket({
    path: socketPath,
    handle: (request) => {
      requests.push(request);
      if (request.type === 'pr.status') return Promise.resolve(prAnswer);
      return Promise.resolve({});
    },
  });
  await control.listen();
});

afterEach(async () => {
  await control.close();
});

interface Server {
  call: (method: string, params?: unknown, id?: number) => Promise<Record<string, unknown>>;
  notify: (method: string) => void;
  close: () => void;
}

const start = (args: string[] = []): Server => {
  const child = spawn(process.execPath, [binary, ...args], {
    env: { ...process.env, FLUX_CONTROL_SOCKET: socketPath, FLUX_SESSION: 's1' },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const waiters = new Map<number, (reply: Record<string, unknown>) => void>();
  createInterface({ input: child.stdout }).on('line', (line) => {
    const reply: Record<string, unknown> = JSON.parse(line);
    waiters.get(Number(reply['id']))?.(reply);
  });
  let nextId = 1;
  return {
    call: (method, params = {}, id = nextId++) =>
      new Promise((resolve) => {
        waiters.set(id, resolve);
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      }),
    notify: (method) => {
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`);
    },
    close: () => {
      child.stdin.end();
      child.kill();
    },
  };
};

test('initializes, lists the flux tools, and answers a ping', async () => {
  const server = start();
  const init = await server.call('initialize', { protocolVersion: '2024-11-05' });
  expect(init['result']).toMatchObject({
    protocolVersion: '2024-11-05',
    serverInfo: { name: 'flux' },
  });
  server.notify('notifications/initialized');
  const list = await server.call('tools/list');
  const tools = (list['result'] as { tools: { name: string }[] }).tools.map((t) => t.name);
  expect(tools).toEqual(floorNames);
  expect(await server.call('ping')).toMatchObject({ result: {} });
  server.close();
});

// flux_ask and flux_notify are gone (ADR 0063 §§ 2, 12.2): neither is listed, a call is told what
// replaces it for the session's tier, and nothing reaches the control socket.
test.each(['flux_ask', 'flux_notify'])(
  '%s is not listed and calling it names its replacement',
  async (name) => {
    const top = start();
    const managed = start(['--managed']);
    const params = { name, arguments: { question: 'deploy?', summary: 'done', level: 'done' } };
    expect((await top.call('tools/call', params))['result']).toEqual({
      content: [
        {
          type: 'text',
          text: `${name} was removed in Flux 2.0: ask in your reply, and call flux_push only if you need the operator now.`,
        },
      ],
      isError: true,
    });
    expect((await managed.call('tools/call', params))['result']).toEqual({
      content: [
        { type: 'text', text: `${name} was removed in Flux 2.0: end your turn with flux_report.` },
      ],
      isError: true,
    });
    expect(requests).toEqual([]);
    top.close();
    managed.close();
  },
);

// flux_compact is gone (ADR 0063 § 6.1): an agent on an old prompt is told the daemon compacts,
// and nothing reaches the control socket.
test('flux_compact is not listed and calling it says why', async () => {
  const server = start();
  const called = await server.call('tools/call', { name: 'flux_compact', arguments: {} });
  expect(called['result']).toMatchObject({ isError: true });
  expect(JSON.stringify(called)).toContain('flux_compact was removed in Flux 2.0');
  expect(requests).toEqual([]);
  server.close();
});

// flux_file_send is gone (ADR 0063 § 9): sessions write into the shared folder instead.
test('flux_file_send is not listed and calling it is an unknown tool', async () => {
  const server = start();
  const listed = await server.call('tools/list', {});
  expect(JSON.stringify(listed)).not.toContain('flux_file_send');
  const called = await server.call('tools/call', {
    name: 'flux_file_send',
    arguments: { path: 'a.txt' },
  });
  expect(called['result']).toMatchObject({ isError: true });
  expect(requests).toEqual([]);
  server.close();
});

test('flux_help answers locally from the bundled manual and makes no control request', async () => {
  const server = start();
  const helped = await server.call('tools/call', {
    name: 'flux_help',
    arguments: { query: 'how do I pair a device' },
  });
  expect(helped['result']).toMatchObject({
    content: [{ type: 'text', text: expect.stringContaining('Pairing a device') }],
  });
  const overview = await server.call('tools/call', { name: 'flux_help', arguments: {} });
  expect(overview['result']).toMatchObject({
    content: [{ type: 'text', text: expect.stringContaining('Topics') }],
  });
  // The whole point: it is answered in-process, so nothing reached the control socket.
  expect(requests).toEqual([]);
  server.close();
});

// The operator command runner (ADR 0026 § 1) is deliberately never an agent tool: an agent must
// have no path to run one-off shell commands through Flux. The advertised set is exactly the four
// operator-channel tools, and asking for a shell tool is just an unknown tool.
test('exposes no command-runner tool to the agent (ADR 0026 § 1)', async () => {
  const server = start();
  const list = await server.call('tools/list');
  const names = (list['result'] as { tools: { name: string }[] }).tools.map((t) => t.name);
  expect(names).toEqual(floorNames);
  expect(names.some((name) => /shell|command|exec|\brun\b|terminal/iu.test(name))).toBe(false);
  const asked = await server.call('tools/call', {
    name: 'shell.run',
    arguments: { command: 'ls' },
  });
  expect(asked['result']).toMatchObject({ isError: true });
  server.close();
});

test('unknown tools and methods are reported, not fatal', async () => {
  const server = start();
  const bad = await server.call('tools/call', { name: 'nope', arguments: {} });
  expect(bad['result']).toMatchObject({ isError: true });
  const missing = await server.call('no/such');
  expect(missing['error']).toMatchObject({ code: -32601 });
  const stillAlive = await server.call('ping');
  expect(stillAlive['result']).toEqual({});
  server.close();
});

test('flux_pr forwards to the daemon and reads its answer back as text', async () => {
  const server = start();
  const text = async (name: string, args: unknown): Promise<unknown> =>
    (await server.call('tools/call', { name, arguments: args }))['result'];
  expect(await text('flux_pr', { pr: 'https://github.com/o/r/pull/7' })).toEqual({
    content: [
      { type: 'text', text: expect.stringContaining('has not read o/r#7 from GitHub yet') },
    ],
  });
  // flux_pr_wait is gone (ADR 0063 slice 11): a call to it reaches no daemon.
  expect(await text('flux_pr_wait', { pr: 'o/r#7', until: 'checks' })).toMatchObject({
    isError: true,
  });
  expect(await text('flux_pr', { pr: 'seven' })).toMatchObject({ isError: true });
  expect(requests).toEqual([{ type: 'pr.status', session: 's1', repo: 'o/r', number: 7 }]);
  server.close();
});
