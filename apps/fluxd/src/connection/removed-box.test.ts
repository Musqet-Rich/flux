import { handshake } from '@flux/protocol';
import { expect, onTestFinished, test, vi } from 'vitest';

import type { BadRelay, Caller } from '../../test/bad-relay.ts';
import { badRelay } from '../../test/bad-relay.ts';
import type { Person } from '../../test/people.ts';
import { person } from '../../test/people.ts';
import type { Caller as RoomCaller } from '../../test/real-relay.ts';
import { callBox, realRelay } from '../../test/real-relay.ts';
import type { RoomOfBox } from '../../test/room-world.ts';
import { roomOfBox } from '../../test/room-world.ts';
import { joined } from '../../test/whole-box.ts';
import type { Box } from '../open-box.ts';

const add = ({ members }: Box, { key }: Person): Promise<unknown> =>
  members.add({ key, type: 'full', name: undefined });

// Removes it, and says more to everybody.
const remove = ({ box, room, lines }: RoomOfBox, { id }: Person): void => {
  const [line] = lines;
  room.pass(box.members.remove(id));
  line?.send({ type: 'live', topic: 'copying', data: { left: 1 } });
};

test('a full box that called is told that it was removed, and then nothing more', async () => {
  const [relay, other] = [await realRelay(), await person()];
  const calling = Promise.withResolvers<RoomCaller>();
  const world = await roomOfBox(relay.url, async (box) => {
    await add(box, other);
    calling.resolve(await callBox(relay, other, box));
  });
  const caller = await calling.promise;
  await joined(caller);
  await caller.greet();
  await vi.waitFor(() => {
    expect(world.lines.size).toBe(1);
  });
  expect(await caller.read()).toMatchObject({ type: 'hello' });
  remove(world, other);
  expect(world.lines.size).toBe(1);
  expect(await caller.read()).toEqual({ type: 'removed' });
  await vi.waitFor(() => {
    expect(world.lines.size).toBe(0);
  });
  await caller.closed;
  expect(caller.got.size()).toBe(0);
});

type Called = Record<'read', () => Promise<unknown>> & {
  say: (message: object) => Promise<void>;
};

// Is the box that was called, and has done the handshake.
const answer = async (call: Caller, { pair }: Pick<Person, 'pair'>): Promise<Called> => {
  await call.letIn();
  const hello = await handshake.receive(await call.data.next());
  if (hello.type !== 'caller') throw new TypeError(hello.type);
  const answered = await hello.answer(pair);
  if (answered.type !== 'secured') throw new TypeError(answered.type);
  const { channel } = answered;
  call.socket.send(answered.hello);
  const read = async (): Promise<unknown> => JSON.parse(await channel.open(await call.data.next()));
  await read();
  return {
    read,
    say: async (message) => {
      call.socket.send(await channel.seal(JSON.stringify(message)));
    },
  };
};

const timersByHand = (): void => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
};

// A box in its own room at a relay that does what it likes, which has these for full boxes.
const among = async (relay: BadRelay, others: readonly Person[]): Promise<RoomOfBox> => {
  const world = await roomOfBox(relay.url, async (box) => {
    // One after the other, as each is judged by those before it.
    // oxlint-disable-next-line eslint/no-await-in-loop
    for (const other of others) await add(box, other);
  });
  const own = await relay.callers.next();
  await own.letIn();
  await own.ping();
  return world;
};

test('a full box that was called is told that it was removed, and then nothing more', async () => {
  timersByHand();
  const [relay, other] = [await badRelay(), await person()];
  const world = await among(relay, [other]);
  vi.advanceTimersByTime(3000);
  const call = await relay.callers.next();
  const { say, read } = await answer(call, other);
  await say({ type: 'members', records: [] });
  // Its list.
  await read();
  await vi.waitFor(() => {
    expect(world.lines.size).toBe(1);
  });
  expect(await read()).toMatchObject({ type: 'hello' });
  remove(world, other);
  expect(await read()).toEqual({ type: 'removed' });
  await call.closed;
  expect(call.data.size()).toBe(0);
  expect(world.lines.size).toBe(0);
  // Nor is it called again. It waits half a minute at most after a call that failed.
  vi.advanceTimersByTime(35_000);
  await relay.nobody();
});

const isTo =
  ({ id }: Person) =>
  ({ path }: Caller): boolean =>
    path.endsWith(id);

test('a box that says that this one was removed is not called again', async () => {
  timersByHand();
  const [relay, one, other] = [await badRelay(), await person(), await person()];
  await among(relay, [one, other]);
  vi.advanceTimersByTime(3000);
  const calls = [await relay.callers.next(), await relay.callers.next()];
  const [toOne, toOther] = [calls.find(isTo(one)), calls.find(isTo(other))] as [Caller, Caller];
  await (await answer(toOne, one)).say({ type: 'removed' });
  await vi.waitFor(() => {
    // Our list was for it, as it is a member here.
    expect(toOne.data.size()).toBe(1);
  });
  toOne.socket.terminate();
  toOther.socket.terminate();
  // The other one is called on.
  await vi.waitFor(() => {
    vi.advanceTimersByTime(1000);
    expect(relay.callers.size()).toBe(1);
  });
  const next = await relay.callers.next();
  expect(next.path).toBe(toOther.path);
  await next.letIn();
  next.say({ type: 'no_host' });
  await next.ping();
  // The longest pause is half a minute.
  vi.advanceTimersByTime(35_000);
  await relay.nobody();
});

test.each<[string, (call: Caller) => Promise<unknown>]>([
  [
    'the relay',
    async (call) => {
      await call.letIn();
      call.say({ type: 'removed' });
    },
  ],
  [
    'who has not its key',
    async (call) => {
      const { pair } = await person();
      await (await answer(call, { pair })).say({ type: 'removed' });
    },
  ],
])('that a box was removed is not believed from %s', async (_, say) => {
  timersByHand();
  const [relay, other] = [await badRelay(), await person()];
  await among(relay, [other]);
  vi.advanceTimersByTime(3000);
  const call = await relay.callers.next();
  await say(call).catch(() => null);
  call.socket.terminate();
  await vi.waitFor(() => {
    vi.advanceTimersByTime(1000);
    expect(relay.callers.size()).toBe(1);
  });
  expect((await relay.callers.next()).path).toBe(call.path);
});
