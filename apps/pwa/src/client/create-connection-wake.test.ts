import { handshake } from '@flux/protocol';
import { afterEach, expect, test, vi } from 'vitest';

import { createConnectionSignals } from '../../test/connection-signals.ts';
import type { FakeRelay } from '../../test/fake-relay.ts';
import { createFakeRelay } from '../../test/fake-relay.ts';
import { createConnection } from './create-connection.ts';
import type { SocketFactory } from './socket.ts';

afterEach(() => {
  vi.useRealTimers();
});

const createRelay = () =>
  createFakeRelay({
    hello: () => ({ protocol: 1, daemon: 'box', sessions: [] }),
    'agent.send': () => ({ seq: 7 }),
  });

// A wake (client/wake.ts) with the keepalive and the call timeout far off, so only the wake can
// be what acts; a count of the sockets the connection opened and of the closes they delivered;
// and a switch that holds back the join, as a relay link that died before its reply would.
interface Count {
  sockets: number;
  closes: number;
  // Joins the connection sent (held ones too) and handshake frames it sent.
  joins: number;
  frames: number;
  holdJoins: boolean;
}

const counted =
  (relay: FakeRelay, count: Count): SocketFactory =>
  (url) => {
    count.sockets += 1;
    const inner = relay.socket(url);
    return {
      send: (data) => {
        if (typeof data === 'string') count.joins += 1;
        else count.frames += 1;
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
  const signals = createConnectionSignals();
  const count: Count = { sockets: 0, closes: 0, joins: 0, frames: 0, holdJoins: false };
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
  await expect.poll(() => count.joins).toBe(1);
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
  const { signals, connection, count, sockets } = await sleepy(relay, { probeMs: 0 });
  connection.start();
  await expect.poll(() => count.frames).toBe(1);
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

// The page slept past the handshake's timeout, and on resume that timer runs before any wake
// does. Firing far past its time, it closes the socket as a wake would, blaming nobody.
test('a handshake timer held back by a sleep blames nobody', async () => {
  const relay = await createRelay();
  relay.ignoreHandshakes(true);
  const { signals, connection, count, sockets } = await sleepy(relay, {
    handshakeTimeoutMs: 300,
  });
  vi.useFakeTimers({ toFake: ['Date'] });
  const asleep = vi.getRealSystemTime();
  connection.start();
  await expect.poll(() => count.frames).toBe(1);
  vi.setSystemTime(asleep + 600_000);
  await expect.poll(sockets, { timeout: 5000 }).toBe(2);
  vi.useRealTimers();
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
