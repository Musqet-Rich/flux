import { guestFrame, limits } from '@flux/protocol';
import { setImmediate } from 'node:timers/promises';
import { expect, test } from 'vitest';

import { fakeAskHost } from '../test/fake-ask-host.ts';
import { otherRoom, relayClient, room } from '../test/relay-client.ts';
import { startRelay } from '../test/start-relay.ts';
import type { HostQuestion } from './ask-host.ts';
import type { Rooms } from './create-rooms.ts';
import { createRooms } from './create-rooms.ts';
import { RelayConnection } from './relay-connection.ts';
import { relayNumbers } from './relay-numbers.ts';

// Joining and talking, through the real relay with real WebSockets. The last tests are about what
// happens in between, and drive one connection by hand.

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
  const port = await startRelay({ joinMs: 500 });
  const guest = await relayClient.guest(port);
  await guest.next();
  const host = await relayClient.host(port);
  const silent = await relayClient.connect(port);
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

const nothing = (): void => {};

const byHand = (): {
  connection: RelayConnection;
  got: unknown[];
  asked: string[];
  question: PromiseWithResolvers<HostQuestion | undefined>;
  rooms: Rooms;
} => {
  const got: unknown[] = [];
  const asked: string[] = [];
  const question = Promise.withResolvers<HostQuestion | undefined>();
  const rooms = createRooms(relayNumbers);
  const connection = new RelayConnection({
    room,
    address: 'a',
    rooms,
    joinMs: 10_000,
    askHost: (_room, key) => {
      asked.push(key);
      return question.promise;
    },
    peer: {
      send: (data) => {
        got.push(data);
      },
      end: (why) => {
        got.push(why);
      },
      unsent: () => 0,
      pause: nothing,
      resume: nothing,
      cut: nothing,
    },
  });
  return { connection, got, asked, question, rooms };
};

const joinText = JSON.stringify(joinHost);
const prove = `${'q'.repeat(42)}A`;

test('a host that leaves while its key is looked at is asked nothing', async () => {
  const { connection, got, question } = byHand();
  connection.onText(joinText);
  connection.onClose();
  question.resolve({ prove, check: () => Promise.resolve(true) });
  await setImmediate();
  expect(got).toEqual([]);
});

test('a host that leaves while its proof is checked does not join', async () => {
  const { connection, got, question, rooms } = byHand();
  const answer = Promise.withResolvers<boolean>();
  question.resolve({ prove, check: () => answer.promise });
  connection.onText(joinText);
  await setImmediate();
  connection.onText(JSON.stringify({ proof: fakeAskHost.rightProof }));
  connection.onClose();
  answer.resolve(true);
  await setImmediate();
  expect(got).toEqual([JSON.stringify({ prove })]);
  expect(rooms.size()).toBe(0);
});

test('a host is asked once, however often it says that it joins', async () => {
  const { connection, asked, question } = byHand();
  connection.onText(joinText);
  connection.onText(joinText);
  expect(asked).toEqual([joinHost.key]);
  question.resolve(undefined); // oxlint-disable-line unicorn/no-useless-undefined -- the type wants it
  await setImmediate();
});

test('what comes after the end is not looked at', () => {
  const { connection, got } = byHand();
  connection.onText('{');
  connection.onText('{');
  connection.onData(new Uint8Array());
  expect(got).toEqual(['malformed']);
});
