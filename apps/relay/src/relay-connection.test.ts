import { guestFrame, limits } from '@flux/protocol';
import { afterEach, expect, test, vi } from 'vitest';

import { fakeAskHost } from '../test/fake-ask-host.ts';
import { handTime } from '../test/hand-time.ts';
import { otherRoom, relayClient, room } from '../test/relay-client.ts';
import { startRelay } from '../test/start-relay.ts';

// Joining and talking, through the real relay with real WebSockets.

afterEach(() => {
  vi.useRealTimers();
});

const joinHost = { v: 3, role: 'host', key: fakeAskHost.keyOf(room) };
const failingAskHost = (): Promise<never> => Promise.reject(new TypeError('no key'));

test('a host proves its key, and frames go both ways', async () => {
  const port = await startRelay();
  const host = await relayClient.connect(port);
  host.send(joinHost);
  expect(await host.next()).toBe(`{"prove":"${'q'.repeat(42)}A"}`);
  host.send({ proof: fakeAskHost.rightProof });
  expect(await host.next()).toBe('{"ok":true}');

  const guest = await relayClient.connect(port);
  guest.send({ v: 3, role: 'guest' });
  expect(await guest.next()).toBe('{"ok":true}');
  expect(await host.next()).toBe('{"type":"guest_joined","guest":1}');
  guest.send(new Uint8Array([1, 2]));
  expect(await host.next()).toEqual(new Uint8Array([0, 0, 0, 1, 1, 2]));
  host.send(new Uint8Array([0, 0, 0, 1, 3, 4]));
  expect(await guest.next()).toEqual(new Uint8Array([3, 4]));
  host.send({ type: 'drop', guest: 1 });
  expect(await guest.closed).toEqual({ code: 1008, reason: 'dropped' });
  expect(await host.next()).toBe('{"type":"guest_left","guest":1}');
});

test('a room whose guest numbers are used up loses its host once, and works with the next', async () => {
  const port = await startRelay({ guests: 1, lastGuest: 1 });
  const old = await relayClient.host(port);
  const gone = await relayClient.guest(port);
  expect(await old.next()).toBe('{"type":"guest_joined","guest":1}');
  old.send({ type: 'drop', guest: 1 });
  await gone.closed;
  expect(await old.next()).toBe('{"type":"guest_left","guest":1}');
  const guest = await relayClient.connect(port);
  guest.send({ v: 3, role: 'guest' });
  expect(await guest.next()).toBe('{"ok":true}');
  expect(await guest.next()).toBe('{"type":"no_host"}');
  expect((await old.closed).code).toBe(1006);

  const host = await relayClient.host(port);
  expect(await host.next()).toBe('{"type":"guest_joined","guest":1}');
  expect(await guest.next()).toBe('{"type":"host_joined"}');
  host.send(new Uint8Array([0, 0, 0, 1, 5]));
  expect(await guest.next()).toEqual(new Uint8Array([5]));
});

test('a wrong key or proof changes nothing for the host that is there', async () => {
  const port = await startRelay();
  const host = await relayClient.host(port);
  const guest = await relayClient.guest(port);
  await host.next();

  const wrongKey = await relayClient.connect(port);
  wrongKey.send({ ...joinHost, key: fakeAskHost.keyOf(otherRoom) });
  expect(await wrongKey.next()).toBe('{"ok":false,"error":"bad_key"}');
  expect(await wrongKey.closed).toEqual({ code: 1008, reason: 'refused' });
  const wrongProof = await relayClient.connect(port);
  wrongProof.send(joinHost);
  await wrongProof.next();
  wrongProof.send({ proof: fakeAskHost.keyOf(room) });
  expect(await wrongProof.next()).toBe('{"ok":false,"error":"bad_proof"}');
  await wrongProof.closed;

  guest.send(new Uint8Array([1]));
  expect(await host.next()).toEqual(new Uint8Array([0, 0, 0, 1, 1]));
  host.send(new Uint8Array([0, 0, 0, 1, 2]));
  expect(await guest.next()).toEqual(new Uint8Array([2]));
});

test('the right key takes the room over', async () => {
  const port = await startRelay();
  const old = await relayClient.host(port);
  const guest = await relayClient.guest(port);
  const host = await relayClient.host(port);
  expect(await old.closed).toEqual({ code: 4001, reason: 'replaced' });
  expect(await guest.next()).toBe('{"type":"host_left"}');
  expect(await guest.next()).toBe('{"type":"host_joined"}');
  expect(await host.next()).toBe('{"type":"guest_joined","guest":1}');
});

test('a host that takes over a room with nobody else in it is found there', async () => {
  const port = await startRelay();
  const old = await relayClient.host(port);
  const host = await relayClient.host(port);
  await old.closed;
  await relayClient.guest(port);
  expect(await host.next()).toBe('{"type":"guest_joined","guest":1}');
});

test('a proof that cannot be worked out is a wrong one', async () => {
  const host = await relayClient.connect(await startRelay({}, { askHost: failingAskHost }));
  host.send(joinHost);
  expect(await host.next()).toBe('{"ok":false,"error":"bad_key"}');
});

