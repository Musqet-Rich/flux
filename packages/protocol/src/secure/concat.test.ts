import { expect, test } from 'vitest';

import { concat } from './concat.ts';

test('puts bytes one after the other', () => {
  expect(concat()).toEqual(new Uint8Array());
  expect(concat(new Uint8Array([1, 2]), new Uint8Array(), new Uint8Array([3]))).toEqual(
    new Uint8Array([1, 2, 3]),
  );
});
