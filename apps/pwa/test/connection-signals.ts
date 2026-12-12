import type { Ephemeral, FluxEvent } from '@flux/protocol';

import type { ClientError } from '../src/client/client-error.ts';
import type { ConnectionStatus } from '../src/client/create-connection.ts';

// Everything the connection reports, plus promises that resolve on the next occurrence.
export interface Signals {
  events: FluxEvent[];
  ephemerals: Ephemeral[];
  statuses: ConnectionStatus[];
  errors: ClientError[];
  onEvent: (e: FluxEvent) => void;
  onError: (e: ClientError) => void;
  onEphemeral: (d: Ephemeral) => void;
  onStatus: (s: ConnectionStatus) => void;
  nextEphemeral: () => Promise<void>;
  status: (status: ConnectionStatus) => Promise<void>;
}

export const createConnectionSignals = (): Signals => {
  const events: FluxEvent[] = [];
  const ephemerals: Ephemeral[] = [];
  const statuses: ConnectionStatus[] = [];
  const errors: ClientError[] = [];
  const waiting: { status: ConnectionStatus; resolve: () => void }[] = [];
  let onEphemeral: (() => void) | null = null;
  return {
    events,
    ephemerals,
    statuses,
    errors,
    onEvent: (e: FluxEvent) => {
      events.push(e);
    },
    onError: (e: ClientError) => {
      errors.push(e);
    },
    onEphemeral: (d: Ephemeral) => {
      ephemerals.push(d);
      onEphemeral?.();
    },
    onStatus: (s: ConnectionStatus) => {
      statuses.push(s);
      for (const w of waiting.splice(0)) {
        if (w.status === s) w.resolve();
        else waiting.push(w);
      }
    },
    nextEphemeral: (): Promise<void> =>
      new Promise((resolve) => {
        onEphemeral = resolve;
      }),
    status: (status: ConnectionStatus): Promise<void> =>
      new Promise((resolve) => {
        waiting.push({ status, resolve });
      }),
  };
};
