import type { SecureChannel } from '@flux/protocol';
import { handshake } from '@flux/protocol';
import { expect, onTestFinished, test, vi } from 'vitest';

import type { Caller } from '../../test/bad-relay.ts';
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
  remove(world, other);
  expect(world.lines.size).toBe(1);
  expect(await caller.read()).toEqual({ type: 'removed' });
  await vi.waitFor(() => {
    expect(world.lines.size).toBe(0);
  });
  await caller.closed;
  expect(caller.got.size()).toBe(0);
});

// Is the box that was called, until it is served.
const answer = async (
  call: Caller,
  { pair }: Person,
): Promise<{ channel: SecureChannel; read: () => Promise<unknown> }> => {
  await call.letIn();
  const hello = await handshake.receive(await call.data.next());
  if (hello.type !== 'caller') throw new TypeError(hello.type);
  const answered = await hello.answer(pair);
  if (answered.type !== 'secured') throw new TypeError(answered.type);
  const { channel } = answered;
  call.socket.send(answered.hello);
  const read = async (): Promise<unknown> => JSON.parse(await channel.open(await call.data.next()));
  await read();
  call.socket.send(await channel.seal(JSON.stringify({ type: 'members', records: [] })));
  // Its list.
  await read();
  return { channel, read };
};

test('a full box that was called is told that it was removed, and then nothing more', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const [{ url, callers }, other] = [await badRelay(), await person()];
  const world = await roomOfBox(url, (box) => add(box, other));
  // Its own room.
  await callers.next();
  vi.advanceTimersByTime(3000);
  const call = await callers.next();
  const { read } = await answer(call, other);
  await vi.waitFor(() => {
    expect(world.lines.size).toBe(1);
  });
  remove(world, other);
  expect(await read()).toEqual({ type: 'removed' });
  await call.closed;
  expect(call.data.size()).toBe(0);
  expect(world.lines.size).toBe(0);
  // Nor is it called again. It waits half a minute at most after a call that failed.
  vi.advanceTimersByTime(35_000);
  expect(callers.size()).toBe(0);
});
