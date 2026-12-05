import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, test, vi } from 'vitest';

import { prControlRig } from '../test/pr-control-rig.ts';
import { createControlSocket } from './create-control-socket.ts';
import { prControl } from './pr-control.ts';

// An MCP client cancelling a PR tool call (`notifications/cancelled`) reaches the daemon-side
// wait: the real flux-mcp binary drops its control connection, the real control socket aborts the
// handler's signal, and the real pr-control wait over the real poller ends at once, leaving no
// timer and sending no response for the cancelled call.

const binary = fileURLToPath(new URL('./flux-mcp.ts', import.meta.url));
interface Started {
  answer: Promise<unknown>;
  signal: AbortSignal;
}

afterEach(() => {
  vi.useRealTimers();
});

// A control socket that sends every request to the real `verb` (pr-control.ts), and says when one
// has begun. Only PR requests reach it, all of the one verb.
const daemon = async (verb: 'status' | 'wait' = 'wait') => {
  const { options } = prControlRig.setup();
  const path = join(await mkdtemp(join(tmpdir(), 'flux-mcp-cancel-')), 'control.sock');
  const begun = Promise.withResolvers<Started>();
  const socket = createControlSocket({
    path,
    handle: (request, signal) => {
      const answer = prControl[verb](options, request as never, signal);
      begun.resolve({ answer, signal });
      return answer;
    },
  });
  await socket.listen();
  return { path, socket, started: begun.promise };
};

const mcp = (socketPath: string) => {
  const child = spawn(process.execPath, [binary], {
    env: { ...process.env, FLUX_CONTROL_SOCKET: socketPath, FLUX_SESSION: 's1' },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const lines: unknown[] = [];
  // Settled at each line the server writes, then replaced for the next.
  let heard = Promise.withResolvers<void>();
  createInterface({ input: child.stdout }).on('line', (line) => {
    lines.push(JSON.parse(line));
    heard.resolve();
    heard = Promise.withResolvers<void>();
  });
  const send = (message: Record<string, unknown>): void => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  };
  // Resolves at the next line the server writes.
  const next = (): Promise<void> => heard.promise;
  return { child, lines, send, next };
};

const waitCall = (id: number, name = 'flux_pr_wait') => ({
  id,
  method: 'tools/call',
  params: { name, arguments: { pr: 'o/r#7', until: 'merged' } },
});

// A status of a PR not read yet waits (at most 90 seconds) for the poll that reads it.
test.each([
  ['flux_pr_wait', 'wait', 'timeout'],
  ['flux_pr_status', 'status', 'pending'],
] as const)(
  'cancelling %s ends the daemon-side wait, with no response, waiter or timer left',
  async (tool, verb, outcome) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { path, socket, started } = await daemon(verb);
    const server = mcp(path);
    server.send(waitCall(1, tool));
    const { answer, signal } = await started;
    // The wait's timeout is the only timer running while it waits on the next poll.
    expect(vi.getTimerCount()).toBe(1);
    server.send({ method: 'notifications/cancelled', params: { requestId: 1, reason: 'Esc' } });
    expect(await answer).toMatchObject({ outcome });
    expect(signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    // The next line out is the ping's: the cancelled call is never answered.
    const pinged = server.next();
    server.send({ id: 2, method: 'ping' });
    await pinged;
    expect(server.lines).toEqual([{ jsonrpc: '2.0', id: 2, result: {} }]);
    server.child.kill();
    await socket.close();
  },
);

test('a cancel naming no call in flight changes nothing; an uncancelled call is answered', async () => {
  const { path, socket, started } = await daemon();
  const server = mcp(path);
  server.send({ method: 'notifications/cancelled', params: { requestId: 9 } });
  server.send(waitCall(1));
  const { signal } = await started;
  server.send({ method: 'notifications/cancelled', params: { requestId: 2 } });
  // A ping answered after both stray cancels: the call's connection is still open.
  const pinged = server.next();
  server.send({ id: 3, method: 'ping' });
  await pinged;
  expect(signal.aborted).toBe(false);
  // The daemon going away answers the call with an error, rather than leaving it hanging.
  const replied = server.next();
  await socket.close();
  await replied;
  expect(server.lines).toEqual([
    { jsonrpc: '2.0', id: 3, result: {} },
    {
      jsonrpc: '2.0',
      id: 1,
      result: {
        content: [{ type: 'text', text: 'flux daemon closed without replying' }],
        isError: true,
      },
    },
  ]);
  server.child.kill();
});
