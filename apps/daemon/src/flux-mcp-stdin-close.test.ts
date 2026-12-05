import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { expect, onTestFinished, test } from 'vitest';

import { createControlSocket } from './create-control-socket.ts';

// Closing flux-mcp's stdin (its agent gone) aborts every call in flight, but that is not a
// client's cancel: a side-effect call that takes no signal still completes on the daemon, and its
// reply is still written for a client that closed stdin but reads stdout on. A wait the abort
// really cut off is not answered. A reply with no reader left is dropped without a crash.

const binary = fileURLToPath(new URL('./flux-mcp.ts', import.meta.url));

// A flux_notify held on the daemon until a flux_pr_wait's connection drops at the stdin close,
// then released: by the time it completes, stdin has closed.
const notifyAfterClose = async (beforeRelease: (child: ReturnType<typeof spawn>) => void) => {
  const dir = await mkdtemp(join(tmpdir(), 'flux-mcp-'));
  const path = join(dir, 'control.sock');
  const arrived = {
    notify: Promise.withResolvers<AbortSignal>(),
    'pr.wait': Promise.withResolvers<AbortSignal>(),
  };
  const release = Promise.withResolvers<unknown>();
  const socket = createControlSocket({
    path,
    handle: (request, signal) => {
      arrived[request.type as keyof typeof arrived].resolve(signal);
      return release.promise;
    },
  });
  await socket.listen();
  const child = spawn(process.execPath, [binary], {
    env: { ...process.env, FLUX_CONTROL_SOCKET: path, FLUX_SESSION: 's1' },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  onTestFinished(async () => {
    child.kill();
    await socket.close();
    await rm(dir, { recursive: true, force: true });
  });
  const lines: unknown[] = [];
  createInterface({ input: child.stdout }).on('line', (line) => {
    lines.push(JSON.parse(line));
  });
  const call = (id: number, name: string, args: Record<string, unknown>): void => {
    const params = { name, arguments: args };
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params })}\n`);
  };
  call(1, 'flux_notify', { summary: 'shipped', level: 'done' });
  await arrived.notify.promise;
  call(2, 'flux_pr_wait', { pr: 'o/r#7', until: 'merged' });
  const dropped = once(await arrived['pr.wait'].promise, 'abort');
  child.stdin.end();
  await dropped;
  beforeRelease(child);
  // `close`, not `exit`: it fires once the child's stdout is read to its end.
  const closed = once(child, 'close');
  release.resolve({});
  return { closed: await closed, lines };
};

test('a flux_notify that completes after stdin closes is answered; a wait it cut off is not', async () => {
  const { closed, lines } = await notifyAfterClose(() => {});
  expect(closed).toEqual([0, null]);
  expect(lines).toEqual([
    { jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: 'noted' }] } },
  ]);
});

test('a reply written after the agent stopped reading is dropped, and the server exits cleanly', async () => {
  const { closed, lines } = await notifyAfterClose((child) => {
    child.stdout?.destroy();
  });
  expect(closed).toEqual([0, null]);
  expect(lines).toEqual([]);
});
