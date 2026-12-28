import { keyPair, memberId } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { BadRelay, Caller } from '../../test/bad-relay.ts';
import { badRelay } from '../../test/bad-relay.ts';
import { inbox } from '../../test/inbox.ts';
import { RelayLine } from './relay-line.ts';

const open: RelayLine[] = [];

// The sockets are real, and only the timers are moved by hand.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
});
afterEach(() => {
  for (const line of open.splice(0)) line.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const seconds = (count: number): void => {
  vi.advanceTimersByTime(count * 1000);
};

const [least, most] = [0, 0xff_ff_ff_ff];
const nothing = (): void => {};

interface Lined {
  line: RelayLine;
  relay: BadRelay;
  secrets: string[];
  warnings: string[];
  // How long it has waited each time, in milliseconds.
  waits: number[];
  // Ends the connection that is open, waits for the next one, and gives it.
  again: (caller: Caller, end: (caller: Caller) => void) => Promise<Caller>;
}

// `random` is what decides on each wait, from the least it can be to the most.
const lined = async (random = most): Promise<Lined> => {
  const timers = vi.spyOn(globalThis, 'setTimeout');
  const decided = inbox<void>();
  vi.spyOn(crypto, 'getRandomValues').mockImplementation((into) => {
    if (into instanceof Uint32Array) into.fill(random);
    decided.put();
    return into;
  });
  const waits: number[] = [];
  const relay = await badRelay();
  const own = await keyPair.make();
  const box = await memberId.of(own.publicKey);
  const warnings: string[] = [];
  const line = new RelayLine({
    relay: relay.url,
    box,
    own,
    warn: (sentence) => {
      warnings.push(sentence);
    },
    hosting: () => ({
      joined: nothing,
      left: nothing,
      over: nothing,
      data: () => Promise.resolve(),
    }),
  });
  open.push(line);
  return {
    line,
    relay,
    warnings,
    secrets: [relay.url.host, box, own.publicKey],
    waits,
    again: async (caller, end) => {
      end(caller);
      await decided.next();
      const wait = Math.ceil(Number(timers.mock.lastCall?.[1]));
      waits.push(wait);
      vi.advanceTimersByTime(wait);
      return relay.callers.next();
    },
  };
};

const refuse = ({ say }: Caller): void => {
  say({ ok: false, error: 'bad_proof' });
};

const cut = ({ socket }: Caller): void => {
  socket.terminate();
};

test('it tries again and again, and waits longer each time, up to 30 seconds', async () => {
  const { relay, again, waits, warnings } = await lined();
  let caller = await relay.callers.next();
  for (const _ of Array.from({ length: 7 })) {
    // oxlint-disable-next-line eslint/no-await-in-loop
    caller = await again(caller, refuse);
  }
  expect(waits).toEqual([1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]);
  // Said once, and not seven times.
  expect(warnings).toHaveLength(1);
});

test('the boxes do not all come back at one moment', async () => {
  const { relay, again, waits } = await lined(least);
  const second = await again(await relay.callers.next(), refuse);
  await again(second, refuse);
  expect(waits).toEqual([500, 1000]);
});

test('only after a good minute does it begin with a second again', async () => {
  const { relay, again, waits, warnings } = await lined();
  const first = await relay.callers.next();
  const second = await again(first, cut);
  await second.letIn();
  await second.ping();
  seconds(59);
  await second.ping();
  // A silence is no good time.
  seconds(40);
  const third = await again(second, cut);
  await third.letIn();
  await third.ping();
  seconds(60);
  await third.ping();
  const fourth = await again(third, cut);
  await again(fourth, cut);
  expect(waits).toEqual([1000, 2000, 1000, 2000]);
  // Unreachable, lost, and after the good minute both again.
  expect(warnings).toHaveLength(4);
});

test('where trying again soon would do no good it waits long at once', async () => {
  const { relay, again, waits, warnings } = await lined();
  const first = await relay.callers.next();
  const second = await again(first, ({ say }) => {
    say({ ok: false, error: 'bad_version' });
  });
  await again(second, ({ socket }) => {
    socket.close(4001, 'replaced');
  });
  expect(waits).toEqual([30_000, 30_000]);
  expect(warnings[0]).toContain('another version');
  expect(warnings[1]).toContain('Only one of the two may run');
});

test('a warning holds no address, no key and nothing that the relay wrote', async () => {
  const { relay, again, warnings, secrets } = await lined();
  const word = 'something the relay wrote';
  const second = await again(await relay.callers.next(), ({ say }) => {
    say({ ok: false, error: word });
  });
  await again(second, ({ socket }) => {
    socket.close(4000, word);
  });
  expect(warnings).toHaveLength(2);
  for (const secret of [...secrets, word]) expect(warnings.join('\n')).not.toContain(secret);
});

test('closed while it waits or while it is connected, it leaves nothing running', async () => {
  const [waiting, connected] = [await lined(), await lined()];
  const caller = await waiting.relay.callers.next();
  refuse(caller);
  await caller.closed;
  waiting.line.close();
  const other = await connected.relay.callers.next();
  await other.letIn();
  connected.line.close();
  expect(await other.closed).toBe(1000);
  seconds(60);
  expect(vi.getTimerCount()).toBe(0);
  expect(waiting.relay.callers.size()).toBe(0);
});
