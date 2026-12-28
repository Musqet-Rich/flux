import { hostProof } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { badRelay } from '../../test/bad-relay.ts';
import { boxAtRelay } from '../../test/box-at-relay.ts';
import { connected, hosting, rounds, sent } from '../../test/hosting.ts';

// The sockets are real, and only the timers are moved by hand.
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
});
afterEach(() => {
  vi.useRealTimers();
});

const seconds = (count: number): void => {
  vi.advanceTimersByTime(count * 1000);
};

test('it says who it is, shows that it holds the key, and then the room is ours', async () => {
  const { box, key, caller, rooms, events } = await connected();
  expect(await caller.texts.next()).toEqual({ v: 3, role: 'host', key });
  const question = await hostProof.ask(box, key);
  caller.say({ prove: question?.prove });
  const { proof } = (await caller.texts.next()) as { proof: string };
  expect(await question?.check(proof)).toBe(true);
  caller.say({ ok: true });
  const room = await rooms.next();
  caller.say({ type: 'guest_joined', guest: 7 });
  caller.from(7, new Uint8Array(20));
  caller.say({ type: 'guest_left', guest: 7 });
  const all = [await events.next(), await events.next(), await events.next()];
  expect(all).toEqual(['joined 7', 'data 7 20', 'left 7']);
  await sent(room, 258, Uint8Array.of(5, 6));
  expect(await caller.data.next()).toEqual(Uint8Array.of(0, 0, 1, 2, 5, 6));
  room.drop(7);
  expect(await caller.texts.next()).toEqual({ type: 'drop', guest: 7 });
});

test('a relay that takes the call and never lets us in is given up after 20 seconds', async () => {
  const { caller, over, isOver } = await connected();
  await caller.texts.next();
  seconds(19);
  await caller.ping();
  expect(isOver()).toBe(false);
  seconds(1);
  expect(await over).toEqual(['unreachable', 0]);
  await caller.closed;
});

test('a relay that is not there, or says no, is over at once', async () => {
  const nobody = await boxAtRelay(new URL('http://127.0.0.1:1'));
  expect(await nobody.over).toEqual(['unreachable', 0]);
  const other = await connected();
  other.caller.say({ ok: false, error: 'bad_version' });
  expect(await other.over).toEqual(['bad_version', 0]);
  const refused = await connected();
  refused.caller.say({ ok: false, error: 'bad_proof' });
  expect(await refused.over).toEqual(['refused', 0]);
  expect(refused.events.size()).toBe(0);
});

test('it shows its key once, however often it is asked', async () => {
  const { box, key, caller } = await connected();
  await caller.texts.next();
  const questions = await Promise.all([hostProof.ask(box, key), hostProof.ask(box, key)]);
  for (const question of questions) caller.say({ prove: question?.prove });
  expect(await caller.texts.next()).toHaveProperty('proof');
  caller.say({ ok: true });
  caller.say({ prove: questions[1]?.prove });
  await caller.ping();
  await caller.ping();
  expect(caller.texts.size()).toBe(0);
});

test('a question that no honest relay asks gets no answer', async () => {
  const { caller, over } = await connected();
  await caller.texts.next();
  caller.say({ prove: 'A'.repeat(43) });
  expect(await over).toEqual(['refused', 0]);
  expect(caller.texts.size()).toBe(0);
});

test('what makes no sense, or comes too early, changes nothing', async () => {
  const { caller, rooms, events } = await connected();
  const nonsense = [
    '',
    '{',
    'null',
    '[]',
    '{"type":5}',
    '{"type":"wave"}',
    '"x"',
    'x'.repeat(9999),
  ];
  for (const text of nonsense) caller.say(text);
  caller.say({ type: 'guest_joined', guest: 1 });
  caller.say({ type: 'guest_left', guest: 1 });
  caller.from(1, new Uint8Array(10));
  caller.say({ ok: true });
  await rooms.next();
  for (const text of nonsense) caller.say(text);
  for (const size of [0, 3, 4]) caller.socket.send(new Uint8Array(size));
  caller.say({ type: 'guest_joined', guest: -1 });
  // Let in twice, and refused after that: the room stays the one it was.
  caller.say({ ok: true });
  caller.say({ ok: false, error: 'bad_proof' });
  caller.say({ type: 'guest_joined', guest: 2 });
  expect(await events.next()).toBe('joined 2');
  expect([rooms.size(), events.size()]).toEqual([0, 0]);
});

test('a message longer than any frame ends the connection', async () => {
  const { caller, over, events } = await hosting();
  caller.socket.send(new Uint8Array(1_048_576 + 5));
  expect(await over).toEqual(['lost', 0]);
  expect(await events.next()).toBe('over');
  expect(events.size()).toBe(0);
});

test('whoever takes our place is told apart from a relay that has gone', async () => {
  const [one, two] = [await hosting(), await hosting()];
  one.caller.socket.close(4001, 'replaced');
  expect(await one.over).toEqual(['replaced', 0]);
  two.caller.socket.terminate();
  expect(await two.over).toEqual(['lost', 0]);
  expect(await two.events.next()).toBe('over');
});

test('how long the room was ours counts from when we were let in', async () => {
  const { caller, over, rooms } = await connected();
  seconds(10);
  await caller.letIn();
  await rooms.next();
  seconds(5);
  await caller.ping();
  caller.socket.terminate();
  expect(await over).toEqual(['lost', 5]);
});

test('75 seconds of silence end it, and any sign of life begins them again', async () => {
  const { caller, over, isOver, events } = await hosting();
  seconds(74);
  await caller.ping();
  seconds(74);
  caller.say({ type: 'guest_joined', guest: 1 });
  await events.next();
  // The clock of the machine says nothing.
  vi.setSystemTime(new Date('2050-01-01'));
  seconds(74);
  expect(isOver()).toBe(false);
  seconds(1);
  expect(await over).toEqual(['lost', 148]);
});

test('a relay that only answers our pings is there', async () => {
  const { caller, isOver, room } = await hosting(await badRelay({ autoPong: true }));
  const pinged = async (): Promise<void> => {
    const ping = new Promise<void>((resolve) => {
      caller.socket.once('ping', () => {
        resolve();
      });
    });
    seconds(25);
    await ping;
    await rounds({ caller, room });
  };
  for (const _ of Array.from({ length: 8 })) {
    // oxlint-disable-next-line eslint/no-await-in-loop
    await pinged();
  }
  expect(isOver()).toBe(false);
});

test('closed by us it says goodbye, ends its timers and tells only the room', async () => {
  const { socket, caller, events, isOver, room } = await hosting();
  socket.close();
  socket.close();
  // Still on its way to us.
  caller.say({ type: 'guest_joined', guest: 1 });
  expect(await caller.closed).toBe(1000);
  expect([await events.next(), events.size(), isOver()]).toEqual(['over', 0, false]);
  const left = vi.fn<() => void>();
  room.send(1, new Uint8Array(5), left);
  expect(left).toHaveBeenCalledOnce();
});

test('the timer of the goodbye ends with the connection, so fluxd can stop at once', async () => {
  const [{ socket, caller }, other] = [await hosting(), await hosting()];
  socket.close();
  await caller.closed;
  await rounds(other);
  // The one of the other connection.
  expect(vi.getTimerCount()).toBe(1);
});

test('a relay that does not say goodbye is left after a second', async () => {
  const [{ socket, caller }, other] = [await hosting(), await hosting()];
  caller.socket.pause();
  socket.close();
  await rounds(other);
  seconds(1);
  await rounds(other);
  // The one of the other connection. Nothing waits for the silent relay any more.
  expect(vi.getTimerCount()).toBe(1);
});
