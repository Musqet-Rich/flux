import type { OpenPairing } from '@flux/protocol';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { beginPairing } from '../../test/begin-pairing.ts';
import { hello } from '../../test/line-world.ts';
import { keyOn, paired } from '../../test/paired.ts';
import type { PairingWorld } from '../../test/pairing-world.ts';
import { pairingAt, pairingWorld } from '../../test/pairing-world.ts';

// How a pairing ends without a new member, and that nothing is tried again (3-security, 3.1).

const start = 1_800_000_000_000;

beforeEach(() => {
  vi.useFakeTimers({
    now: start,
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const usedUp: OpenPairing = {
  secret: '',
  until: 0,
  answer: vi.fn<OpenPairing['answer']>(),
  check: vi.fn<OpenPairing['check']>(),
  ended: () => 'used',
};
const ended: [string, string, (made: PairingWorld) => void][] = [
  [
    'the relay is not there',
    'no_relay',
    ({ relay }) => {
      relay.isReachable = false;
    },
  ],
  [
    'the box is away',
    'no_box',
    ({ box }) => {
      box.isAwake = false;
    },
  ],
  [
    'the link was used',
    'no_answer',
    ({ box }) => {
      box.pairing = usedUp;
    },
  ],
];
test.each(ended)('if %s that is said, and nothing is tried again', async (_, why, happen) => {
  const made = await pairingWorld();
  const link = made.link();
  happen(made);
  const pairing = beginPairing(made, { link });
  expect(await pairingAt(pairing, 'ended')).toEqual({ is: 'ended', why });
  await vi.advanceTimersByTimeAsync(600_000);
  pairing.start();
  expect(pairing.now()).toEqual({ is: 'ended', why });
  expect(made.relay.sockets.all).toHaveLength(1);
  expect(made.shelf.value).toBeUndefined();
});

test('a relay that never answers is given up', async () => {
  const made = await pairingWorld();
  made.relay.answers = false;
  const pairing = beginPairing(made);
  await made.relay.sockets.count(1);
  await vi.advanceTimersByTimeAsync(25_000);
  expect(pairing.now()).toEqual({ is: 'ended', why: 'no_answer' });
});

test('a relay of another version is said', async () => {
  const made = await pairingWorld();
  made.relay.answers = false;
  const pairing = beginPairing(made);
  const [socket] = await made.relay.sockets.count(1);
  socket?.say({ ok: false, error: 'bad_version' });
  expect(await pairingAt(pairing, 'ended')).toEqual({ is: 'ended', why: 'other_version' });
});

// And how often the box is asked after it whether it had said yes.
const refusals: [string, number, (made: PairingWorld) => Promise<void> | void][] = [
  [
    'the box closes the line',
    1,
    ({ box }) => {
      box.end.end();
    },
  ],
  ['the box says no', 0, ({ box }) => box.end.say({ type: 'not_paired', error: 'secret words' })],
  [
    'the box goes away',
    1,
    ({ relay }) => {
      relay.socket.say({ type: 'host_left' });
    },
  ],
  ['something else than the list comes', 1, ({ box }) => box.end.say(hello)],
];
test.each(refusals)('when %s the digits go, for good', async (_, more, happen) => {
  const made = await paired();
  const pairing = beginPairing(made, { before: made.key });
  await pairingAt(pairing, 'digits');
  await made.box.end.got.count(1);
  const calls = made.relay.sockets.all.length + more;
  await happen(made);
  await vi.advanceTimersByTimeAsync(1000);
  expect(await pairingAt(pairing, 'ended')).toEqual({ is: 'ended', why: 'not_let_in' });
  await vi.advanceTimersByTimeAsync(600_000);
  pairing.start();
  expect(made.relay.sockets.all).toHaveLength(calls);
  // What this browser was before, it still is.
  expect(await keyOn(made.shelf)).toBe(made.key);
});

test('any other fault ends it too', async () => {
  const made = await pairingWorld();
  made.trial.mockRejectedValue(new Error('broken'));
  expect(await pairingAt(beginPairing(made), 'ended')).toEqual({ is: 'ended', why: 'fault' });
});

test('on a new network it is over, as the line is', async () => {
  const made = await pairingWorld();
  const pairing = beginPairing(made);
  await pairingAt(pairing, 'digits');
  pairing.returned(false);
  expect(pairing.now().is).toBe('digits');
  pairing.returned(true);
  expect(pairing.now().is).toBe('connecting');
  expect(await pairingAt(pairing, 'ended')).toEqual({ is: 'ended', why: 'not_let_in' });
});

test('a link that is not whole is never tried', async () => {
  const made = await pairingWorld();
  const pairing = beginPairing(made, { link: 'bad_link' });
  await vi.advanceTimersByTimeAsync(1000);
  expect(pairing.now()).toEqual({ is: 'ended', why: 'bad_link' });
  expect(made.relay.sockets.all).toEqual([]);
});
