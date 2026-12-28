import { expect, test } from 'vitest';

import { limits } from '../limits.ts';
import { sealedFrame } from './sealed-frame.ts';

const sealed = new Uint8Array(20).fill(7);

// A frame of zeros of one kind.
const sized = (length: number, kind = 1): Uint8Array<ArrayBuffer> => {
  const frame = new Uint8Array(length);
  frame[0] = kind;
  return frame;
};

test('the header is the kind and the counter, highest byte first', () => {
  expect([...sealedFrame.header(false, 0n)]).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0]);
  expect([...sealedFrame.header(true, 0x01_02_03_04_05n)]).toEqual([2, 0, 0, 0, 1, 2, 3, 4, 5]);
});

test('the nonce is four zero bytes and the counter', () => {
  expect([...sealedFrame.nonce(0x01_02n)]).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2]);
});

test('reads what it wrote, also from the middle of other bytes', () => {
  const header = sealedFrame.header(true, 258n);
  const frame = sealedFrame.write(header, sealed);
  const around = new Uint8Array(frame.length + 6);
  around.set(frame, 3);
  const expected = { deflated: true, counter: 258n, header, sealed };
  expect(sealedFrame.read(frame)).toEqual(expected);
  expect(sealedFrame.read(around.subarray(3, -3))).toEqual(expected);
});

test('refuses an unknown kind and a wrong size', () => {
  expect(sealedFrame.read(sized(25, 0))).toBeUndefined();
  expect(sealedFrame.read(sized(25, 3))).toBeUndefined();
  expect(sealedFrame.read(sized(0))).toBeUndefined();
  expect(sealedFrame.read(sized(24))).toBeUndefined();
  expect(sealedFrame.read(sized(25))).toBeDefined();
  expect(sealedFrame.read(sized(limits.frame))).toBeDefined();
  expect(sealedFrame.read(sized(limits.frame + 1))).toBeUndefined();
});
