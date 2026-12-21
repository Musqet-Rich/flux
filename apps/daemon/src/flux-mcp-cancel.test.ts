import { spawn } from 'node:child_process';
import { getEventListeners } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, test, vi } from 'vitest';

import { prCancelRig } from '../test/pr-cancel-rig.ts';

// An MCP client cancelling a flux_pr call (`notifications/cancelled`) reaches its daemon-side wait
// for a first read: the real flux-mcp binary drops its control connection, the real control socket
// aborts the handler's signal, and the real pr-control wait over the real poller ends at once,
// leaving no timer and sending no response for the cancelled call.

const binary = fileURLToPath(new URL('./flux-mcp.ts', import.meta.url));
afterEach(() => {
  vi.useRealTimers();
});

const mcp = (socketPath: string, session = 's1') => {
  const child = spawn(process.execPath, [binary], {
    env: { ...process.env, FLUX_CONTROL_SOCKET: socketPath, FLUX_SESSION: session },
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

const prCall = (id: number) => ({
  id,
  method: 'tools/call',
  params: { name: 'flux_pr', arguments: { pr: 'o/r#7' } },
});

// A status of a PR not read yet waits (at most 90 seconds) for the poll that reads it.
test('cancelling flux_pr ends the daemon-side wait, with no response, waiter or timer left', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const { path, socket, started } = await prCancelRig.daemon();
  const server = mcp(path);
  server.send(prCall(1));
  const { answer, signal } = await started;
  // The wait's timeout is the only timer running while it waits on the next poll.
  expect(vi.getTimerCount()).toBe(1);
  // And two listen on the connection: the wait itself, and its place among the poller's waiters.
  expect(getEventListeners(signal, 'abort')).toHaveLength(2);
  server.send({ method: 'notifications/cancelled', params: { requestId: 1, reason: 'Esc' } });
  expect(await answer).toMatchObject({ outcome: 'pending' });
  expect(signal.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  // Nothing listens on the gone connection: the wait and its place among the poller's waiters.
  expect(getEventListeners(signal, 'abort')).toHaveLength(0);
  // The next line out is the ping's: the cancelled call is never answered.
  const pinged = server.next();
  server.send({ id: 2, method: 'ping' });
  await pinged;
  expect(server.lines).toEqual([{ jsonrpc: '2.0', id: 2, result: {} }]);
  server.child.kill();
  await socket.close();
});

test('a cancel naming no call in flight changes nothing; an uncancelled call is answered', async () => {
  const { path, socket, started } = await prCancelRig.daemon();
  const server = mcp(path);
  server.send({ method: 'notifications/cancelled', params: { requestId: 9 } });
  server.send(prCall(1));
  const { signal } = await started;
  server.send({ method: 'notifications/cancelled', params: { requestId: 2 } });
  // A ping answered after both stray cancels: the call's connection is still open.
  const pinged = server.next();
  server.send({ id: 3, method: 'ping' });
  await pinged;
  expect(signal.aborted).toBe(false);
  expect(server.lines).toEqual([{ jsonrpc: '2.0', id: 3, result: {} }]);
  server.child.kill();
  await socket.close();
});
