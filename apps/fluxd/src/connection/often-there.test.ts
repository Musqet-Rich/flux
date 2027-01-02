import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Caller } from '../../test/bad-relay.ts';
import { badRelay } from '../../test/bad-relay.ts';
import type { Inbox } from '../../test/inbox.ts';
import { person } from '../../test/people.ts';
import { roomOfBox } from '../../test/room-world.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});
afterEach(() => {
  vi.useRealTimers();
});

// A box that calls another one, at a relay that does what it likes.
const calling = async (): Promise<Inbox<Caller>> => {
  const [{ url, callers }, other] = [await badRelay(), await person()];
  await roomOfBox(url, ({ members }) =>
    members.add({ key: other.key, type: 'full', name: undefined }),
  );
  // Its own room, where it has to be before it calls.
  const own = await callers.next();
  await own.letIn();
  await own.ping();
  vi.advanceTimersByTime(3000);
  return callers;
};

test('a relay that says again and again that the other box came gets few answers, and has to wait', async () => {
  const callers = await calling();
  const pauses = vi.spyOn(globalThis, 'setTimeout');
  const flood = async (): Promise<number> => {
    const call = await callers.next();
    await call.letIn();
    for (const _ of Array.from({ length: 100 })) call.say({ type: 'host_joined' });
    await call.closed;
    expect(call.data.size()).toBeLessThanOrEqual(4);
    // The longest is that before the next call, but for one of `ws` itself.
    const all = pauses.mock.calls.splice(0).map(([, ms = 0]) => ms);
    return Math.max(...all.filter((ms) => ms !== 30_000));
  };
  for (const pause of [2000, 4000, 8000, 16_000]) {
    // oxlint-disable-next-line eslint/no-await-in-loop
    const ms = await flood();
    expect(ms).toBeGreaterThanOrEqual(pause / 2);
    expect(callers.size()).toBe(0);
    vi.advanceTimersByTime(ms);
  }
});

test('another box that starts anew is answered each time, on the same call', async () => {
  const callers = await calling();
  const call = await callers.next();
  await call.letIn();
  const before = await call.data.next();
  for (const _ of [1, 2, 3]) {
    call.say({ type: 'host_left' });
    call.say({ type: 'host_joined' });
    // oxlint-disable-next-line eslint/no-await-in-loop
    expect(await call.data.next()).not.toEqual(before);
  }
  vi.advanceTimersByTime(1000);
  call.say({ type: 'host_left' });
  call.say({ type: 'host_joined' });
  await call.data.next();
  await call.ping();
  expect(call.socket.readyState).toBe(call.socket.OPEN);
  expect(callers.size()).toBe(0);
});
