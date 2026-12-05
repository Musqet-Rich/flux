import { spawn } from 'node:child_process';
import { getEventListeners, once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, onTestFinished, test, vi } from 'vitest';

import { askCancelRig } from '../test/ask-cancel-rig.ts';
import { controlRestartRig } from '../test/control-restart-rig.ts';
import { prCancelRig } from '../test/pr-cancel-rig.ts';

// An MCP client cancelling a PR tool call (`notifications/cancelled`) reaches the daemon-side
// wait: the real flux-mcp binary drops its control connection, the real control socket aborts the
// handler's signal, and the real pr-control wait over the real poller ends at once, leaving no
// timer and sending no response for the cancelled call. A cancelled flux_ask reaches the real
// control handler the same way and settles as aborted.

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

const waitCall = (id: number, name = 'flux_pr_wait') => ({
  id,
  method: 'tools/call',
  params: { name, arguments: { pr: 'o/r#7', until: 'merged' } },
});

// A status of a PR not read yet waits (at most 90 seconds) for the poll that reads it.
test.each([
  ['flux_pr_wait', 'timeout'],
  ['flux_pr_status', 'pending'],
] as const)(
  'cancelling %s ends the daemon-side wait, with no response, waiter or timer left',
  async (tool, outcome) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { path, socket, started } = await prCancelRig.daemon();
    const server = mcp(path);
    server.send(waitCall(1, tool));
    const { answer, signal } = await started;
    // The wait's timeout is the only timer running while it waits on the next poll.
    expect(vi.getTimerCount()).toBe(1);
    // And two listen on the connection: the wait itself, and its place among the poller's waiters.
    expect(getEventListeners(signal, 'abort')).toHaveLength(2);
    server.send({ method: 'notifications/cancelled', params: { requestId: 1, reason: 'Esc' } });
    expect(await answer).toMatchObject({ outcome });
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
  },
);

test('a cancel naming no call in flight changes nothing; an uncancelled call is answered', async () => {
  const { path, socket, started } = await prCancelRig.daemon();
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
  expect(server.lines).toEqual([{ jsonrpc: '2.0', id: 3, result: {} }]);
  // The daemon going away is a restart the wait is carried across (flux-mcp-reconnect.test.ts).
  server.child.kill();
  await socket.close();
});

test('cancelling flux_ask settles the ask as aborted, with no response; a late answer is refused', async () => {
  const { path, socket, harness, started } = await askCancelRig.daemon();
  const server = mcp(path, 'kid');
  // Torn down however the test ends, so a failed expectation leaves no child or socket behind.
  onTestFinished(async () => {
    server.child.kill();
    await socket.close();
  });
  server.send({
    id: 1,
    method: 'tools/call',
    params: { name: 'flux_ask', arguments: { question: 'Deploy now?' } },
  });
  const { answer, signal, askId } = await started;
  server.send({ method: 'notifications/cancelled', params: { requestId: 1, reason: 'Esc' } });
  expect(await answer).toEqual({ answer: '', by: 'aborted' });
  expect(signal.aborted).toBe(true);
  expect(harness.asks.pending()).toEqual([]);
  // The operator's card closes on the logged answer, as for any aborted ask.
  expect(harness.emitted.map((e) => e.type)).toEqual(['ask', 'ask.answered']);
  expect(harness.emitted.at(-1)?.payload).toEqual({ askId, answer: '', by: 'aborted' });
  // A late answer finds nothing pending: the operator's is refused (`agent.answer` says no such
  // ask), and a manager's gets already_answered.
  expect(harness.asks.answer(askId, 'yes')).toBe(false);
  await expect(
    harness.handle({ type: 'session.answer', session: 'mgr', target: 'kid', askId, answer: 'yes' }),
  ).rejects.toThrow(/^already_answered: .* aborted$/u);
  expect(harness.emitted).toHaveLength(2);
  // The next line out is the ping's: the cancelled call is never answered.
  const pinged = server.next();
  server.send({ id: 2, method: 'ping' });
  await pinged;
  expect(server.lines).toEqual([{ jsonrpc: '2.0', id: 2, result: {} }]);
});

// The agent gone, a wait being carried across a daemon restart (wait-again.ts) must not keep
// flux-mcp alive, retrying for nobody: closing stdin ends it, and the process exits.
test('closing stdin ends a wait being carried across a restart, so the server exits', async () => {
  const { daemon } = await controlRestartRig.prDaemon();
  const server = mcp(daemon.path);
  // Killed however the test ends, so a server that never exits is not left behind.
  onTestFinished(() => {
    server.child.kill();
  });
  server.send(waitCall(1));
  await daemon.arrival(0);
  await daemon.stop();
  const exited = once(server.child, 'exit');
  server.child.stdin.end();
  expect(await exited).toEqual([0, null]);
  expect(daemon.count()).toBe(1);
});
