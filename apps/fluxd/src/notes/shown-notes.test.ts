import { expect, test } from 'vitest';

import { shownNotes } from './shown-notes.ts';

const { most, textOf } = shownNotes;
const cut = '\n[Cut here by Flux, which keeps the first 64 KB. The rest is in the file.]';
const shown = (text: string): string => textOf(Buffer.from(text));
const size = (text: string): number => Buffer.byteLength(text);

test('64 KB are kept whole, and one byte more is cut', () => {
  const whole = 'x'.repeat(most);
  expect(shown(whole)).toBe(whole);
  const more = shown(`${whole}x`);
  expect(size(more)).toBe(most);
  expect(more.endsWith(`x${cut}`)).toBe(true);
});

test('it is cut where a line ends', () => {
  const line = `${'y'.repeat(99)}\n`;
  const text = shown(line.repeat(700));
  expect(text.endsWith(`y${cut}`)).toBe(true);
  expect(
    text
      .slice(0, -cut.length)
      .split('\n')
      .every((one) => one.length === 99),
  ).toBe(true);
  expect(size(text)).toBeGreaterThan(most - 200);
});

test('a line that is far longer than all before it is cut within', () => {
  const text = shown(`Title\n${'z'.repeat(most)}`);
  expect(size(text)).toBe(most);
});

test('no character is cut in half', () => {
  for (const shift of ['', 'a', 'ab', 'abc']) {
    const text = shown(`${shift}${'😀'.repeat(most / 4)}x`);
    expect(text).toMatch(/^[abc]*(?:😀)+\n\[Cut here/u);
    expect(size(text)).toBeLessThanOrEqual(most);
  }
});

test('what is not text is shown as well as it can be, and within the same size', () => {
  expect(textOf(Uint8Array.from([0x61, 0xff, 0x00, 0x1b, 0x0a, 0x09, 0x62]))).toBe('a���\n\tb');
  const text = textOf(new Uint8Array(most).fill(0xff));
  expect(size(text)).toBeLessThanOrEqual(most);
  expect(text.endsWith(cut)).toBe(true);
});
