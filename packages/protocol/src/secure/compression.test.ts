import { afterEach, expect, test, vi } from 'vitest';

import { compression } from './compression.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

test('comes back as it was', async () => {
  const data = new Uint8Array(10_000).map((_, at) => at % 7);
  const packed = await compression.deflate(data);
  expect(packed.length).toBeLessThan(200);
  expect(await compression.inflate(packed, data.length)).toEqual(data);
});

test('stops at the limit', async () => {
  const packed = await compression.deflate(new Uint8Array(1001));
  await expect(compression.inflate(packed, 1000)).rejects.toMatchObject({ code: 'too_long' });
});

test('stops while it unpacks, not after', async () => {
  let pieces = 0;
  const unpacks = new TransformStream<Uint8Array, Uint8Array>({
    transform: (_, controller) => {
      pieces += 1;
      controller.enqueue(new Uint8Array(1000));
    },
  });
  // What goes in is cut into a thousand pieces, each of which unpacks to a thousand bytes.
  const cuts = new TransformStream<Uint8Array, Uint8Array>({
    transform: (_, controller) => {
      for (let count = 0; count < 1000; count += 1) controller.enqueue(new Uint8Array(1));
    },
  });
  const readable = cuts.readable.pipeThrough(unpacks);
  vi.stubGlobal(
    'DecompressionStream',
    class {
      readonly readable = readable;
      readonly writable = cuts.writable;
    },
  );
  await expect(compression.inflate(new Uint8Array(1), 5000)).rejects.toMatchObject({
    code: 'too_long',
  });
  expect(pieces).toBeLessThan(20);
});

test('what was never packed is refused', async () => {
  const broken = new Uint8Array([0xff, 0xff, 0xff]);
  await expect(compression.inflate(broken, 5000)).rejects.toMatchObject({ code: 'bad_frame' });
});

test('what was cut short is refused', async () => {
  const packed = await compression.deflate(new Uint8Array(5000).map((_, at) => at));
  await expect(compression.inflate(packed.slice(0, -5), 5000)).rejects.toMatchObject({
    code: 'bad_frame',
  });
});
