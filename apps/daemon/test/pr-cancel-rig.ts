import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ControlRequest, ControlSocket } from '../src/create-control-socket.ts';
import { createControlSocket } from '../src/create-control-socket.ts';
import { DaemonError } from '../src/daemon-error.ts';
import type { PrControlOptions } from '../src/pr-control.ts';
import { prControl } from '../src/pr-control.ts';
import { prControlRig } from './pr-control-rig.ts';

// The daemon end of an abandoned PR tool call (ADR 0045): a real control socket whose PR verbs go
// to the real pr-control.ts over the real poller, as attach-control.ts routes them. A test drives
// a real client (the flux-mcp binary, the pi extension) at `path`, waits for `started`, gives up
// on the call, and reads what became of the daemon's side.

export interface Started {
  // The handler's own answer, which nobody receives once the caller has gone.
  answer: Promise<unknown>;
  // The handler's signal: the connection's, aborted when it closes.
  signal: AbortSignal;
}

export interface PrCancelDaemon {
  path: string;
  socket: ControlSocket;
  started: Promise<Started>;
}

const serve = (
  options: PrControlOptions,
  request: ControlRequest,
  signal: AbortSignal,
): Promise<unknown> => {
  if (request.type === 'pr.status') return prControl.status(options, request, signal);
  if (request.type === 'pr.wait') return prControl.wait(options, request, signal);
  return Promise.reject(new DaemonError('bad_params', `${request.type} is not a PR verb`));
};

const daemon = async (): Promise<PrCancelDaemon> => {
  const { options } = prControlRig.setup();
  const path = join(await mkdtemp(join(tmpdir(), 'flux-pr-cancel-')), 'control.sock');
  const begun = Promise.withResolvers<Started>();
  const socket = createControlSocket({
    path,
    handle: (request, signal) => {
      const answer = serve(options, request, signal);
      begun.resolve({ answer, signal });
      return answer;
    },
  });
  await socket.listen();
  return { path, socket, started: begun.promise };
};

export const prCancelRig = { daemon };
