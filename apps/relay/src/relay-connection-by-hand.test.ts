import type { HostQuestion } from '@flux/protocol';
import { setImmediate } from 'node:timers/promises';
import { expect, test, vi } from 'vitest';

import { fakeAskHost } from '../test/fake-ask-host.ts';
import { room } from '../test/relay-client.ts';

import type { Rooms } from './create-rooms.ts';
import { createRooms } from './create-rooms.ts';
import type { Peer } from './peer.ts';
import { RelayConnection } from './relay-connection.ts';
import { relayNumbers } from './relay-numbers.ts';

// What can happen in between, on one connection driven without a socket.

const joinHost = { v: 3, role: 'host', key: fakeAskHost.keyOf(room) };
const nothing = (): void => {};

const byHand = (
  rooms: Rooms = createRooms(relayNumbers),
): {
  peer: Peer;
  connection: RelayConnection;
  got: unknown[];
  asked: string[];
  question: PromiseWithResolvers<HostQuestion | undefined>;
  rooms: Rooms;
} => {
  const got: unknown[] = [];
  const asked: string[] = [];
  const question = Promise.withResolvers<HostQuestion | undefined>();
  const peer: Peer = {
    send: (data) => {
      got.push(data);
    },
    end: (why) => {
      got.push(why);
    },
    forget: nothing,
    pause: nothing,
    resume: nothing,
    cut: nothing,
  };
  const askHost = (_room: string, key: string): Promise<HostQuestion | undefined> => {
    asked.push(key);
    return question.promise;
  };
  const connection = new RelayConnection({
    room,
    address: 'a',
    rooms,
    joinMs: 10_000,
    askHost,
    peer,
  });
  return { peer, connection, got, asked, question, rooms };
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

test('the timer for joining stops when the connection closes', () => {
  vi.useFakeTimers();
  const { connection } = byHand();
  expect(vi.getTimerCount()).toBe(1);
  connection.onClose();
  expect(vi.getTimerCount()).toBe(0);
  vi.useRealTimers();
});

test('a connection that the room ends says nothing to the room any more', () => {
  const { connection, got, rooms } = byHand();
  const host = byHand(rooms);
  const member = rooms.joinHost(room, 'b', host.peer);
  connection.onText('{"v":3,"role":"guest"}');
  member.drop(1);
  connection.onText('{');
  expect(got).toEqual(['{"ok":true}', 'dropped']);
});

test('nor does one that the room cuts off', () => {
  const rooms = createRooms({ ...relayNumbers, waitingForGuest: 0 });
  const { connection, got } = byHand(rooms);
  const member = rooms.joinHost(room, 'b', byHand(rooms).peer);
  connection.onText('{"v":3,"role":"guest"}');
  member.receive(new Uint8Array([0, 0, 0, 1, 7]));
  connection.onText('{');
  expect(got).toEqual(['{"ok":true}']);
});

test('a host joins with the address it comes from', async () => {
  const { connection, question, rooms } = byHand();
  const joined = vi.spyOn(rooms, 'joinHost');
  question.resolve({ prove, check: () => Promise.resolve(true) });
  connection.onText(joinText);
  await setImmediate();
  connection.onText(JSON.stringify({ proof: fakeAskHost.rightProof }));
  await setImmediate();
  expect(joined).toHaveBeenCalledWith(room, 'a', expect.anything());
  connection.onClose();
});
