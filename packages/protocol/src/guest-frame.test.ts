import { expect, test } from 'vitest';

import { guestFrame } from './guest-frame.ts';
import { limits } from './limits.ts';

test('the guest number comes first, highest byte first, then the frame', () => {
  const data = guestFrame.write({ guest: 0x01_02_03_ff, sealed: new Uint8Array([9, 8]) });
  expect([...data]).toEqual([1, 2, 3, 255, 9, 8]);
  expect(guestFrame.read(data)).toEqual({ guest: 0x01_02_03_ff, sealed: new Uint8Array([9, 8]) });
});

test('reads from the middle of a buffer', () => {
  const data = new Uint8Array([7, 7, 255, 255, 255, 255, 1, 7]).subarray(2, 7);
  expect(guestFrame.read(data)).toEqual({ guest: 2 ** 32 - 1, sealed: new Uint8Array([1]) });
});

test('the limit is on the frame, so a full one from a guest still reaches the host', () => {
  const full = guestFrame.write({ guest: 1, sealed: new Uint8Array(limits.frame) });
  expect(guestFrame.read(full)?.sealed.length).toBe(limits.frame);
  expect(guestFrame.read(new Uint8Array(limits.frame + 5))).toBeUndefined();
});

test('refuses a message with no frame in it', () => {
  expect(guestFrame.read(new Uint8Array(4))).toBeUndefined();
  expect(guestFrame.read(new Uint8Array(0))).toBeUndefined();
});