test('another version is told so', async () => {
  const old = await relayClient.connect(await startRelay());
  old.send({ v: 2, role: 'guest' });
  expect(await old.next()).toBe('{"ok":false,"error":"bad_version"}');
  await old.closed;
});

test('unknown control messages are ignored, before and after joining', async () => {
  const port = await startRelay();
  const host = await relayClient.connect(port);
  const later = { type: 'later', v: 9, proof: 1 };
  host.send(later);
  host.send(joinHost);
  await host.next();
  host.send(later);
  host.send({ proof: fakeAskHost.rightProof });
  expect(await host.next()).toBe('{"ok":true}');
  const guest = await relayClient.guest(port);
  await host.next();
  for (const client of [host, guest]) {
    client.send(later);
    // A known one with another shape, and one that is longer than any of today's.
    client.send({ type: 'drop', guest: 'all' });
    client.send({ type: 'later', list: 'x'.repeat(limits.control) });
    client.send({ v: 3, role: 'guest' });
  }
  guest.send({ type: 'drop', guest: 1 });
  guest.send(new Uint8Array([1]));
  expect(await host.next()).toEqual(new Uint8Array([0, 0, 0, 1, 1]));
});

test.each([
  ['text that is not JSON', 'hello'],
  ['data', new Uint8Array([1])],
  ['a proof', { proof: fakeAskHost.rightProof }],
  ['a drop', { type: 'drop', guest: 1 }],
  ['a join without a key', { v: 3, role: 'host' }],
])('a first message has to be a join, not %s', async (_what, first) => {
  const client = await relayClient.connect(await startRelay());
  client.send(first);
  expect(await client.closed).toEqual({ code: 1002, reason: 'malformed' });
});

test('what is malformed or too big ends that connection only', async () => {
  const port = await startRelay();
  const host = await relayClient.host(port);
  const good = await relayClient.guest(port);
  const [garbage, empty, big, huge] = await Promise.all([
    relayClient.guest(port),
    relayClient.guest(port),
    relayClient.guest(port),
    relayClient.guest(port),
  ]);
  garbage.send('{');
  empty.send(new Uint8Array());
  big.send(new Uint8Array(limits.frame + 1));
  huge.send(new Uint8Array(limits.frame + 5));
  expect((await garbage.closed).code).toBe(1002);
  expect((await empty.closed).code).toBe(1002);
  expect((await big.closed).code).toBe(1009);
  expect((await huge.closed).code).toBe(1009);

  const largest = new Uint8Array(limits.frame).fill(5);
  host.send(guestFrame.write({ guest: 1, sealed: largest }));
  const got = (await good.next()) as Uint8Array;
  expect(got.length).toBe(limits.frame);
  good.send(largest);
  const bigHost = await relayClient.host(port, otherRoom);
  bigHost.send(new Uint8Array(limits.frame + 5));
  expect((await bigHost.closed).code).toBe(1009);
  host.send(new Uint8Array([0, 0, 0, 1]));
  expect((await host.closed).code).toBe(1002);
  expect(await good.next()).toBe('{"type":"host_left"}');
});

test('a connection that never joins is closed', async () => {
  const silent = await relayClient.connect(await startRelay({ joinMs: 20 }));
  expect(await silent.closed).toEqual({ code: 1008, reason: 'refused' });
});

test('one that has joined is not closed for being late', async () => {
  handTime();
  const port = await startRelay({ joinMs: 500 });
  const guest = await relayClient.guest(port);
  await guest.next();
  const host = await relayClient.host(port);
  const silent = await relayClient.connect(port);
  vi.advanceTimersByTime(500);
  await silent.closed;
  guest.send(new Uint8Array([1]));
  expect(await guest.next()).toBe('{"type":"host_joined"}');
  expect(await host.next()).toBe('{"type":"guest_joined","guest":1}');
  expect(await host.next()).toEqual(new Uint8Array([0, 0, 0, 1, 1]));
});

test('a full room says so', async () => {
  const port = await startRelay({ guestsPerAddress: 1 });
  await relayClient.guest(port);
  const second = await relayClient.connect(port);
  second.send({ v: 3, role: 'guest' });
  expect(await second.next()).toBe('{"ok":false,"error":"too_many_from_address"}');
  expect((await second.closed).code).toBe(1008);
});

test('a guest that the room has dropped is not listened to any more', async () => {
  const port = await startRelay();
  const host = await relayClient.host(port);
  // It leaves the goodbye unanswered, so its connection stays open.
  const guest = await relayClient.bare(port, 'guest');
  expect(await host.next()).toBe('{"type":"guest_joined","guest":1}');
  host.send({ type: 'drop', guest: 1 });
  expect(await host.next()).toBe('{"type":"guest_left","guest":1}');
  // Data, and then text that would end a connection which is still listened to.
  guest.write(Buffer.from([0x82, 0x81, 0, 0, 0, 0, 7]));
  const next = await relayClient.guest(port);
  expect(await host.next()).toBe('{"type":"guest_joined","guest":2}');
  next.send(new Uint8Array([1]));
  expect(await host.next()).toEqual(new Uint8Array([0, 0, 0, 2, 1]));
  guest.destroy();
});
