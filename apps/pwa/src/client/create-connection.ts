import type { Bytes, Channel, Ephemeral, FluxEvent, KeyPair } from '@flux/protocol';
import {
  ProtocolError,
  bytes,
  protocolVersion,
  relayEndpoint,
  relayMessage,
  room,
  wire,
} from '@flux/protocol';

import { ClientError } from './client-error.ts';
import type { RpcCall } from './create-rpc-client.ts';
import { createRpcClient } from './create-rpc-client.ts';
import type { DeviceHandshake } from './device-handshake.ts';
import { deviceHandshake } from './device-handshake.ts';
import type { Socket, SocketFactory } from './socket.ts';
import { wake } from './wake.ts';

// The device's link to its box through the relay (protocol.md § 2–4): join the room as guest,
// handshake when a host is present, then encrypted wire messages both ways. Reconnects with
// backoff; every drop rejects the calls in flight so callers can retry after `connected`.

export type ConnectionStatus = 'stopped' | 'connecting' | 'no_host' | 'connected';

export interface Connection {
  start: () => void;
  stop: () => void;
  call: RpcCall;
  status: () => ConnectionStatus;
  // Resolves when the channel is (next) up; rejects if stopped first.
  connected: () => Promise<void>;
  // The page came back to view or the network came back (wake.ts): check the link now rather
  // than on the next keepalive or backoff tick.
  wake: () => void;
}

export interface ConnectionOptions {
  relayUrl: string;
  keys: KeyPair;
  boxPub: Bytes;
  socket: SocketFactory;
  // `alert`: the box stamped this live frame as one it would push for (ADR 0042 § 13).
  onEvent: (event: FluxEvent, alert: boolean) => void;
  onEphemeral: (data: Ephemeral, alert: boolean) => void;
  onStatus?: (status: ConnectionStatus) => void;
  // A handshake that cannot succeed until someone acts (the box on another protocol version):
  // the connection keeps retrying at the full backoff, and this says why to the operator.
  onError?: (error: ClientError) => void;
  minBackoffMs?: number;
  maxBackoffMs?: number;
  keepaliveMs?: number;
  rpcTimeoutMs?: number;
  // How long a box that is present may leave this device's handshake unanswered before the
  // connection says so (`unanswered`, below).
  handshakeTimeoutMs?: number;
  // How long a wake's `hello` may go unanswered before the socket is counted dead (wake.ts).
  probeMs?: number;
}

interface State {
  options: ConnectionOptions;
  url: string;
  status: ConnectionStatus;
  socket: Socket | null;
  joined: boolean;
  handshake: DeviceHandshake | null;
  channel: Channel | null;
  // Calls on the channel, bound to its socket; `null` while there is no channel.
  call: RpcCall | null;
  backoffMs: number;
  timer: ReturnType<typeof setTimeout> | null;
  keepalive: ReturnType<typeof setInterval> | null;
  // Running while a handshake waits for the box's answer.
  unanswered: ReturnType<typeof setTimeout> | null;
  // When the last socket was opened.
  openedAt: number;
  // When a wake last opened one early (wake.ts).
  wokeAt: number;
  // When the open socket's handshake was sent; 0 before it is.
  handshakeAt: number;
  // The socket a wake's `hello` is checking, while it is out.
  probing: Socket | null;
  waiters: { resolve: () => void; reject: (e: ClientError) => void }[];
  rpc: ReturnType<typeof createRpcClient>;
}

const defaultKeepaliveMs = 60_000;
const defaultHandshakeTimeoutMs = 10_000;

const setStatus = (state: State, status: ConnectionStatus): void => {
  if (state.status === status) return;
  state.status = status;
  state.options.onStatus?.(status);
  if (status === 'connected') {
    for (const waiter of state.waiters.splice(0)) waiter.resolve();
  }
};

// The device's first data frame is its `hello`, and the box's key confirmation (protocol.md
// § 3): a box that derived other keys drops the channel and answers nothing. So a `hello` that
// times out, the first one or a keepalive, means this channel is dead, not slow: the socket is
// closed for a fresh handshake rather than kept up with a channel that never decrypts. Any
// answer, an error included, confirms the keys; other methods may take as long as they take.
const callOn = (state: State, socket: Socket): RpcCall => {
  const dead = (error: unknown): boolean =>
    error instanceof ClientError && error.code === 'timeout' && state.socket === socket;
  return (method, params) => {
    const result = state.rpc.call(method, params);
    if (method === 'hello') {
      void result.catch((error: unknown) => {
        if (dead(error)) socket.close();
      });
    }
    return result;
  };
};

