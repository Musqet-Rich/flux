import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { expect, onTestFinished, test } from 'vitest';

import { prControlRig } from '../test/pr-control-rig.ts';
import { controlRestartRig } from '../test/control-restart-rig.ts';
import { sessionWaitRig } from '../test/session-wait-rig.ts';
import { controlLost } from './control-lost.ts';
import type { PrAnswer } from './pr-control.ts';
import { prToolsText } from './pr-tools-text.ts';

// A daemon restart under a call to the real flux-mcp binary: its control socket closes mid-call
// and listens again at the same path. A wait (flux_pr_wait, the manager's flux_session_wait)
// reconnects, asks again with the time it has left and returns the real answer; a call with an
// effect is told the daemon went and may not have done it, and is not made again. The waits'
// "not back in time" path runs on a fake clock in wait-again.test.ts.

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

const result = (id: number, text: string) => ({
  jsonrpc: '2.0',
  id,
  result: { content: [{ type: 'text', text }] },
});

const failure = (id: number, text: string) => ({
  jsonrpc: '2.0',
  id,
  result: { content: [{ type: 'text', text }], isError: true },
});

test('flux_pr_wait cut off by a restart asks the next daemon again and returns its answer', async () => {
  const { h, daemon } = await controlRestartRig.prDaemon();
  const args = { pr: 'o/r#7', until: 'merged', sha: 'abc1234', timeoutMinutes: 20 };
  const replied = mcp(daemon.path, [], 's1').call(1, 'flux_pr_wait', args);
  const first = await daemon.arrival(0);
  await daemon.stop();
  expect(await first.answer).toMatchObject({ outcome: 'timeout' });
  await daemon.start();
  const second = await daemon.arrival(1);
  await prControlRig.settle();
  await h.poller.tick();
  // The same wait, sha and all, with no more than the time it had left, from its first start.
  expect(second.request).toMatchObject({ ...first.request, timeoutMs: expect.any(Number) });
  expect(Number(Reflect.get(second.request, 'timeoutMs'))).toBeLessThanOrEqual(20 * 60_000);
  expect(first.request).not.toHaveProperty('since');
  expect(second.request).toHaveProperty('since', expect.any(Number));
  h.github.set('o/r#7', { state: 'MERGED' });
  await prControlRig.settle();
  await h.poller.tick();
  const answer = (await second.answer) as PrAnswer;
  expect(answer.outcome).toBe('met');
  expect(await replied).toEqual(result(1, prToolsText(answer, 'merged')));
  await daemon.stop();
});

test('flux_session_wait cut off by a restart asks again from its first start and returns the answer', async () => {
  const rig = sessionWaitRig.setup();
  const daemon = await controlRestartRig.daemon(rig.handle);
  const replied = mcp(daemon.path, ['--manager'], 'mgr').call(1, 'flux_session_wait', {
    target: 'kid',
    until: 'done',
  });
  const first = await daemon.arrival(0);
  await daemon.stop();
  expect(await first.answer).toMatchObject({ outcome: 'cancelled' });
  // The kid reports done while the daemon is coming back: logged after the wait began.
  await sessionWaitRig.notify(rig, 'done', 'status: shipped');
  await daemon.start();
  const second = await daemon.arrival(1);
  expect(second.request).toMatchObject({ type: 'session.wait', target: 'kid', until: 'done' });
  // `since` is the first call's start, before the report.
  expect(Number(Reflect.get(second.request, 'since'))).toBeLessThanOrEqual(
    Date.parse(String(rig.lastReports.get('kid')?.at)),
  );
  expect(Number(Reflect.get(second.request, 'timeoutMs'))).toBeLessThanOrEqual(10 * 60_000);
  const answer = (await second.answer) as { outcome: string; text: string };
  expect(answer.outcome).toBe('met');
  expect(await replied).toEqual(result(1, answer.text));
  await daemon.stop();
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
