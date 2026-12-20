import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { expect, onTestFinished, test } from 'vitest';

import { controlRestartRig } from '../test/control-restart-rig.ts';
import { controlLost } from './control-lost.ts';

// A daemon restart under a call to the real flux-mcp binary: its control socket closes mid-call
// and listens again at the same path. No call is made again (ADR 0063 slice 11 removed the waits
// that were): each is told the daemon went and may not have done it.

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

test.each([
  ['flux_notify', { summary: 'half way', level: 'info' }],
  ['flux_ask', { question: 'Deploy now?' }],
  ['flux_pr', { pr: 'o/r#7' }],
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
