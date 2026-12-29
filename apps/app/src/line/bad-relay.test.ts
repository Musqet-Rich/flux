import type { ChannelMessage, Frame } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Bytes } from '../../test/box-end.ts';
import type { Carry } from '../../test/hand-relay.ts';
import { ask, hello, listen, world } from '../../test/line-world.ts';
import { reached } from '../../test/reached.ts';
import type { ScriptedBox } from '../../test/scripted-box.ts';
import { person } from '../../test/scripted-box.ts';
import { Connection } from '../connection/connection.ts';

// The relay is not trusted (3-security, 2.5). Whatever it does costs a connection at most.

beforeEach(() => {
  vi.useFakeTimers({
    now: 1_800_000_000_000,
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// Lets time go by until it is so. The arithmetic of a hello takes real time, so some of that passes
// with each step too.
const timePasses = async (isSo: () => boolean): Promise<void> => {
  if (isSo()) return;
  await vi.advanceTimersByTimeAsync(200);
  await crypto.subtle.digest('SHA-256', new Uint8Array(1000));
  await timePasses(isSo);
};

let seq = 0;
const doneEntry = (box: string, id: string): string => {
  seq += 1;
  const about = { stamp: seq, time: 1000, kind: 'command.result', body: { id, state: 'done' } };
  return JSON.stringify({ log: `${box}.run1`, seq, ...about });
};

const res = (id: string): Frame => ({ type: 'res', id, ok: true, result: {} });
const idsOf = (messages: readonly (ChannelMessage | Frame)[]): string[] =>
  messages.flatMap((one) => (one.type === 'req' || one.type === 'res' ? [one.id] : []));

// Honest until the frame `at`, counted from now.
const from = (at: number, bad: Carry): Carry => {
  let count = 0;
  return (data, pass) => {
    count += 1;
    if (count === at) bad(data, pass);
    else pass(data);
  };
};
const drops: Carry = () => {};
const repeats: Carry = (data, pass) => {
  pass(data);
  pass(data);
};
const changes: Carry = (data, pass) => {
  const last = data.length - 1;
  pass(data.with(last, (data[last] ?? 0) ^ 1));
};
const invents: Carry = (data, pass) => {
  pass(new Uint8Array(40).fill(1));
  pass(data);
};
const cuts: Carry = (data, pass) => {
  pass(data.slice(0, 5));
};
const swaps = (): Carry => {
  let first: Bytes | undefined;
  return (data, pass) => {
    if (first === undefined) {
      first = data;
      return;
    }
    pass(data);
    pass(first);
  };
};
// Keeps the second and gives it after the third.
const swapped = (): Carry => {
  const swap = swaps();
  let count = 0;
  return (data, pass) => {
    count += 1;
    if (count === 2 || count === 3) swap(data, pass);
    else pass(data);
  };
};

const tricks: [string, () => Carry, string[]][] = [
  ['leaves one out', () => from(2, drops), ['a']],
  ['repeats one', () => from(2, repeats), ['a', 'b']],
  ['changes one', () => from(2, changes), ['a']],
  ['makes one up', () => from(2, invents), ['a']],
  ['cuts one short', () => from(2, cuts), ['a']],
  ['swaps two', swapped, ['a']],
];

test.each(tricks)('a relay that %s on the way to the app ends the line', async (_, carry, come) => {
  const { box, relay, open } = await world();
  const { frames, ends } = await open();
  relay.toApp = carry();
  await Promise.all(['a', 'b', 'c', 'd'].map((id) => box.end.say(res(id))));
  await ends.count(1);
  expect(idsOf(frames.all)).toEqual(come);
});

test.each(tricks)('a relay that %s on the way to the box ends the line', async (_, carry, come) => {
  const { box, relay, open } = await world();
  const { line, ends } = await open();
  relay.toBox = carry();
  for (const id of ['a', 'b', 'c', 'd']) line.send(ask(id));
  await ends.count(1);
  expect(idsOf(box.end.got.all)).toEqual(come);
});

test('a frame of another line does not open', async () => {
  const { box, relay, open } = await world();
  let kept: Bytes = new Uint8Array();
  relay.toApp = (data, pass) => {
    kept = data;
    pass(data);
  };
  const first = await open();
  await box.end.say(res('one'));
  await first.frames.count(1);
  first.line.close();
  const { frames, ends } = await open();
  relay.socket.data(kept);
  await ends.count(1);
  expect(frames.all).toEqual([]);
});

test('a relay that plays the box gets nothing but its hello and an empty list', async () => {
  const { relay, box, seam } = await world();
  const thief = await person();
  // It has the id of the box, and a key of its own.
  Object.assign(box, { pair: thief.pair });
  const { ends, frames, ...events } = listen();
  const line = seam.open(events);
  line.send(ask('secret'));
  await ends.count(1);
  expect(relay.sockets.all).toHaveLength(1);
  expect(box.end.got.all).toEqual([]);
  expect(frames.all).toEqual([]);
});

test('a second hello of the box ends the line', async () => {
  const { relay, seam } = await world();
  relay.toApp = from(1, repeats);
  const { ends, ...events } = listen();
  seam.open(events);
  await ends.count(1);
  expect(ends.all).toHaveLength(1);
});

test('data before the relay has let the app in ends the line', async () => {
  const { relay, seam } = await world();
  relay.answers = false;
  const { ends, ...events } = listen();
  seam.open(events);
  const [socket] = await relay.sockets.count(1);
  socket?.data(new Uint8Array(80));
  await ends.count(1);
  expect(socket?.isClosed).toBe(true);
});

test('what it says that is nothing, or nothing to a guest, changes nothing', async () => {
  const { relay, box, open } = await world();
  const { line, frames, ends } = await open();
  const sayings = [
    'x',
    '',
    '[]',
    { ok: true },
    { ok: 'no' },
    { prove: box.pair.publicKey },
    { type: 'guest_left', guest: 1 },
    { type: 'weather' },
    'y'.repeat(5000),
  ];
  for (const one of sayings) relay.socket.say(one);
  await box.end.say(res('after'));
  await frames.count(1);
  line.send(ask('still'));
  await box.end.got.count(4);
  expect(idsOf(box.end.got.all)).toEqual(['still']);
  expect(ends.all).toEqual([]);
  expect(box.calls.all).toHaveLength(1);
});

test.each([
  ['the box has left', { type: 'host_left' }],
  ['the box has come again', { type: 'host_joined' }],
  ['the app is not let in', { ok: false, error: 'room_full' }],
])('ends the line at once when %s', async (_, message) => {
  const { relay, open } = await world();
  const { ends } = await open();
  relay.socket.say(message);
  await ends.count(1);
  expect(relay.socket.isClosed).toBe(true);
});

test('a relay of another version says that one has to be updated', async () => {
  const { relay, seam } = await world();
  relay.answers = false;
  const { ends, ...events } = listen();
  seam.open(events);
  const [socket] = await relay.sockets.count(1);
  socket?.say({ ok: false, error: 'bad_version' });
  await ends.count(1);
  expect(seam.trouble?.now()).toEqual({ state: 'other_version' });
});

test('a flood is not kept', async () => {
  const { relay, open } = await world();
  const { ends } = await open();
  const much = new Uint8Array(1_048_576);
  for (let count = 0; count < 33; count += 1) relay.socket.data(much);
  expect(ends.all).toHaveLength(1);
});

// Does each command once, by its id, and says so on every line from then on.
const worker = (box: ScriptedBox): string[] => {
  const done: string[] = [];
  box.heard = (message, end) => {
    if (message.type === 'hello') void end.say(hello);
    if (message.type !== 'req' || message.method !== 'command.send') return;
    const { id } = message.params as { id: string };
    if (!done.includes(id)) done.push(id);
    void end.say({ type: 'res', id: message.id, ok: true, result: {} });
    void end.say({ type: 'live', topic: 'entries', data: { entries: [doneEntry(box.id, id)] } });
  };
  return done;
};

test.each(tricks)(
  'a command is done once and answered, though the relay %s each way',
  async (_, carry) => {
    const { box, relay, seam } = await world();
    const done = worker(box);
    const connection = new Connection(seam, { version: '3.0.0' });
    await reached(connection, ({ state }) => state === 'ready');
    relay.toApp = carry();
    relay.toBox = carry();
    const commands = Array.from({ length: 6 }, () =>
      connection.command('session.clear', `${box.id}-one`, {}),
    );
    // One left out shows when the next one comes.
    const { end } = box;
    for (let count = 0; count < 4; count += 1) void end.say({ type: 'wait' });
    await reached(connection, ({ state }) => state === 'away');
    // Each way may cost a line, and a hello that is lost costs the 20 seconds of its answer.
    await timePasses(() => commands.every((one) => one.now().state === 'done'));
    expect(done.toSorted()).toEqual(commands.map(({ id }) => id).toSorted());
    connection.close();
  },
);
