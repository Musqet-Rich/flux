import { protocolVersion } from '@flux/protocol';

import type { ConnectionStatus } from './create-connection.ts';
import type { RpcCall } from './create-rpc-client.ts';
import type { Socket } from './socket.ts';

// What the connection does when the page comes back to view or the network comes back
// (wake-on-return.ts). A phone that slept kept its socket object, but the TCP link under it may
// be gone with no close event, and a page in the background ran no timers. Left alone, the device
// would sit on a dead channel until the next keepalive `hello` (up to a minute away) timed out
// after the call timeout, then close a socket whose close event may be slow in coming; or wait
// out a backoff timer of up to 30 seconds. So, by state:
//
// - Connected: a `hello` probe. Any answer, an error included, proves the channel; no answer
//   within `probeMs` and the socket is replaced at once, without waiting for a close event a
//   dead link may never deliver.
// - No host: the socket is replaced. The device only learns of the box through the relay's
//   `host_joined`, which a socket that died in its sleep would never carry.
// - Waiting to reconnect: the wait is skipped and a socket opens now.
// - Opening a socket (no handshake sent yet) for `probeMs` or longer: the socket is replaced,
//   since nothing times out before the relay's join reply.
// - Handshaking, from when the handshake was sent, for the handshake timeout or longer: the
//   socket is replaced. That timeout (`unanswered`) is overdue, held back while the page slept;
//   whichever of the two runs first on resume, it finds a link that died in the sleep and blames
//   nobody (create-connection.ts's `unanswered` sees the freeze itself). A handshake that is
//   merely slow, on a poor cellular link, is not cut short, and an unanswered one still reports
//   its error.
// - Opening or handshaking for less: left alone.
//
// Every case but the probe opens a socket early, and a wake may open one at most once per
// `backoffMs` (`wokeAt`). While a reconnect timer is armed that is the backoff the next failure
// would wait, twice the wait in progress. The backoff itself is left as it is, so a box that
// refuses this device (another protocol version, a refused join, an unanswered handshake) keeps
// its long interval: an `online` event or app switch repeated every second buys one early
// attempt per interval, not one a second. A probe's replace also sets `wokeAt`; it follows a
// connect, when the backoff is at its minimum, so that costs nothing.

export interface WakeState {
  options: { probeMs?: number };
  status: ConnectionStatus;
  socket: Socket | null;
  call: RpcCall | null;
  timer: ReturnType<typeof setTimeout> | null;
  backoffMs: number;
  openedAt: number;
  // When the open socket's handshake was sent; 0 before it is.
  handshakeAt: number;
  // When a wake last opened a socket early.
  wokeAt: number;
  probing: Socket | null;
}

export interface WakeSteps<S extends WakeState> {
  open: (state: S) => void;
  dropChannel: (state: S, reason: string) => void;
  handshakeTimeoutMs: number;
}

const defaultProbeMs = 5000;

// Lets go of the socket without waiting for its close event (its handler ignores a socket that
// is no longer the connection's), then opens another.
const replace = <S extends WakeState>(state: S, steps: WakeSteps<S>, reason: string): void => {
  state.wokeAt = Date.now();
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
  const now = Date.now();
  if (now - state.wokeAt < state.backoffMs) return;
  if (state.status === 'no_host') replace(state, steps, 'no host after wake');
  else if (state.socket === null) {
    if (state.timer !== null) replace(state, steps, 'wake');
  } else {
    const stuck =
      state.handshakeAt === 0
        ? now - state.openedAt >= (state.options.probeMs ?? defaultProbeMs)
        : now - state.handshakeAt >= steps.handshakeTimeoutMs;
    if (stuck) replace(state, steps, 'still opening after wake');
  }
};
