import { expect, test } from 'vitest';

import { detailText } from './detail-text.ts';

const { cut, ofInput, join } = detailText;

test.each([
  ['fields', { command: 'ls', timeout: 5, list: ['a'] }, 'command: ls\ntimeout: 5\nlist: ["a"]'],
  ['no fields', {}, ''],
  ['a text', 'ls', 'ls'],
  ['a list', ['a', 1], '["a",1]'],
  ['none', null, 'null'],
  ['nothing at all', undefined, ''],
])('says what a tool was called with: %s', (_, input, text) => {
  expect(ofInput(input)).toBe(text);
});

test('a text that fits stays as it is', () => {
  expect(cut('x'.repeat(10), 10).toString()).toBe('x'.repeat(10));
  expect(cut('x'.repeat(262_144)).toString()).toBe('x'.repeat(262_144));
});

test('of a longer one the beginning and the end stay, and it says how much is left out', () => {
  expect(cut('abcdefghijklmno', 10).toString()).toBe('abcde\n[Flux left out 5 bytes here]\nklmno');
  const long = cut(`first${'x'.repeat(300_000)}last`).toString();
  expect(long).toMatch(/^first.*\n\[Flux left out 37865 bytes here\]\n.*last$/su);
});

// Of 1 to 4 bytes each, so that a cut falls inside of one of them.
test.each(['x', 'é', '€', '😀'])('no character is cut in two: %s', (one) => {
  const size = Buffer.byteLength(one);
  const cuts = [20, 21, 22, 23, 24, 25, 26, 27].map((most) => cut(one.repeat(30), most).toString());
  for (const [at, text] of cuts.entries()) {
    const [before = '', said = '', after = ''] = text.split('\n');
    const kept = Buffer.byteLength(before) + Buffer.byteLength(after);
    expect(before + after).toBe(one.repeat(kept / size));
    expect(said).toBe(`[Flux left out ${String(30 * size - kept)} bytes here]`);
    expect(kept).toBeLessThanOrEqual(20 + at);
  }
});

test('what went in stands before what came out', () => {
  const [a, b, none] = [Buffer.from('a'), Buffer.from('b'), Buffer.from('')];
  expect(join(a, b).toString()).toBe('a\n\nb');
  expect(join(a, none).toString()).toBe('a');
  expect(join(none, b).toString()).toBe('b');
});
