import { limits } from '@flux/protocol';
import { expect, test } from 'vitest';

import { frameCost } from './frame-cost.ts';
import { relayNumbers } from './relay-numbers.ts';

test('the numbers are those of the design (2-messages-versions, 2.2)', () => {
  expect(relayNumbers).toEqual({
    guests: 32,
    guestsPerAddress: 16,
    lastGuest: 2 ** 32 - 1,
    connectionsPerMinute: 30,
    openPerAddress: 128,
    waitingForGuest: 8 * 1024 * 1024,
    waitingForHost: 256 * 1024,
    mostForHost: 4 * 1024 * 1024,
    waitingPerAddress: 32 * 1024 * 1024,
    waitingInRelay: 256 * 1024 * 1024,
    joinMs: 10_000,
    pingMs: 30_000,
    silentMs: 75_000,
    goodbyeMs: 1000,
  });
});

test('a whole frame fits everywhere, also behind one that made its guest wait', () => {
  const frame = frameCost(limits.frame);
  const { waitingForHost, mostForHost, waitingForGuest, waitingPerAddress } = relayNumbers;
  expect(waitingForHost + frame).toBeLessThan(mostForHost);
  expect(frame).toBeLessThan(waitingForGuest);
  expect(Math.max(mostForHost, waitingForGuest)).toBeLessThan(waitingPerAddress);
});
