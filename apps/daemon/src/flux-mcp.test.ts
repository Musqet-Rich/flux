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
  'flux_ask',
  'flux_notify',
  'flux_compact',
  'flux_file_send',
  'flux_help',
  'flux_pr_status',
  'flux_pr_wait',
];
const prAnswer = { repo: 'o/r', number: 7, outcome: 'pending', sighting: null };
const offered = { id: 'a1', name: 'report.pdf', mime: 'application/pdf', size: 2048, image: false };

beforeEach(async () => {
  socketPath = join(await mkdtemp(join(tmpdir(), 'flux-mcp-')), 'control.sock');
  requests = [];
  control = createControlSocket({
    path: socketPath,
    handle: (request) => {
      requests.push(request);
      // A question naming a manager is answered by one (ADR 0042 § 9).
      if (request.type === 'ask' && request.question === 'manager?') {
        return Promise.resolve({ answer: 'go', by: 'device', manager: 'm1' });
      }
      if (request.type === 'ask') return Promise.resolve({ answer: 'ship it', by: 'device' });
      if (request.type === 'offer') return Promise.resolve({ attachment: offered });
      if (request.type === 'pr.status') return Promise.resolve(prAnswer);
      if (request.type === 'pr.wait') return Promise.resolve({ ...prAnswer, outcome: 'timeout' });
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

const start = (): Server => {
  const child = spawn(process.execPath, [binary], {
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

test('initializes, lists the flux tools, and forwards ask/notify/compact to the control socket', async () => {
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
  const asked = await server.call('tools/call', {
    name: 'flux_ask',
    arguments: { question: 'deploy?', options: ['yes', 'no'] },
  });
  expect(asked['result']).toEqual({ content: [{ type: 'text', text: 'ship it' }] });
  const notified = await server.call('tools/call', {
    name: 'flux_notify',
    arguments: { summary: 'all green', level: 'done' },
  });
  expect(notified['result']).toEqual({ content: [{ type: 'text', text: 'noted' }] });
  const compacted = await server.call('tools/call', {
    name: 'flux_compact',
    arguments: { focus: 'keep the API shape' },
  });
  expect(compacted['result']).toEqual({
    content: [
      {
        type: 'text',
        text: 'Compaction queued; it runs after this turn ends. This must be the last action in your turn.',
      },
    ],
  });
  await server.call('tools/call', {
    name: 'flux_notify',
    arguments: { summary: 'prod down', level: 'blocked', urgent: true },
  });
  const bareCompact = await server.call('tools/call', { name: 'flux_compact', arguments: {} });
  expect(bareCompact['result']).toMatchObject({ content: [{ type: 'text' }] });
  expect(requests).toEqual([
    { type: 'ask', session: 's1', question: 'deploy?', options: ['yes', 'no'] },
    { type: 'notify', session: 's1', summary: 'all green', level: 'done' },
    { type: 'compact', session: 's1', focus: 'keep the API shape' },
    { type: 'notify', session: 's1', summary: 'prod down', level: 'blocked', urgent: true },
    { type: 'compact', session: 's1' },
  ]);
  expect(await server.call('ping')).toMatchObject({ result: {} });
  server.close();
});

// ADR 0061 § 1: flux_notify's `push` is forwarded only when exactly true.
test('flux_notify forwards push: true, and drops any other value', async () => {
  const server = start();
  const notify = (push: unknown) =>
    server.call('tools/call', {
      name: 'flux_notify',
      arguments: { summary: 'still stuck', level: 'blocked', push },
    });
  await notify(true);
  await notify('yes');
  expect(requests).toEqual([
    { type: 'notify', session: 's1', summary: 'still stuck', level: 'blocked', push: true },
    { type: 'notify', session: 's1', summary: 'still stuck', level: 'blocked' },
  ]);
  server.close();
});

// A manager's answer (ADR 0042 § 9) is prefixed so the agent knows the operator did not give it;
// an operator's answer reads exactly as before.
test('flux_ask says when a manager session answered rather than the operator', async () => {
  const server = start();
  const byManager = await server.call('tools/call', {
    name: 'flux_ask',
    arguments: { question: 'manager?' },
  });
  expect(byManager['result']).toEqual({
    content: [{ type: 'text', text: 'Answered by manager session m1, not the operator: go' }],
  });
  const byOperator = await server.call('tools/call', {
    name: 'flux_ask',
    arguments: { question: 'operator?' },
  });
  expect(byOperator['result']).toEqual({ content: [{ type: 'text', text: 'ship it' }] });
  server.close();
});

// flux_file_send (ADR 0036) forwards the path as given (the daemon resolves it against the
// worktree) and the note when there is one; the agent reads back what it offered. A missing
// path is the tool's own error, with no control request.
test('flux_file_send forwards an offer and reports the stored name and size', async () => {
  const server = start();
  const sent = await server.call('tools/call', {
    name: 'flux_file_send',
    arguments: { path: 'out/report.pdf', note: 'The quarterly figures' },
  });
  expect(sent['result']).toEqual({
    content: [
      {
        type: 'text',
        text: 'Offered report.pdf, 2048 bytes to the operator; it is in the chat to download.',
      },
    ],
  });
  await server.call('tools/call', { name: 'flux_file_send', arguments: { path: '/tmp/a.txt' } });
  const bare = await server.call('tools/call', { name: 'flux_file_send', arguments: {} });
  expect(bare['result']).toEqual({
    content: [{ type: 'text', text: 'path is required' }],
    isError: true,
  });
  expect(requests).toEqual([
    { type: 'offer', session: 's1', path: 'out/report.pdf', note: 'The quarterly figures' },
    { type: 'offer', session: 's1', path: '/tmp/a.txt' },
  ]);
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

test('the PR tools forward to the daemon and read its answer back as text', async () => {
  const server = start();
  const text = async (name: string, args: unknown): Promise<unknown> =>
    (await server.call('tools/call', { name, arguments: args }))['result'];
  expect(await text('flux_pr_status', { pr: 'https://github.com/o/r/pull/7' })).toEqual({
    content: [
      { type: 'text', text: expect.stringContaining('has not read o/r#7 from GitHub yet') },
    ],
  });
  expect(
    await text('flux_pr_wait', {
      pr: 'o/r#7',
      until: 'checks',
      sha: 'abc1234',
      timeoutMinutes: 25,
    }),
  ).toEqual({
    content: [
      { type: 'text', text: expect.stringContaining('the time ran out before every check') },
    ],
  });
  expect(await text('flux_pr_wait', { pr: 'o/r#7', until: 'soon' })).toMatchObject({
    isError: true,
  });
  // A blocking wait stops at 25 minutes; a longer one is the background's (ADR 0058).
  expect(await text('flux_pr_wait', { pr: 'o/r#7', until: 'checks', timeoutMinutes: 90 })).toEqual({
    content: [{ type: 'text', text: expect.stringContaining('pass `background: true`') }],
    isError: true,
  });
  expect(await text('flux_pr_status', { pr: 'seven' })).toMatchObject({ isError: true });
  expect(requests).toEqual([
    { type: 'pr.status', session: 's1', repo: 'o/r', number: 7 },
    {
      type: 'pr.wait',
      session: 's1',
      repo: 'o/r',
      number: 7,
      until: 'checks',
      sha: 'abc1234',
      timeoutMs: 1_500_000,
    },
  ]);
  server.close();
});