// The box keeps a channel per handshake and, since the relay never tells it a guest left,
// drops the one it heard from least recently once a device is past the relay's guest cap
// (protocol.md § 3, Handshake). A tab that only watches would be that one, so every tab says
// hello now and then; the reply is not needed, being heard is.
const keepAlive = (state: State): void => {
  if (state.keepalive !== null) clearInterval(state.keepalive);
  state.keepalive = setInterval(() => {
    void state.call?.('hello', { protocol: protocolVersion }).catch(() => null);
  }, state.options.keepaliveMs ?? defaultKeepaliveMs);
};

const stopWaiting = (state: State): void => {
  if (state.unanswered !== null) clearTimeout(state.unanswered);
  state.unanswered = null;
};

const dropChannel = (state: State, reason: string): void => {
  stopWaiting(state);
  if (state.keepalive !== null) clearInterval(state.keepalive);
  state.keepalive = null;
  state.channel = null;
  state.call = null;
  state.handshake = null;
  state.rpc.rejectAll(new ClientError('offline', reason));
};

// A box that is there answers a device it knows at once, and never answers one it does not
// (protocol.md § 3: a revoked device's handshake is ignored outside a pairing window, ADR 0015);
// a box the relay knows to be missing is said by `no_host`, which stops the wait. "There" is
// only the relay holding the box's socket, with no heartbeat, so a box whose network dropped
// without closing it looks the same for a while. A handshake left unanswered this long is
// reported as `unanswered` (ADR 0037: the box may be away, or may have forgotten this device),
// and the socket is closed to try again at the full backoff.
const sendHello = async (state: State): Promise<void> => {
  const { options, socket } = state;
  const hs = await deviceHandshake({ keys: options.keys, boxPub: options.boxPub });
  // The socket closed, or the connection stopped, while the keys were made: nothing to wait on.
  if (socket === null || state.socket !== socket || state.status === 'stopped') return;
  state.handshake = hs;
  socket.send(hs.frame);
  stopWaiting(state);
  const sentAt = Date.now();
  state.handshakeAt = sentAt;
  const timeoutMs = options.handshakeTimeoutMs ?? defaultHandshakeTimeoutMs;
  state.unanswered = setTimeout(() => {
    unanswered(state, socket, Date.now() - sentAt >= 2 * timeoutMs);
  }, timeoutMs);
};

const onText = (state: State, text: string): void => {
  const message: unknown = JSON.parse(text);
  if (!state.joined) {
    if (!relayMessage.isJoinReply(message) || !message.ok) {
      // A refused join is not transient; back off fully before trying again.
      state.backoffMs = state.options.maxBackoffMs ?? 30_000;
      state.socket?.close();
      return;
    }
    state.joined = true;
    void sendHello(state);
    return;
  }
  if (!relayMessage.isControl(message)) return;
  if (message.type === 'host_joined') void sendHello(state);
  else {
    dropChannel(state, `relay: ${message.type}`);
    setStatus(state, 'no_host');
  }
};

const dispatch = (state: State, plaintext: Bytes): void => {
  const message: unknown = JSON.parse(bytes.toUtf8(plaintext));
  if (!wire.is(message)) return;
  if (message.kind === 'event') state.options.onEvent(message.event, message.alert === true);
  else if (message.kind === 'ephemeral') {
    state.options.onEphemeral(message.data, message.alert === true);
  } else state.rpc.receive(message);
};

// The relay broadcasts every frame the box sends to every guest. Once this channel is up,
// a frame that is not for it is not only one with another device's fingerprint (`null`): a
// box hello for a guest handshaking after us, or a frame sealed for another tab of this same
// device (same fingerprint, its own keys and counters), fails to open with a ProtocolError.
// Those are dropped, as the box drops frames that open on none of a device's channels
// (protocol.md § 3, Handshake); anything else is ours and is fatal.
const openOnChannel = async (channel: Channel, data: Bytes): Promise<Bytes | null> => {
  try {
    return await channel.open(data);
  } catch (error) {
    if (error instanceof ProtocolError) return null;
    throw error;
  }
};

const onBinary = async (state: State, socket: Socket, data: Bytes): Promise<void> => {
  if (state.channel !== null) {
    const plaintext = await openOnChannel(state.channel, data);
    if (plaintext !== null) dispatch(state, plaintext);
    return;
  }
  if (state.handshake === null) return;
  const channel = await state.handshake.complete(data);
  if (channel === null) return;
  stopWaiting(state);
  state.channel = channel;
  state.call = callOn(state, socket);
  state.backoffMs = state.options.minBackoffMs ?? 1000;
  keepAlive(state);
  setStatus(state, 'connected');
};

const scheduleReconnect = (state: State): void => {
  if (state.status === 'stopped' || state.timer !== null) return;
  state.timer = setTimeout(() => {
    state.timer = null;
    open(state);
  }, state.backoffMs);
  state.backoffMs = Math.min(state.options.maxBackoffMs ?? 30_000, state.backoffMs * 2);
};

