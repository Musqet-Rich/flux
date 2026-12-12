import type { Ephemeral, FluxEvent, KeyPair } from '@flux/protocol';
import { handshake, protocolVersion } from '@flux/protocol';
import { expect, test, vi } from 'vitest';

import type { FakeRelay } from '../../test/fake-relay.ts';
import { createFakeRelay } from '../../test/fake-relay.ts';
import type { ClientError } from './client-error.ts';
import type { ConnectionStatus } from './create-connection.ts';
import { createConnection } from './create-connection.ts';
import type { SocketFactory } from './socket.ts';

const summary = {
  session: 's1',
  title: 'T',
  repo: '/r',
  branch: 'main',
  harness: 'claude' as const,
  state: 'idle' as const,
  lastSeq: 0,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

// Everything the connection reports, plus promises that resolve on the next occurrence.
const createSignals = () => {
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

const createRelay = () =>
  createFakeRelay({
    hello: () => ({ protocol: 1, daemon: 'box', sessions: [summary] }),
    'agent.send': () => ({ seq: 7 }),
  });

// A connection to `relay` as the device holding `keys`; a second one with the same keys is
// another tab of the same browser profile.
const setup = async (
  relay?: FakeRelay,
  keys?: KeyPair,
  relayUrl = 'https://relay.example',
  rpcTimeoutMs?: number,
) => {
  relay ??= await createRelay();
  const signals = createSignals();
  const connection = await createConnection({
    relayUrl,
    keys: keys ?? (await handshake.generateKeyPair()),
    boxPub: relay.boxPub,
    socket: relay.socket,
    onEvent: signals.onEvent,
    onEphemeral: signals.onEphemeral,
    onStatus: signals.onStatus,
    onError: signals.onError,
    minBackoffMs: 1,
    maxBackoffMs: 5,
    keepaliveMs: 2,
    ...(rpcTimeoutMs === undefined ? {} : { rpcTimeoutMs }),
  });
  return { relay, signals, connection };
};

test('joins, handshakes, calls, and receives events and ephemerals', async () => {
  const { relay, signals, connection } = await setup();
  await expect(connection.call('hello', { protocol: protocolVersion })).rejects.toMatchObject({
    code: 'offline',
  });
  connection.start();
  await connection.connected();
  expect(await connection.call('hello', { protocol: protocolVersion })).toEqual({
    protocol: 1,
    daemon: 'box',
    sessions: [summary],
  });
  await expect(connection.call('sessions.list', {})).rejects.toMatchObject({ code: 'not_found' });
  const event: FluxEvent = {
    seq: 1,
    ts: '2026-01-01T00:00:00Z',
    session: 's1',
    type: 'msg.user',
    payload: { text: 'hi' },
  };
  const arrived = signals.nextEphemeral();
  await relay.emit(event);
  await relay.ephemeral({ type: 'delta', session: 's1', forSeq: 2, text: 'he' });
  await arrived;
  expect(signals.events).toEqual([event]);
  expect(signals.ephemerals).toEqual([{ type: 'delta', session: 's1', forSeq: 2, text: 'he' }]);
  expect(signals.statuses).toEqual(['connecting', 'connected']);
  connection.stop();
  expect(connection.status()).toBe('stopped');
  await expect(connection.connected()).rejects.toMatchObject({ code: 'offline' });
});

test('waits for the host when the room is empty, then handshakes', async () => {
  const { relay, signals, connection } = await setup();
  relay.hostLeave();
  const noHost = signals.status('no_host');
  connection.start();
  await noHost;
  relay.hostJoin();
  await connection.connected();
  expect(signals.statuses).toEqual(['connecting', 'no_host', 'connected']);
  const left = signals.status('no_host');
  relay.hostLeave();
  await left;
  expect(connection.status()).toBe('no_host');
  connection.stop();
});

test('reconnects after the socket drops and fails the calls in flight', async () => {
  const { relay, connection } = await setup();
  connection.start();
  await connection.connected();
  const inFlight = connection.call('hello', { protocol: protocolVersion });
  relay.dropGuests();
  await expect(inFlight).rejects.toMatchObject({ code: 'offline' });
  expect(connection.status()).toBe('connecting');
  await connection.connected();
  expect(await connection.call('agent.send', { session: 's1', text: 'go' })).toEqual({ seq: 7 });
  expect(relay.guests()).toBe(1);
  connection.stop();
  expect(relay.guests()).toBe(0);
});

// A box that has forgotten this device ignores its handshake (ADR 0015) while the relay says it
// is there, so the device would wait for ever. After the timeout it says so (ADR 0037) and tries
// again at the full backoff, in case the box was only slow.
test('a box that never answers the handshake is reported, and retried until it does', async () => {
  const relay = await createRelay();
  relay.ignoreHandshakes(true);
  const signals = createSignals();
  const connection = await createConnection({
    relayUrl: 'https://relay.example',
    keys: await handshake.generateKeyPair(),
    boxPub: relay.boxPub,
    socket: relay.socket,
    onEvent: signals.onEvent,
    onEphemeral: signals.onEphemeral,
    onStatus: signals.onStatus,
    onError: signals.onError,
    minBackoffMs: 1,
    maxBackoffMs: 5,
    handshakeTimeoutMs: 5,
  });
  connection.start();
  await expect.poll(() => signals.errors.length).toBeGreaterThanOrEqual(1);
  expect(signals.errors[0]).toMatchObject({ code: 'unanswered' });
  expect(signals.statuses).not.toContain('connected');
  relay.ignoreHandshakes(false);
  await connection.connected();
  connection.stop();
});

// A box on another protocol version answers the handshake with its version and no keys
// (protocol.md § 8). The device says which side to update, keeps retrying in case the box is
// updated meanwhile, and never reports a channel that cannot decrypt as connected.
test('a box on another protocol version is reported, and retried once updated', async () => {
  const { relay, signals, connection } = await setup();
  relay.boxVersion(1);
  connection.start();
  await expect.poll(() => signals.errors.length).toBeGreaterThanOrEqual(1);
  expect(signals.errors[0]).toMatchObject({
    code: 'bad_version',
    message: 'Box is on protocol 1; update it',
  });
  expect(signals.statuses).not.toContain('connected');
  relay.boxVersion(3);
  await expect
    .poll(() => signals.errors.at(-1)?.message)
    .toBe('Box is on protocol 3; update this app');
  relay.boxVersion(2);
  await connection.connected();
  connection.stop();
});

// A plaintext relay is only ever the developer's own machine (protocol.md § 2).
test('refuses a plaintext relay off loopback before opening a socket', async () => {
  const relay = await createRelay();
  await expect(setup(relay, undefined, 'http://relay.example')).rejects.toMatchObject({
    code: 'insecure_transport',
  });
  expect(relay.guests()).toBe(0);
  const { connection } = await setup(relay, undefined, 'http://localhost:5173');
  connection.start();
  await connection.connected();
  connection.stop();
});

test('a refused join backs off and retries', async () => {
  const { relay, signals, connection } = await setup();
  relay.refuseJoins('room_full');
  const connecting = signals.status('connecting');
  connection.start();
  await connecting;
  expect(connection.status()).toBe('connecting');
  relay.refuseJoins(null);
  await connection.connected();
  expect(signals.statuses.at(-1)).toBe('connected');
  connection.stop();
});

const event = (seq: number): FluxEvent => ({
  seq,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type: 'msg.user',
  payload: { text: `e${seq}` },
});

// Two tabs of one browser profile hold the same device key, so the box's frames for either
// carry the same fingerprint; the relay broadcasts all of them, so each tab sees the other's
// box hello and every frame sealed for the other. Neither may drop its socket over that:
// both stay up through the other's handshake, both get every event, each gets its own
// rpc results, and one stopping does not touch the other.
test('two tabs of one device coexist, each on its own channel', async () => {
  const relay = await createRelay();
  const keys = await handshake.generateKeyPair();
  const a = await setup(relay, keys);
  const b = await setup(relay, keys);
  a.connection.start();
  await a.connection.connected();
  b.connection.start();
  await b.connection.connected();
  const arrived = Promise.all([a.signals.nextEphemeral(), b.signals.nextEphemeral()]);
  await relay.emit(event(1));
  await relay.ephemeral({ type: 'delta', session: 's1', forSeq: 2, text: 'x' });
  await arrived;
  expect(a.signals.events).toEqual([event(1)]);
  expect(b.signals.events).toEqual([event(1)]);
  expect(await a.connection.call('agent.send', { session: 's1', text: 'from a' })).toEqual({
    seq: 7,
  });
  expect(await b.connection.call('hello', { protocol: protocolVersion })).toMatchObject({
    daemon: 'box',
  });
  expect(a.signals.statuses).toEqual(['connecting', 'connected']);
  expect(b.signals.statuses).toEqual(['connecting', 'connected']);
  expect(relay.guests()).toBe(2);
  a.connection.stop();
  const alone = b.signals.nextEphemeral();
  await relay.ephemeral({ type: 'delta', session: 's1', forSeq: 2, text: 'y' });
  await alone;
  expect(b.signals.ephemerals).toHaveLength(2);
  expect(b.connection.status()).toBe('connected');
  expect(relay.guests()).toBe(1);
  b.connection.stop();
});

// Key confirmation on the device (protocol.md § 3): a box that derived other keys drops the
// channel and answers nothing, so the first `hello` times out. That closes the socket for a
// fresh handshake, rather than leaving a channel up that never decrypts. Here the keepalive
// hello is the one that times out.
test('a hello that times out drops the channel and redoes the handshake', async () => {
  const relay = await createRelay();
  relay.mute(true);
  const { signals, connection } = await setup(relay, undefined, undefined, 10);
  connection.start();
  await connection.connected();
  const ups = (): number => signals.statuses.filter((s) => s === 'connected').length;
  await expect.poll(ups).toBeGreaterThanOrEqual(2);
  expect(relay.calls).toEqual([]);
  relay.mute(false);
  // A hello from before the box answered again may still time out and cut this socket once
  // more; the next channel answers.
  const daemon = (): Promise<string | null> =>
    connection
      .call('hello', { protocol: protocolVersion })
      .then((reply) => reply.daemon)
      .catch(() => null);
  await expect.poll(daemon).toBe('box');
  connection.stop();
});

test('a connected tab keeps saying hello so the box knows it is alive', async () => {
  const { relay, connection } = await setup();
  connection.start();
  await connection.connected();
  const hellos = (): number => relay.calls.filter((c) => c.method === 'hello').length;
  await expect.poll(hellos).toBeGreaterThanOrEqual(3);
  connection.stop();
});

// A wake (client/wake.ts) with the keepalive and the call timeout far off, so only the wake can
// be what acts; a count of the sockets the connection opened and of the closes they delivered;
// and a switch that holds back the join, as a relay link that died before its reply would.
interface Count {
  sockets: number;
  closes: number;
  holdJoins: boolean;
}

const counted =
  (relay: FakeRelay, count: Count): SocketFactory =>
  (url) => {
    count.sockets += 1;
    const inner = relay.socket(url);
    return {
      send: (data) => {
        if (typeof data !== 'string' || !count.holdJoins) inner.send(data);
      },
      close: inner.close,
      on: (handlers) => {
        inner.on({
          ...handlers,
          close: () => {
            count.closes += 1;
            handlers.close();
          },
        });
      },
    };
  };

const sleepy = async (
  relay: FakeRelay,
  extra: {
    minBackoffMs?: number;
    maxBackoffMs?: number;
    probeMs?: number;
    handshakeTimeoutMs?: number;
  },
) => {
  const signals = createSignals();
  const count: Count = { sockets: 0, closes: 0, holdJoins: false };
  const connection = await createConnection({
    relayUrl: 'https://relay.example',
    keys: await handshake.generateKeyPair(),
    boxPub: relay.boxPub,
    socket: counted(relay, count),
    onEvent: signals.onEvent,
    onEphemeral: signals.onEphemeral,
    onStatus: signals.onStatus,
    onError: signals.onError,
    minBackoffMs: 0,
    maxBackoffMs: 5,
    keepaliveMs: 600_000,
    rpcTimeoutMs: 600_000,
    probeMs: 600_000,
    handshakeTimeoutMs: 600_000,
    ...extra,
  });
  return {
    signals,
    connection,
    count,
    sockets: () => count.sockets,
    closes: () => count.closes,
  };
};

const hellos = (relay: FakeRelay): number => relay.calls.filter((c) => c.method === 'hello').length;

test('a wake on a live channel probes it and keeps it', async () => {
  const relay = await createRelay();
  const { signals, connection, sockets } = await sleepy(relay, {});
  connection.start();
  await connection.connected();
  connection.wake();
  connection.wake();
  await expect.poll(() => hellos(relay)).toBe(1);
  expect(signals.statuses).toEqual(['connecting', 'connected']);
  expect(sockets()).toBe(1);
  connection.stop();
});

// A phone that slept holds a socket whose link died without a close event: the box hears
// nothing and answers nothing. The probe goes unanswered and the socket is replaced at once.
test('a wake on a channel that went quiet replaces the socket', async () => {
  const relay = await createRelay();
  const { signals, connection, sockets } = await sleepy(relay, { probeMs: 5 });
  connection.start();
  await connection.connected();
  relay.mute(true);
  connection.wake();
  await expect.poll(sockets).toBe(2);
  await expect.poll(() => signals.statuses.length).toBeGreaterThanOrEqual(4);
  expect(signals.statuses.slice(0, 4)).toEqual([
    'connecting',
    'connected',
    'connecting',
    'connected',
  ]);
  expect(relay.guests()).toBe(1);
  relay.mute(false);
  expect(await connection.call('agent.send', { session: 's1', text: 'back' })).toEqual({ seq: 7 });
  connection.stop();
});

test('a wake while the box is away opens a fresh socket to hear it come back', async () => {
  const relay = await createRelay();
  relay.hostLeave();
  const { signals, connection, sockets } = await sleepy(relay, {});
  const away = signals.status('no_host');
  connection.start();
  await away;
  const again = signals.status('no_host');
  connection.wake();
  await again;
  expect(signals.statuses).toEqual(['connecting', 'no_host', 'connecting', 'no_host']);
  expect(sockets()).toBe(2);
  expect(relay.guests()).toBe(1);
  relay.hostJoin();
  await connection.connected();
  connection.stop();
});

// A relay link that died before the join reply leaves the socket opening with nothing to time
// it out. A wake replaces a socket that has been opening for `probeMs` (here at once).
test('a wake replaces a socket still waiting for its join', async () => {
  const relay = await createRelay();
  const { signals, connection, count, sockets } = await sleepy(relay, { probeMs: 0 });
  count.holdJoins = true;
  connection.start();
  connection.wake();
  expect(sockets()).toBe(2);
  count.holdJoins = false;
  await connection.connected();
  expect(sockets()).toBe(2);
  expect(signals.errors).toEqual([]);
  connection.stop();
});

// A box that ignores this device leaves the handshake unanswered. A wake leaves a handshake
// younger than its timeout to finish, a slow link being no reason to cut it short; once the
// timeout is overdue (held back while the page slept) a wake replaces the socket before that
// timeout can blame the box.
test('a wake replaces a handshake only once its timeout is overdue', async () => {
  const relay = await createRelay();
  relay.ignoreHandshakes(true);
  const { signals, connection, sockets } = await sleepy(relay, { probeMs: 0 });
  connection.start();
  await expect.poll(() => relay.guests()).toBe(1);
  connection.wake();
  expect(sockets()).toBe(1);
  relay.ignoreHandshakes(false);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(vi.getRealSystemTime() + 600_000);
  connection.wake();
  vi.useRealTimers();
  expect(sockets()).toBe(2);
  await connection.connected();
  expect(signals.errors).toEqual([]);
  connection.stop();
});

// A refused join backs off fully (here a minute): a wake tries now instead of waiting it out,
// but a second wake inside that minute does not try again.
test('a wake while waiting to reconnect skips the wait, once per backoff', async () => {
  const relay = await createRelay();
  relay.refuseJoins('room_full');
  const { connection, sockets, closes } = await sleepy(relay, { maxBackoffMs: 60_000 });
  connection.wake();
  expect(sockets()).toBe(0);
  connection.start();
  await expect.poll(closes).toBe(1);
  connection.wake();
  expect(sockets()).toBe(2);
  await expect.poll(closes).toBe(2);
  connection.wake();
  connection.wake();
  expect(sockets()).toBe(2);
  relay.refuseJoins(null);
  connection.stop();
});
