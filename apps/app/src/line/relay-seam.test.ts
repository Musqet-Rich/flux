import type { ChannelMessage, Frame } from '@flux/protocol';
import { limits } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { BoxEnd } from '../../test/box-end.ts';
import { ask, hello, listen, world } from '../../test/line-world.ts';
import { add, person, remove } from '../../test/scripted-box.ts';
import type { Seam } from '../connection/seam.ts';
import { Home } from './home.ts';
import { relaySeam } from './relay-seam.ts';
import type { Shelf } from './shelf.ts';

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

const back: Frame = { type: 'res', id: 'one', ok: true, result: {} };
// The app after a new start, with what it kept.
const restarted = async (shelf: Shelf): Promise<Seam> =>
  relaySeam((await Home.open(shelf)) as Home);
const idsOf = (messages: readonly ChannelMessage[]): string[] =>
  messages.flatMap((one) => (one.type === 'req' ? [one.id] : []));
const isReq =
  (id: string) =>
  (one: ChannelMessage): boolean =>
    one.type === 'req' && one.id === id;

test('both lists come first, and what the app was asked to send before goes after them', async () => {
  const { seam, box, home, relay } = await world();
  const heard = listen();
  const line = seam.open(heard);
  line.send(hello);
  line.send(ask('one'));
  expect(line.box()).toBeUndefined();
  const [end] = await box.calls.count(1);
  await end?.got.wait(isReq('one'));

  // The first holds nothing private: the box has not shown yet who it is.
  expect(end?.got.all).toEqual([
    { type: 'members', records: [], more: true },
    { type: 'members', records: box.records },
    hello,
    ask('one'),
  ]);
  expect(end?.caller).toBe(home.id);
  expect(line.box()).toBe(box.id);
  expect(relay.socket.url).toBe(`wss://relay.invalid/v3/${box.id}`);
  expect(relay.socket.texts).toEqual(['{"v":3,"role":"guest"}']);
});

test('nothing but the empty list goes out before the box has shown who it is', async () => {
  const { seam, box, relay } = await world();
  const sent: number[] = [];
  relay.toBox = (data, pass) => {
    sent.push(data.length);
    pass(data);
  };
  box.welcome = () => Promise.resolve();
  const line = seam.open(listen());
  line.send(hello);
  const [end] = await box.calls.count(1);
  await end?.got.count(1);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(sent).toHaveLength(2);

  await end?.list();
  await end?.got.wait(({ type }) => type === 'hello');
  expect(sent).toHaveLength(4);
});

test('waits for the last part of the list', async () => {
  const { seam, box } = await world();
  box.welcome = (end) => end.list({ more: true });
  const line = seam.open(listen());
  line.send(hello);
  const [end] = await box.calls.count(1);
  await end?.got.count(2);
  await end?.say({ type: 'wait' });
  expect(line.box()).toBeUndefined();
  await end?.say({ type: 'members', records: [] });
  await end?.got.wait(({ type }) => type === 'hello');
  expect(line.box()).toBe(box.id);
});

test('gives the frames of the box in their order, and none of the rest', async () => {
  const { box, open } = await world();
  const { frames, ends } = await open();
  await Promise.all(
    [
      hello,
      { type: 'wait' },
      { type: 'wave', sun: true },
      { type: 'not_paired', error: 'late' },
      { type: 'members', records: [] },
      ask('theirs'),
      back,
    ].map((message) => box.end.say(message)),
  );
  await frames.wait(({ type }) => type === 'res');
  expect(frames.all).toEqual([hello, ask('theirs'), back]);
  expect(ends.all).toEqual([]);
});

test.each([
  ['a frame before the list', hello],
  ['something that makes no sense', { type: 'req', id: 7 }],
])('%s ends the line', async (_, message) => {
  const { seam, box } = await world();
  box.welcome = (end) => end.say(message);
  const { ends, frames, ...events } = listen();
  seam.open(events);
  await ends.count(1);
  expect(frames.all).toEqual([]);
  expect(box.end.isOver).toBe(true);
});

test('`closed` is heard once, and never before `open` has returned', async () => {
  const { seam, relay } = await world();
  relay.isReachable = false;
  const { ends, ...events } = listen();
  seam.open(events);
  expect(ends.all).toEqual([]);
  await ends.count(1);
  relay.socket.drop();
  await vi.advanceTimersByTimeAsync(200_000);
  expect(ends.all).toHaveLength(1);
});

test('a relay with an address that cannot be dialled counts as one that is away', async () => {
  const { seam } = await world();
  vi.stubGlobal('WebSocket', () => {
    throw new Error('not allowed here');
  });
  const { ends, ...events } = listen();
  seam.open(events);
  expect(ends.all).toEqual([]);
  await ends.count(1);
  expect(ends.all).toHaveLength(1);
});

test('nothing is heard after `close`, and the line is gone at the box', async () => {
  const { box, open } = await world();
  const { line, frames, ends } = await open();
  const said = box.end.say(back);
  line.close();
  await said;
  line.send(ask('late'));
  await vi.advanceTimersByTimeAsync(200_000);
  expect(frames.all).toEqual([]);
  expect(ends.all).toEqual([]);
  expect(box.end.isOver).toBe(true);
  expect(idsOf(box.end.got.all)).toEqual([]);
});

