import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

import { prControlRig } from '../test/pr-control-rig.ts';
import { controlLost } from './control-lost.ts';
import type { ControlRequest } from './create-control-socket.ts';
import { createControlSocket } from './create-control-socket.ts';
import { mcpControl } from './mcp-control.ts';
import { prControl } from './pr-control.ts';

// The control-socket client's cancel (flux-mcp.ts passes the MCP call's signal): against a real
// control socket whose handler never answers, so only the cancel can end the call.

const rig = async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'flux-mcp-control-')), 'control.sock');
  const seen: ControlRequest[] = [];
  const begun = Promise.withResolvers<AbortSignal>();
  const socket = createControlSocket({
    path,
    handle: (request, signal) => {
      seen.push(request);
      begun.resolve(signal);
      return new Promise(() => {});
    },
  });
  await socket.listen();
  return { control: mcpControl(path), seen, begun: begun.promise, socket };
};

test('a call cancelled before it starts is refused without reaching the daemon', async () => {
  const { control, seen, socket } = await rig();
  await expect(control({ type: 'pair' }, AbortSignal.abort())).rejects.toThrow('cancelled');
  expect(seen).toEqual([]);
  await socket.close();
});

test('a call cancelled in flight rejects at once and its daemon-side signal aborts', async () => {
  const { control, begun, socket } = await rig();
  const cancel = new AbortController();
  const call = control({ type: 'pair' }, cancel.signal);
  const signal = await begun;
  const gone = new Promise((resolve) => {
    signal.addEventListener('abort', resolve, { once: true });
  });
  cancel.abort();
  await expect(call).rejects.toThrow('cancelled');
  await gone;
  expect(signal.aborted).toBe(true);
  await socket.close();
});

// pr-control.ts refuses a wait its daemon's stop cut short, in words the client knows as the
// connection lost, so a wait is carried to the next daemon (wait-again.ts) as for a close.
test('a wait refused because the daemon is stopping rejects as the connection dropped', async () => {
  const { h, options } = prControlRig.setup();
  h.poller.halt();
  const path = join(await mkdtemp(join(tmpdir(), 'flux-mcp-control-')), 'control.sock');
  const socket = createControlSocket({
    path,
    handle: (request, signal) =>
      prControl.wait(options, request as Parameters<typeof prControl.wait>[1], signal),
  });
  await socket.listen();
  const call = mcpControl(path)(prControlRig.wait('merged'));
  const error: unknown = await call.catch((e: unknown) => e);
  expect(controlLost.kindOf(error)).toBe('dropped');
  await socket.close();
});
