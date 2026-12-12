import { protocolVersion } from '@flux/protocol';

import type { ConnectionStatus } from './create-connection.ts';
import type { RpcCall } from './create-rpc-client.ts';
import type { Socket } from './socket.ts';

// What the connection does when the page comes back to view or the network comes back
// (wake-on-return.ts). A phone that slept kept its socket object, but the TCP link under it may
// be gone with no close event, and a page in the background ran no timers. Left alone, the device
// would sit on a dead channel until the next keepalive `hello` (a minute) timed out, or wait out a
// backoff timer of up to 30 seconds. So, by state:
//
// - Connected: a `hello` probe. Any answer, an error included, proves the channel; no answer
//   within `probeMs` and the socket is replaced at once, without waiting for a close event a
//   dead link may never deliver.
// - No host: the socket is replaced. The device only learns of the box through the relay's
//   `host_joined`, which a socket that died in its sleep would never carry.
// - Waiting to reconnect: the wait is skipped and a socket opens now. The backoff itself is left
//   as it is, so a box that refuses this device keeps its long interval between attempts; only
//   the operator's own return buys an early one, and a burst of wakes buys at most one per
//   `minBackoffMs`.
// - Opening a socket or handshaking: left alone; the handshake has its own timeout.

export interface WakeState {
  options: { minBackoffMs?: number; probeMs?: number };
  status: ConnectionStatus;
  socket: Socket | null;
  call: RpcCall | null;
  timer: ReturnType<typeof setTimeout> | null;
  openedAt: number;
  probing: Socket | null;
}

export interface WakeSteps<S extends WakeState> {
  open: (state: S) => void;
  dropChannel: (state: S, reason: string) => void;
}

const defaultProbeMs = 5000;

// Lets go of the socket without waiting for its close event (its handler ignores a socket that
// is no longer the connection's), then opens another.
const replace = <S extends WakeState>(state: S, steps: WakeSteps<S>, reason: string): void => {
  const old = state.socket;
  state.socket = null;
  state.probing = null;
  steps.dropChannel(state, reason);
  if (state.timer !== null) clearTimeout(state.timer);
  state.timer = null;
  old?.close();
  steps.open(state);
};

const probe = <S extends WakeState>(state: S, steps: WakeSteps<S>, call: RpcCall): void => {
  const socket = state.socket;
  if (socket === null || state.probing === socket) return;
  state.probing = socket;
  const timer = setTimeout(() => {
    if (state.probing !== socket) return;
    state.probing = null;
    if (state.socket === socket) replace(state, steps, 'no answer after wake');
  }, state.options.probeMs ?? defaultProbeMs);
  const settled = (): void => {
    clearTimeout(timer);
    if (state.probing === socket) state.probing = null;
  };
  // Any answer, an error included, means the box heard this channel; a drop means the close
  // handler is already reconnecting.
  void call('hello', { protocol: protocolVersion })
    .catch(() => null)
    .then(settled);
};

export const wake = <S extends WakeState>(state: S, steps: WakeSteps<S>): void => {
  if (state.status === 'stopped') return;
  if (state.status === 'connected' && state.call !== null) {
    probe(state, steps, state.call);
    return;
  }
  if (Date.now() - state.openedAt < (state.options.minBackoffMs ?? 1000)) return;
  if (state.status === 'no_host') {
    replace(state, steps, 'no host after wake');
    return;
  }
  if (state.timer !== null && state.socket === null) replace(state, steps, 'wake');
};