test('closed before it was dialled, it never is', async () => {
  const { seam, relay } = await world();
  seam.open(listen()).close();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(relay.sockets.all).toEqual([]);
});

test('says who is in the network, and when the box heard of each', async () => {
  const { seam, box, app, open } = await world(1, false);
  const visitor = await person();
  box.records.push(add(visitor, 'app', box, { name: 'Phone\n\u202Eenohp', time: 5000 }));
  box.welcome = (end) => end.list({ heard: { [app.id]: 7 } });
  expect(seam.members?.now()).toEqual([]);
  await open();
  const through = box.id;
  expect(seam.members?.now()).toEqual([
    { id: box.id, type: 'full', through, time: 1000 },
    { id: app.id, type: 'app', through, time: 1000, heard: 7 },
    { id: visitor.id, type: 'app', name: 'Phone enohp', through, time: 5000 },
  ]);

  await box.end.say({ type: 'members', records: [remove(visitor)], heard: { [box.id]: 8 } });
  await vi.waitFor(() => {
    expect(seam.members?.now()).toMatchObject([{ heard: 8 }, { heard: 7 }]);
  });
});

test('a removed app says so, and stops trying, also after a new start', async () => {
  const { seam, shelf, box, relay } = await world();
  box.welcome = (end) => end.say({ type: 'removed' });
  const first = listen();
  seam.open(first);
  await first.ends.count(1);
  expect(seam.trouble?.now()).toEqual({ state: 'removed' });

  const later = await restarted(shelf);
  await Promise.all(
    [seam, later].map(async (one) => {
      const { ends, ...events } = listen();
      one.open(events);
      await ends.count(1);
    }),
  );
  expect(later.trouble?.now()).toEqual({ state: 'removed' });
  expect(relay.sockets.all).toHaveLength(1);
});

test('what a box says last counts, though it hangs up at once', async () => {
  const { seam, box } = await world();
  box.welcome = async (end) => {
    await end.say({ type: 'removed' });
    end.end();
  };
  const { ends, ...events } = listen();
  seam.open(events);
  await ends.count(1);
  expect(seam.trouble?.now()).toEqual({ state: 'removed' });
});

test('the relay cannot say that the app was removed', async () => {
  const { seam, relay, open } = await world();
  const { ends } = await open();
  relay.socket.say({ type: 'removed' });
  relay.socket.say({ type: 'refused', see: 'x'.repeat(22) });
  relay.socket.data(new TextEncoder().encode('{"type":"removed"}'));
  await ends.count(1);
  expect(seam.trouble?.now()).toEqual({ state: 'none' });
  await open();
});

test('an app in dispute says where that is settled, and goes on trying', async () => {
  const { seam, box, open } = await world();
  const { welcome } = box;
  box.welcome = (end) => end.say({ type: 'refused', see: box.id });
  const { ends, ...events } = listen();
  seam.open(events);
  await ends.count(1);
  expect(seam.trouble?.now()).toEqual({ state: 'refused', see: box.id });
  box.welcome = welcome;
  await open();
  expect(seam.trouble?.now()).toEqual({ state: 'none' });
});

test('what was wrong at an earlier try is forgotten once that is not it any more', async () => {
  const { seam, box, relay } = await world();
  const tried = async (): Promise<unknown> => {
    const { ends, ...events } = listen();
    seam.open(events);
    await ends.count(1);
    return seam.trouble?.now();
  };
  box.welcome = (end) => end.say({ type: 'refused', see: box.id });
  expect(await tried()).toEqual({ state: 'refused', see: box.id });
  box.isAwake = false;
  expect(await tried()).toEqual({ state: 'none' });

  relay.answers = false;
  const { ends, ...events } = listen();
  seam.open(events);
  const [, , socket] = await relay.sockets.count(3);
  socket?.say({ ok: false, error: 'bad_version' });
  await ends.count(1);
  expect(seam.trouble?.now()).toEqual({ state: 'other_version' });
  relay.answers = true;
  expect(await tried()).toEqual({ state: 'none' });
});

test('a frame that no box would take is dropped, and the line stays', async () => {
  const { box, open } = await world();
  const { line, ends } = await open();
  // Longer than any message may be.
  const text = 'x'.repeat(limits.message);
  line.send({ type: 'req', id: 'long', method: 'x', params: { text } });
  line.send(ask('next'));
  await box.end.got.wait(isReq('next'));
  expect(idsOf(box.end.got.all)).toEqual(['next']);
  expect(ends.all).toEqual([]);
});

test('two tabs with one key have a line each', async () => {
  const { shelf, box, open } = await world();
  const { line, frames } = await open();
  const other = await restarted(shelf);
  const heard = listen();
  other.open(heard).send(ask('other'));
  const [mine, theirs] = (await box.calls.count(2)) as [BoxEnd, BoxEnd];
  await theirs.got.wait(isReq('other'));
  line.send(ask('mine'));
  await mine.got.wait(isReq('mine'));
  await theirs.say(back);
  await heard.frames.count(1);
  expect(frames.all).toEqual([]);
  expect(idsOf(mine.got.all)).toEqual(['mine']);
  expect(idsOf(theirs.got.all)).toEqual(['other']);
});
