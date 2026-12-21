import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { expect, onTestFinished, test } from 'vitest';

import { controlRestartRig } from '../test/control-restart-rig.ts';
import { controlLost } from './control-lost.ts';
import { prTools } from './pr-tools.ts';

// A daemon restart under a call to the real flux-mcp binary: its control socket closes mid-call
// and listens again at the same path. No call is made again: one with an effect is told the daemon
// went and may not have done it, and flux_pr, a read, is told to read again.

const binary = fileURLToPath(new URL('./flux-mcp.ts', import.meta.url));

const mcp = (socketPath: string, args: string[], session: string) => {
  const child = spawn(process.execPath, [binary, ...args], {
    env: { ...process.env, FLUX_CONTROL_SOCKET: socketPath, FLUX_SESSION: session },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  onTestFinished(() => {
    child.kill();
  });
  let heard = Promise.withResolvers<unknown>();
  createInterface({ input: child.stdout }).on('line', (line) => {
    heard.resolve(JSON.parse(line));
    heard = Promise.withResolvers<unknown>();
  });
  const call = (id: number, name: string, input: Record<string, unknown>): Promise<unknown> => {
    const answered = heard.promise;
    const params = { name, arguments: input };
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params })}\n`);
    return answered;
  };
  return { call };
};

const failure = (id: number, text: string) => ({
  jsonrpc: '2.0',
  id,
  result: { content: [{ type: 'text', text }], isError: true },
});

const result = (id: number, text: string) => ({
  jsonrpc: '2.0',
  id,
  result: { content: [{ type: 'text', text }] },
});

test.each([
  ['flux_notify', { summary: 'half way', level: 'info' }],
  ['flux_ask', { question: 'Deploy now?' }],
])(
  '%s cut off by a restart says the daemon went and the call may not have landed, and is not retried',
  async (tool, args) => {
    // A daemon that never answers: only the restart ends the call.
    const daemon = await controlRestartRig.daemon(() => new Promise(() => {}));
    const replied = mcp(daemon.path, [], 's1').call(1, tool, args);
    await daemon.arrival(0);
    await daemon.stop();
    expect(await replied).toEqual(failure(1, controlLost.dropped().message));
    await daemon.start();
    expect(daemon.count()).toBe(1);
    await daemon.stop();
  },
);

test('flux_pr cut off by a restart says to read again, as a result, and is not retried', async () => {
  const daemon = await controlRestartRig.daemon(() => new Promise(() => {}));
  const replied = mcp(daemon.path, [], 's1').call(1, 'flux_pr', { pr: 'o/r#7' });
  await daemon.arrival(0);
  await daemon.stop();
  expect(await replied).toEqual(result(1, prTools.reread));
  await daemon.start();
  expect(daemon.count()).toBe(1);
  await daemon.stop();
});
