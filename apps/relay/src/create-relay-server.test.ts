import { limits } from '@flux/protocol';
import { once } from 'node:events';
import type { IncomingMessage } from 'node:http';
import { request } from 'node:http';
import { Server } from 'node:net';
import { afterEach, expect, test, vi } from 'vitest';

import { fakeAskHost } from '../test/fake-ask-host.ts';
import { relayClient, room } from '../test/relay-client.ts';
import { startRelay } from '../test/start-relay.ts';
import { createRelayServer } from './create-relay-server.ts';

const path = `/v3/${room}`;
const joinHost = { v: 3, role: 'host', key: fakeAskHost.keyOf(room) };
const failingAskHost = (): Promise<never> => Promise.reject(new TypeError('no key'));
const from = (address: string): Record<string, string> => ({ 'x-forwarded-for': address });

afterEach(() => {
  vi.restoreAllMocks();
});

test('only the path of a room is a WebSocket', async () => {
  const port = await startRelay();
  expect(await relayClient.status(port, `/ws/${room}`)).toBe(404);
  expect(await relayClient.status(port, '/v3/short')).toBe(404);
  expect(await relayClient.status(port, `${path}?later=1`)).toBe(101);
  expect(await relayClient.status(port, path, { upgrade: 'WebSocket' })).toBe(101);
});

test('new connections are limited per address, counted as the setting says', async () => {
  const direct = await startRelay({ connectionsPerMinute: 1 });
  expect(await relayClient.status(direct, path, from('192.0.2.1'))).toBe(101);
  expect(await relayClient.status(direct, path, from('192.0.2.2'))).toBe(429);

  const behindProxy = await startRelay({ connectionsPerMinute: 1 }, { trustProxy: true });
  expect(await relayClient.status(behindProxy, path, from('192.0.2.1'))).toBe(101);
  expect(await relayClient.status(behindProxy, path, from('192.0.2.2'))).toBe(101);
  expect(await relayClient.status(behindProxy, path, from('192.0.2.1'))).toBe(429);
});

test('a connection that has closed no longer counts as open', async () => {
  const port = await startRelay({ openPerAddress: 2 });
  const host = await relayClient.host(port);
  const guest = await relayClient.guest(port);
  expect(await relayClient.status(port, path)).toBe(429);
  expect(await host.next()).toBe('{"type":"guest_joined","guest":1}');
  guest.socket.close();
  expect(await host.next()).toBe('{"type":"guest_left","guest":1}');
  expect(await relayClient.status(port, path)).toBe(101);
});

test('it writes nothing to a log, whatever happens', async () => {
  const written = [
    vi.spyOn(process.stdout, 'write'),
    vi.spyOn(process.stderr, 'write'),
    ...(['log', 'info', 'warn', 'error', 'debug'] as const).map((name) => vi.spyOn(console, name)),
  ];
  const port = await startRelay({ connectionsPerMinute: 3 }, { askHost: failingAskHost });
  const host = await relayClient.connect(port);
  host.send(joinHost);
  await host.closed;
  const guest = await relayClient.guest(port);
  guest.send(new Uint8Array(limits.frame + 5));
  await guest.closed;
  const garbage = await relayClient.connect(port);
  garbage.send('{');
  await garbage.closed;
  expect(await relayClient.status(port, path)).toBe(429);
  expect(await relayClient.status(port, '/v3/short')).toBe(404);
  await fetch(`http://127.0.0.1:${port}${path}`);
  expect(written.flatMap((spy) => spy.mock.calls)).toEqual([]);
});

test('it listens on this machine only', async () => {
  const listen = vi.spyOn(Server.prototype, 'listen');
  await startRelay();
  expect(listen).toHaveBeenCalledWith(0, '127.0.0.1');
});

test('it stops cleanly, also with somebody who does not say goodbye', async () => {
  const server = createRelayServer({
    askHost: fakeAskHost,
    trustProxy: false,
    numbers: { goodbyeMs: 50 },
  });
  const port = await server.listen(0);
  const guest = await relayClient.guest(port);
  const dead = await relayClient.bare(port, 'host');
  const gone = once(dead, 'close');
  await server.close();
  expect(await guest.closed).toEqual({ code: 1001, reason: 'relay_stopping' });
  dead.resume();
  await gone;
  await expect(relayClient.connect(port)).rejects.toThrow('no connection');
});

test('an offer to use another protocol is left alone', async () => {
  const port = await startRelay();
  const asked = request({
    host: '127.0.0.1',
    port,
    path: '/healthz',
    headers: { connection: 'Upgrade, HTTP2-Settings', upgrade: 'h2c', 'http2-settings': '' },
  }).end();
  const [response] = (await once(asked, 'response')) as [IncomingMessage];
  expect(response.statusCode).toBe(200);
  response.resume();
});