// The handshake went unanswered for its timeout. A timer that fires twice its time late was held
// back while the page slept, or by a hidden tab's timer throttling: the link most likely died,
// so the socket is let go at once with no error and the backoff kept, as a wake would (wake.ts).
// A revoked device in a throttled tab is reported at its first handshake once the tab is seen.
const unanswered = (state: State, socket: Socket, late: boolean): void => {
  state.unanswered = null;
  if (state.socket !== socket || state.channel !== null) return;
  if (late) {
    state.socket = null;
    dropChannel(state, 'handshake timer held back');
    socket.close();
    scheduleReconnect(state);
    return;
  }
  state.options.onError?.(new ClientError('unanswered', 'The daemon did not answer this device.'));
  state.backoffMs = state.options.maxBackoffMs ?? 30_000;
  socket.close();
};

// A handshake the box answered but that cannot complete (its protocol version is not ours)
// is not transient: report it, back off fully and reconnect, in case the box gets updated.
const failHandshake = (state: State, socket: Socket, error: unknown): void => {
  if (error instanceof ClientError && error.code === 'bad_version') {
    state.options.onError?.(error);
    state.backoffMs = state.options.maxBackoffMs ?? 30_000;
  }
  socket.close();
};

const open = (state: State): void => {
  setStatus(state, 'connecting');
  state.joined = false;
  state.openedAt = Date.now();
  state.handshakeAt = 0;
  const socket = state.options.socket(state.url);
  state.socket = socket;
  socket.on({
    open: () => {
      socket.send(JSON.stringify({ v: protocolVersion, role: 'guest' }));
    },
    message: (data) => {
      if (typeof data === 'string') onText(state, data);
      else
        void onBinary(state, socket, data).catch((error: unknown) => {
          failHandshake(state, socket, error);
        });
    },
    close: () => {
      if (state.socket !== socket) return;
      state.socket = null;
      dropChannel(state, 'socket closed');
      if (state.status !== 'stopped') {
        setStatus(state, 'connecting');
        scheduleReconnect(state);
      }
    },
  });
};

const send = (state: State, message: unknown): void => {
  const { channel, socket } = state;
  if (channel === null || socket === null) {
    throw new ClientError('offline', 'not connected');
  }
  void channel
    .seal(bytes.fromUtf8(JSON.stringify(message)))
    .then((sealed) => {
      socket.send(sealed);
      return null;
    })
    .catch(() => {
      socket.close();
    });
};

const stop = (state: State): void => {
  setStatus(state, 'stopped');
  if (state.timer !== null) clearTimeout(state.timer);
  state.timer = null;
  const { socket } = state;
  state.socket = null;
  socket?.close();
  dropChannel(state, 'stopped');
  for (const waiter of state.waiters.splice(0)) {
    waiter.reject(new ClientError('offline', 'stopped'));
  }
};

const connected = (state: State): Promise<void> => {
  if (state.status === 'connected') return Promise.resolve();
  if (state.status === 'stopped') return Promise.reject(new ClientError('offline', 'stopped'));
  return new Promise((resolve, reject) => {
    state.waiters.push({ resolve, reject });
  });
};

// The room's WebSocket URL, or `insecure_transport` for a plaintext relay off loopback
// (protocol.md § 2): a pairing link with such an origin is refused before any socket opens.
const endpoint = (relayUrl: string, roomId: string): string => {
  try {
    return relayEndpoint.websocket(relayUrl, roomId);
  } catch (error) {
    if (error instanceof ProtocolError) throw new ClientError(error.code, error.message);
    throw error;
  }
};

const wakeUp = (state: State): void => {
  const handshakeTimeoutMs = state.options.handshakeTimeoutMs ?? defaultHandshakeTimeoutMs;
  wake(state, { open, dropChannel, handshakeTimeoutMs });
};

export const createConnection = async (options: ConnectionOptions): Promise<Connection> => {
  const roomId = await room.id(options.boxPub);
  const state: State = {
    options,
    url: endpoint(options.relayUrl, roomId),
    status: 'stopped',
    socket: null,
    joined: false,
    handshake: null,
    channel: null,
    call: null,
    backoffMs: options.minBackoffMs ?? 1000,
    timer: null,
    keepalive: null,
    unanswered: null,
    openedAt: 0,
    handshakeAt: 0,
    wokeAt: 0,
    probing: null,
    waiters: [],
    rpc: createRpcClient({
      send: (message) => {
        send(state, message);
      },
      ...(options.rpcTimeoutMs === undefined ? {} : { timeoutMs: options.rpcTimeoutMs }),
    }),
  };
  return {
    start: () => {
      if (state.status === 'stopped') open(state);
    },
    stop: () => {
      stop(state);
    },
    call: (method, params) => {
      if (state.call === null) {
        return Promise.reject(new ClientError('offline', 'not connected'));
      }
      return state.call(method, params);
    },
    status: () => state.status,
    connected: () => connected(state),
    wake: () => {
      wakeUp(state);
    },
  };
};
