import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import { badRelay } from '../../test/bad-relay.ts';
import { calledBox, high, low } from '../../test/called-box.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

test('it calls whatever the ids, the one with the lower id first', async () => {
  const sooner = await calledBox(low);
  await sooner.callIn(1500);
  const { relay, callIn } = await calledBox(high);
  vi.advanceTimersByTime(1499);
  await relay.nobody();
  const caller = await callIn(1501);
  expect(await caller.texts.next()).toEqual({ v: 3, role: 'guest' });
});

test('whoever waits in the room of this box has half a second to come through before it is called', async () => {
  // The soonest that chance allows.
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((values) => values);
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  const { relay, callIn } = await calledBox(low);
  vi.advanceTimersByTime(499);
  await relay.nobody();
  expect(await (await callIn(1)).texts.next()).toEqual({ v: 3, role: 'guest' });
});

test('one that said that this box was removed is called again only after it has called itself', async () => {
  const { other, line, relay, callIn } = await calledBox(low);
  const caller = await callIn(1500);
  other.saidRemoved();
  caller.socket.terminate();
  other.woke();
  other.online();
  vi.advanceTimersByTime(60_000);
  await relay.nobody();
  line('them').answering.gone();
  expect((await callIn(1500)).path).toBe(caller.path);
});

test('it does not call a box that has called meanwhile', async () => {
  const { line, relay } = await calledBox(low);
  line('them');
  vi.advanceTimersByTime(60_000);
  expect(vi.getTimerCount()).toBe(0);
  expect(relay.callers.size()).toBe(0);
});

test('a call that is not through ends if the box with the lower id has called', async () => {
  const { line, callIn } = await calledBox(high);
  const caller = await callIn(3000);
  line('them');
  expect(await caller.closed).toBe(1006);
});

test.each([
  [low, 'us', 'them'],
  [high, 'them', 'us'],
] as const)(
  'of two lines the one that the lower id opened stays, seen from %s',
  async (self, stays, goes) => {
    const { line, seconds } = await calledBox(self);
    const kept = line(stays);
    const other = line(goes);
    other.hello();
    kept.silentFor(3);
    seconds(3);
    // It may be dead, and the other box may have slept.
    expect(other.isClosed()).toBe(false);
    kept.silentFor(0);
    seconds(1);
    expect(other.isClosed()).toBe(true);
    expect(kept.isClosed()).toBe(false);
  },
);

test('a box that calls again has given up its line from before', async () => {
  const { line, isAwake } = await calledBox(low);
  const before = line('them');
  before.hello();
  const now = line('them');
  expect([before.isClosed(), now.isClosed(), isAwake()]).toEqual([true, false, true]);
});

test('what its hello said is kept while it is away, and when it was last heard', async () => {
  let time = 1000;
  const { line, others, seconds } = await calledBox(low, () => time);
  const one = line('us');
  one.hello();
  time = 5000;
  one.silentFor(1);
  seconds(1);
  one.silentFor(40);
  time = 50_000;
  seconds(1);
  expect(others.of(high)).toMatchObject({ awake: true, last: 5000 });
  one.answering.gone();
  seconds(74);
  expect(others.of(high)?.awake).toBe(true);
  seconds(1);
  expect(others.of(high)).toEqual({
    awake: false,
    last: 5000,
    version: '3.1.0',
    features: ['boxes'],
  });
});

test('it is away if the relay says so, and not if the relay refuses us', async () => {
  const { line, isAwake, relay, callIn } = await calledBox(low);
  const one = line('us');
  one.hello();
  one.answering.gone();
  const refused = await callIn(1500);
  refused.say({ ok: false, error: 'room_full' });
  await refused.closed;
  const next = await callIn(2000);
  expect(isAwake()).toBe(true);
  await next.letIn();
  next.say({ type: 'no_host' });
  await vi.waitFor(() => {
    expect(isAwake()).toBe(false);
  });
  // It stays there, to hear when that box comes.
  vi.advanceTimersByTime(10_000);
  expect(relay.callers.size()).toBe(0);
});

test('a call that waits in the room of the other box moves with this one to another relay', async () => {
  const { other, relay, callIn, choose } = await calledBox(low);
  const waiting = await callIn(1500);
  await waiting.letIn();
  waiting.say({ type: 'no_host' });
  await waiting.ping();
  const next = await badRelay();
  choose(next.url);
  other.online();
  expect(await waiting.closed).toBe(1000);
  vi.advanceTimersByTime(1500);
  expect(await (await next.callers.next()).texts.next()).toEqual({ v: 3, role: 'guest' });
  expect(relay.callers.size()).toBe(0);
});

test('a line to a box that has not moved yet stays, and then that is called where both will be', async () => {
  const { other, line, relay, callIn, choose } = await calledBox(low);
  const old = await callIn(1500);
  await old.letIn();
  const { answering } = line('us');
  const next = await badRelay();
  choose(next.url);
  other.online();
  await old.ping();
  expect(old.socket.readyState).toBe(old.socket.OPEN);
  answering.gone();
  old.say({ type: 'host_left' });
  expect(await old.closed).toBe(1000);
  vi.advanceTimersByTime(1500);
  await next.callers.next();
  expect(relay.callers.size()).toBe(0);
});

test('it is away if the relay cannot be reached', async () => {
  const { line, isAwake, choose } = await calledBox(low);
  const one = line('us');
  one.hello();
  // No program is there.
  choose(new URL('http://127.0.0.1:9'));
  one.answering.gone();
  expect(isAwake()).toBe(true);
  vi.advanceTimersByTime(1500);
  await vi.waitFor(() => {
    expect(isAwake()).toBe(false);
  });
});

test('it is not called before this box is in its own room there, and then at once', async () => {
  const { other, relay, callIn, isDueAt } = await calledBox(low);
  // The pauses have grown by now.
  (await callIn(1500)).socket.terminate();
  (await callIn(30_000)).socket.terminate();
  (await callIn(30_000)).socket.terminate();
  isDueAt(relay.url);
  vi.advanceTimersByTime(60_000);
  await relay.nobody();
  isDueAt();
  other.online();
  const caller = await callIn(1500);
  expect(await caller.texts.next()).toEqual({ v: 3, role: 'guest' });
});

test('it is called at another relay, though this box does not get into its room at its own', async () => {
  const { relay, choose, isDueAt } = await calledBox(low);
  isDueAt(relay.url);
  vi.advanceTimersByTime(10_000);
  const next = await badRelay();
  choose(next.url);
  vi.advanceTimersByTime(1500);
  await next.callers.next();
  expect(relay.callers.size()).toBe(0);
});

test('it is away while this box is not at the relay itself', async () => {
  const { relay, line, isAwake, isDueAt } = await calledBox(low);
  isDueAt(relay.url);
  const one = line('them');
  one.hello();
  one.answering.gone();
  expect(isAwake()).toBe(true);
  vi.advanceTimersByTime(1500);
  expect(isAwake()).toBe(false);
});
