import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect } from 'vitest';

import type { ControlSocket } from '../src/create-control-socket.ts';
import { createControlSocket } from '../src/create-control-socket.ts';
import { managerAsksHarness } from './manager-asks-harness.ts';
import type { Started } from './pr-cancel-rig.ts';

// The daemon end of an abandoned `flux_ask`: a real control socket over the real control handler
// and ask registry (manager-asks-harness.ts, where `mgr` opened `kid`). A test drives a real
// client (the flux-mcp binary, the pi extension) at `path` asking as `kid`, waits for `started`,
// gives up on the call, and reads how the ask was settled and what a late answer gets.

export interface AskStarted extends Started {
  // The ask the call opened, as the operator's card and a manager would name it.
  askId: string;
}

export interface AskCancelDaemon {
  path: string;
  socket: ControlSocket;
  harness: ReturnType<typeof managerAsksHarness>;
  started: Promise<AskStarted>;
}

const daemon = async (): Promise<AskCancelDaemon> => {
  const harness = managerAsksHarness();
  const path = join(await mkdtemp(join(tmpdir(), 'flux-ask-cancel-')), 'control.sock');
  const begun = Promise.withResolvers<AskStarted>();
  const socket = createControlSocket({
    path,
    handle: (request, signal) => {
      const answer = harness.handle(request, signal);
      // The handler opens the ask before its first await, so it is pending by now.
      const askId = harness.asks.pending().at(-1) ?? expect.unreachable('the ask is not pending');
      begun.resolve({ answer, signal, askId });
      return answer;
    },
  });
  await socket.listen();
  return { path, socket, harness, started: begun.promise };
};

export const askCancelRig = { daemon };
