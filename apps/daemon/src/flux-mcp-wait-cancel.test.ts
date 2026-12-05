import { spawn } from 'node:child_process';
import { getEventListeners } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, test, vi } from 'vitest';

import { sessionWaitRig } from '../test/session-wait-rig.ts';

// An MCP client cancelling `flux_session_wait` (ADR 0046 § 1) reaches the daemon-side wait, as a
// cancelled flux_pr_wait does (ADR 0045): the real flux-mcp binary, started with --manager, drops
// its control connection, the real control socket aborts the handler's signal, and the real wait
// ends at once, with no timer or listener left and no response for the cancelled call.

const binary = fileURLToPath(new URL('./flux-mcp.ts', import.meta.url));
afterEach(() => {
  vi.useRealTimers();
});

const manager = (socketPath: string) => {
  const child = spawn(process.execPath, [binary, '--manager'], {
    env: { ...process.env, FLUX_CONTROL_SOCKET: socketPath, FLUX_SESSION: 'mgr' },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  const lines: unknown[] = [];
  let heard = Promise.withResolvers<void>();
  createInterface({ input: child.stdout }).on('line', (line) => {
    lines.push(JSON.parse(line));
    heard.resolve();
    heard = Promise.withResolvers<void>();
  });
  const send = (message: Record<string, unknown>): void => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  };
  return { child, lines, send, next: (): Promise<void> => heard.promise };
};

test('cancelling flux_session_wait ends the daemon-side wait, with no response, timer or listener left', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const rig = sessionWaitRig.setup();
  const { path, socket, started } = await sessionWaitRig.socket(rig);
  const server = manager(path);
  const args = { target: 'kid', until: 'idle' };
  server.send({
    id: 1,
    method: 'tools/call',
    params: { name: 'flux_session_wait', arguments: args },
  });
  const { answer, signal } = await started;
  // The deadline is the only timer, and the wait listens on the connection and the kid's events.
  expect(vi.getTimerCount()).toBe(1);
  expect(getEventListeners(signal, 'abort')).toHaveLength(1);
  expect(rig.watching.count).toBe(1);
  server.send({ method: 'notifications/cancelled', params: { requestId: 1, reason: 'Esc' } });
  expect(await answer).toMatchObject({ outcome: 'cancelled' });
  expect(signal.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
  expect(getEventListeners(signal, 'abort')).toHaveLength(0);
  expect(rig.watching.count).toBe(0);
  // The next line out is the ping's: the cancelled call is never answered.
  const pinged = server.next();
  server.send({ id: 2, method: 'ping' });
  await pinged;
  expect(server.lines).toEqual([{ jsonrpc: '2.0', id: 2, result: {} }]);
  server.child.kill();
  await socket.close();
});
