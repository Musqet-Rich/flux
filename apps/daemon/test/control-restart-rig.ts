import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type {
  ControlRequest,
  ControlSocket,
  ControlSocketOptions,
} from '../src/create-control-socket.ts';
import { createControlSocket } from '../src/create-control-socket.ts';

// A daemon's control socket that a test takes down and brings back at the same path, as a restart
// does, in front of one handler whose state (the stores, the poller) outlives it as the database
// does. Every request that reaches it is an arrival, numbered from 0 across restarts, so a test
// can await a call and read what it carried, and see that no client made it again.

export interface Arrival {
  request: ControlRequest;
  // The connection's signal, aborted when it closes.
  signal: AbortSignal;
  // The handler's own answer, whether or not anyone is still there to receive it.
  answer: Promise<unknown>;
}

export interface RestartDaemon {
  path: string;
  // Resolves when request `n` arrives.
  arrival: (n: number) => Promise<Arrival>;
  // How many requests have arrived so far.
  count: () => number;
  // Closes the socket and every connection on it, as a stopping daemon does.
  stop: () => Promise<void>;
  // Listens again at the same path.
  start: () => Promise<void>;
}

const listen = async (handle: ControlSocketOptions['handle']): Promise<RestartDaemon> => {
  const path = join(await mkdtemp(join(tmpdir(), 'flux-restart-')), 'control.sock');
  const arrivals: PromiseWithResolvers<Arrival>[] = [];
  const slot = (n: number): PromiseWithResolvers<Arrival> => {
    arrivals[n] ??= Promise.withResolvers<Arrival>();
    return arrivals[n];
  };
  let count = 0;
  let socket: ControlSocket | null = null;
  const start = async (): Promise<void> => {
    const served = createControlSocket({
      path,
      handle: (request, signal) => {
        const answer = handle(request, signal);
        slot(count).resolve({ request, signal, answer });
        count += 1;
        return answer;
      },
    });
    await served.listen();
    socket = served;
  };
  await start();
  return {
    path,
    arrival: (n) => slot(n).promise,
    count: () => count,
    stop: async () => {
      await socket?.close();
      socket = null;
    },
    start,
  };
};

export const controlRestartRig = { daemon: listen };
