import { expect, test } from 'vitest';

import { entry } from './entry.ts';
import golden from './golden/entry.json' with { type: 'json' };
import { limits } from './limits.ts';

const log = 'boxA-boxA_boxA-boxA_01.run1';

const sized = (pad: number): string =>
  JSON.stringify({ log, seq: 1, stamp: 1, time: 1, kind: 'note', body: 'x'.repeat(pad) });

test.each(golden.entries)('$name', ({ text, reads }) => {
  expect(entry.read(text)).toEqual(reads);
});

test('a hole that is written is read as one', () => {
  const text = entry.writeHole(log, 9);
  expect(entry.read(text)).toEqual({ ok: true, value: { type: 'hole', text, log, seq: 9 } });
});

test('an entry is at most 256 KB, counted as text', () => {
  const room = limits.entry - sized(0).length;
  expect(entry.read(sized(room)).ok).toBe(true);
  expect(entry.read(sized(room + 1))).toEqual({ ok: false, refusal: 'too_long' });
});
